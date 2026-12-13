// HISTORIE - jizdy stazene z CykloCompu, detail s mapou, export GPX pro Stravu.
/* global L */
import { bus, $, fmtTime, fmtDate, toast, openModal, download } from './util.js';
import { loadRides, deleteRide } from './storage.js';
import { state, syncRides } from './device.js';
import { toGPX } from './routing.js';
import { LAYERS } from './view-map.js';
import { icon } from './icons.js';

let root;

function miniTrack(track) {
  if (!track || track.length < 2) return '<div class="mini-track none"></div>';
  let s = 90, n = -90, w = 180, e = -180;
  for (const [la, lo] of track) { s = Math.min(s, la); n = Math.max(n, la); w = Math.min(w, lo); e = Math.max(e, lo); }
  const kx = Math.cos(((s + n) / 2) * Math.PI / 180);
  const W = 300, H = 90, pad = 8;
  const sx = (e - w) * kx || 1e-6, sy = (n - s) || 1e-6;
  const k = Math.min((W - 2 * pad) / sx, (H - 2 * pad) / sy);
  const ox = (W - sx * k) / 2, oy = (H - sy * k) / 2;
  const step = Math.max(1, Math.floor(track.length / 150));
  const pts = [];
  for (let i = 0; i < track.length; i += step) pts.push(`${(ox + (track[i][1] - w) * kx * k).toFixed(1)},${(H - oy - (track[i][0] - s) * k).toFixed(1)}`);
  const [x0, y0] = pts[0].split(','), [x1, y1] = pts[pts.length - 1].split(',');
  return `<svg class="mini-track" viewBox="0 0 ${W} ${H}">
    <polyline points="${pts.join(' ')}" fill="none" stroke="var(--accent)" stroke-opacity=".25" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/>
    <polyline points="${pts.join(' ')}" fill="none" stroke="var(--accent)" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="${x0}" cy="${y0}" r="4" fill="var(--ok)"/><circle cx="${x1}" cy="${y1}" r="4" fill="var(--text)"/></svg>`;
}

const syncLabel = () => `${icon('sync')}<span>Stáhnout jízdy z CykloCompu</span>`;

export function initHistory(el) {
  root = el;
  root.innerHTML = `<div class="wrap wide">
    <div class="hist-head">
      <div class="hist-kpis" id="hKpis"></div>
      <button class="btn" id="hSync">${syncLabel()}</button>
    </div>
    <div id="hList" class="ride-grid"></div></div>`;
  $('#hSync', root).onclick = () => {
    if (state.conn !== 'connected') { toast('Nejdřív připoj CykloComp'); return; }
    syncRides({ quiet: false });
  };
  bus.on('rides-changed', render);
  bus.on('sync', (s) => {
    const b = $('#hSync', root);
    b.disabled = s.active;
    b.innerHTML = s.active ? `${icon('sync', 'spin')}<span>Stahuji… ${Math.round(s.progress * 100)} %</span>` : syncLabel();
  });
  render();
}

async function render() {
  const rides = await loadRides();
  const list = $('#hList', root);
  const km = rides.reduce((a, r) => a + (r.distanceKm || 0), 0);
  const sec = rides.reduce((a, r) => a + (r.timeS || 0), 0);
  const asc = rides.reduce((a, r) => a + (r.ascentM || 0), 0);
  $('#hKpis', root).innerHTML = `
    <div><b>${rides.length}</b><span>jízd</span></div>
    <div><b>${km.toFixed(km < 100 ? 1 : 0)}</b><span>km</span></div>
    <div><b>${(sec / 3600).toFixed(1)}</b><span>hodin</span></div>
    <div><b>${Math.round(asc)}</b><span>m stoupání</span></div>`;
  if (!rides.length) {
    list.innerHTML = `<div class="empty">${icon('history', 'big')}<br>Zatím žádné jízdy.<br>Odjeď jízdu s CykloCompem – po připojení se sama stáhne sem.</div>`;
    return;
  }
  list.innerHTML = rides.map((r) => `
    <button class="panel ride-card" data-id="${r.id}">
      ${miniTrack(r.track)}
      <div class="head"><span class="date">${fmtDate(r.dateISO)}</span><span class="pts">+${r.points || 0} b.</span></div>
      <div class="grid">
        <div><b>${r.distanceKm.toFixed(1)}</b><span>km</span></div>
        <div><b>${fmtTime(r.timeS)}</b><span>čas</span></div>
        <div><b>${(r.avgKmh || 0).toFixed(1)}</b><span>prům.</span></div>
        <div><b>${Math.round(r.ascentM || 0)}</b><span>m ↑</span></div>
      </div>
    </button>`).join('');
  list.querySelectorAll('[data-id]').forEach((b) => { b.onclick = () => openDetail(rides.find((r) => r.id === b.dataset.id)); });
}

