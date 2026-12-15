import { polylineLengthM, sleep } from './util.js';

export const ROUTE_PROFILES = [
  { id: 'trekking', label: 'Trekking / gravel' },
  { id: 'fastbike', label: 'Silnice' },
  { id: 'safety', label: 'Bezpečně' },
  { id: 'shortest', label: 'Nejkratší' },
];

async function brouter(waypoints, profile) {
  const lonlats = waypoints.map((w) => `${w.lng.toFixed(6)},${w.lat.toFixed(6)}`).join('|');
  const url = `https://brouter.de/brouter?lonlats=${lonlats}&profile=${profile}&alternativeidx=0&format=geojson`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`BRouter ${res.status}`);
  const gj = await res.json();
  const f = (gj.features || []).find((x) => x.geometry?.type === 'LineString');
  if (!f) throw new Error('BRouter: prazdna odpoved');
  const coords = f.geometry.coordinates.map(([lng, lat]) => ({ lat, lng }));
  const elevations = f.geometry.coordinates.map((c) => (c.length > 2 ? c[2] : null));
  const p = f.properties || {};
  return {
    coords,
    elevations,
    distanceM: +p['track-length'] || polylineLengthM(coords),
    ascentM: +p['filtered ascend'] || 0,
    source: 'BRouter',
  };
}

async function osrm(waypoints) {
  const c = waypoints.map((w) => `${w.lng.toFixed(6)},${w.lat.toFixed(6)}`).join(';');
  const res = await fetch(`https://routing.openstreetmap.de/routed-bike/route/v1/bike/${c}?overview=full&geometries=geojson`);
  if (!res.ok) throw new Error(`OSRM ${res.status}`);
  const data = await res.json();
  if (!data.routes?.length) throw new Error('OSRM nenasel trasu');
  const coords = data.routes[0].geometry.coordinates.map(([lng, lat]) => ({ lat, lng }));
  return { coords, elevations: [], distanceM: data.routes[0].distance, ascentM: 0, source: 'OSRM' };
}

export async function computeRoute(waypoints, profile = 'trekking') {
  if (waypoints.length < 2) throw new Error('Potreba alespon 2 body');
  try {
    return await brouter(waypoints, profile);
  } catch (e) {
    console.warn('BRouter selhal, zkousim OSRM', e);
    return osrm(waypoints);
  }
}

const M_PER_DEG = 111320;

function projector(lat0) {
  const kx = M_PER_DEG * Math.cos((lat0 * Math.PI) / 180);
  return (p) => ({ x: p.lng * kx, y: p.lat * M_PER_DEG });
}

function segDist2(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  const ex = p.x - a.x - t * dx, ey = p.y - a.y - t * dy;
  return ex * ex + ey * ey;
}

export function simplify(coords, toleranceM) {
  if (coords.length < 3) return coords.slice();
  const pts = coords.map(projector(coords[0].lat));
  const keep = new Uint8Array(coords.length);
  keep[0] = keep[coords.length - 1] = 1;
  const stack = [[0, coords.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let best = toleranceM * toleranceM, idx = -1;
    for (let i = a + 1; i < b; i++) {
      const d = segDist2(pts[i], pts[a], pts[b]);
      if (d > best) { best = d; idx = i; }
    }
    if (idx > 0) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return coords.filter((_, i) => keep[i]);
}

export function reducePoints(coords, maxPoints) {
  let out = simplify(coords, 2);
  for (let tol = 3; out.length > maxPoints; tol *= 1.5) out = simplify(coords, tol);
  return out;
}

const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://z.overpass-api.de/api/interpreter',
];
const MAJOR = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'];
const NORMAL = ['unclassified', 'residential', 'living_street', 'pedestrian', 'road'];
const SMALL = ['cycleway', 'track', 'path', 'service'];
const MAJOR_REACH = 3;

function streetClass(highway) {
  const h = highway.replace(/_link$/, '');
  if (MAJOR.includes(h)) return 0;
  return NORMAL.includes(h) ? 1 : 2;
}

async function overpass(query) {
  let lastErr = null;
  for (let i = 0; i < OVERPASS.length * 3; i++) {
    const url = OVERPASS[i % OVERPASS.length];
    if (i && i % OVERPASS.length === 0) await sleep(4000);
    try {
      const res = await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: query, signal: AbortSignal.timeout(100000),
      });
      if (!res.ok) throw new Error(`Overpass ${res.status}`);
      const data = await res.json();
      if (!data.elements?.length && data.remark) throw new Error(data.remark);
      return data.elements || [];
    } catch (err) { lastErr = err; }
  }
  throw lastErr || new Error('Overpass nedostupny');
}

function densify(pts, maxGapM) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const dy = (b.lat - a.lat) * M_PER_DEG;
    const dx = (b.lng - a.lng) * M_PER_DEG * Math.cos((a.lat * Math.PI) / 180);
    const n = Math.ceil(Math.hypot(dx, dy) / maxGapM);
    for (let k = 1; k < n; k++) out.push({ lat: a.lat + ((b.lat - a.lat) * k) / n, lng: a.lng + ((b.lng - a.lng) * k) / n });
    out.push(b);
  }
  return out;
}

export function selectStreets(elements, route, maxPoints, reachM) {
  const line = simplify(route, 20);
  const proj = projector(route[0].lat);
  const rp = line.map(proj);
  const ways = elements
    .filter((el) => el.type === 'way' && el.geometry?.length > 1 && el.tags?.highway)
    .map((el) => {
      const pts = densify(el.geometry.map((g) => ({ lat: g.lat, lng: g.lon })), 60);
      const dist = pts.map((p) => {
        const q = proj(p);
        let best = Infinity;
        for (let i = 1; i < rp.length; i++) best = Math.min(best, segDist2(q, rp[i - 1], rp[i]));
        return Math.sqrt(best);
      });
      return { cls: streetClass(el.tags.highway), pts, dist };
    });

  const build = (reach, maxCls, tol) => {
    const out = [];
    let total = 0;
    for (const w of ways) {
      if (w.cls > maxCls) continue;
      const limit = w.cls === 0 ? reach * MAJOR_REACH : reach;
      let run = [];
      const flush = () => {
        if (run.length > 1) {
          const pts = simplify(run, tol);
          out.push({ cls: w.cls, pts });
          total += pts.length + 1;
        }
        run = [];
      };
      w.pts.forEach((p, i) => { if (w.dist[i] <= limit) run.push(p); else flush(); });
      flush();
    }
    return { out, total };
  };

  for (const maxCls of [2, 1, 0]) {
    for (let reach = reachM; reach >= 100; reach *= 0.8) {
      const r = build(reach, maxCls, 3);
      if (r.total <= maxPoints) return r.out;
    }
  }
  for (let reach = 100; ; reach *= 0.7) {
    const r = build(reach, 0, 8);
    if (r.total <= maxPoints) return r.out;
  }
}

export async function fetchStreets(route, maxPoints) {
  const lengthM = polylineLengthM(route);
  const reach = lengthM < 15000 ? 800 : lengthM < 50000 ? 500 : 250;
  const around = (r) => {
    const tol = r / 8;
    const line = reducePoints(simplify(route, tol), 300);
    return `(around:${Math.round(r + tol)},${line.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join(',')})`;
  };
  const q = `[out:json][timeout:60];(`
    + `way["highway"~"^(${MAJOR.join('|')})(_link)?$"]${around(reach * MAJOR_REACH)};`
    + `way["highway"~"^(${[...NORMAL, ...SMALL].join('|')})$"]["service"!~"parking_aisle|driveway"]["area"!="yes"]${around(reach)};`
    + `);out tags geom;`;
  return selectStreets(await overpass(q), route, maxPoints, reach);
}

export function flattenSegments(streets) {
  const flat = [];
  streets.forEach((s, i) => {
    if (i) flat.push({ lat: 999, lng: 999 });
    flat.push(...s.pts);
  });
  return flat;
}

export function toGPX(name, track, timeISO) {
  const pts = track.map(([lat, lng]) => `      <trkpt lat="${lat}" lon="${lng}"></trkpt>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="CykloComp" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${name}</name><time>${timeISO}</time></metadata>
  <trk>
    <name>${name}</name>
    <type>cycling</type>
    <trkseg>
${pts}
    </trkseg>
  </trk>
</gpx>
`;
}