function openDetail(r) {
  const m = openModal(`
    <div class="detail">
      <div class="detail-map"><div id="rideMap"></div></div>
      <div class="detail-side">
        <h2>${fmtDate(r.dateISO)}</h2>
        <p class="muted small">${new Date(r.dateISO).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' })} · ${r.source === 'device' ? 'z CykloCompu' : 'z aplikace'}</p>
        <div class="tiles two">
          <div class="tile"><div class="l">Vzdálenost</div><div class="v">${r.distanceKm.toFixed(2)}<small>km</small></div></div>
          <div class="tile"><div class="l">Čas</div><div class="v">${fmtTime(r.timeS)}</div></div>
          <div class="tile"><div class="l">Průměr</div><div class="v">${(r.avgKmh || 0).toFixed(1)}<small>km/h</small></div></div>
          <div class="tile"><div class="l">Max</div><div class="v">${(r.maxKmh || 0).toFixed(1)}<small>km/h</small></div></div>
          <div class="tile"><div class="l">Stoupání</div><div class="v">${Math.round(r.ascentM || 0)}<small>m</small></div></div>
          <div class="tile"><div class="l">Body</div><div class="v">${r.points || 0}</div></div>
        </div>
        <div class="row" style="margin-top:14px">
          <button class="btn ghost" id="dDel">${icon('trash')}Smazat</button>
          <button class="btn" id="dGpx" ${r.track?.length > 1 ? '' : 'disabled'}>${icon('download')}GPX (Strava)</button>
        </div>
        <div style="height:8px"></div><button class="btn ghost" data-close>Zavřít</button>
      </div>
    </div>`, { wide: true });
  setTimeout(() => {
    const el = $('#rideMap', m.root);
    if (!r.track || r.track.length < 2) { el.innerHTML = '<div class="empty">Bez stopy</div>'; return; }
    const mm = L.map(el, { zoomControl: false, attributionControl: false });
    L.tileLayer(LAYERS.cyclosm.url, { subdomains: 'abc', maxZoom: 19 }).addTo(mm);
    L.polyline(r.track, { color: '#ff7a1a', weight: 11, opacity: 0.25 }).addTo(mm);
    const line = L.polyline(r.track, { color: '#ff7a1a', weight: 5 }).addTo(mm);
    L.circleMarker(r.track[0], { radius: 7, color: '#fff', fillColor: '#3cd264', fillOpacity: 1, weight: 2 }).addTo(mm);
    L.circleMarker(r.track[r.track.length - 1], { radius: 7, color: '#fff', fillColor: '#111', fillOpacity: 1, weight: 2 }).addTo(mm);
    mm.fitBounds(line.getBounds(), { padding: [24, 24] });
  }, 60);
  $('#dGpx', m.root).onclick = () => {
    const name = `CykloComp ${new Date(r.dateISO).toLocaleDateString('cs-CZ')}`;
    download(`cyklocomp-${r.dateISO.slice(0, 10)}.gpx`, toGPX(name, r.track, r.dateISO), 'application/gpx+xml');
  };
  $('#dDel', m.root).onclick = async () => {
    if (!confirm('Opravdu smazat tuto jízdu?')) return;
    await deleteRide(r.id);
    m.close();
    render();
    toast('Jízda smazána');
  };
}
