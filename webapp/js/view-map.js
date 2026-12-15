/* global L */
import { bus, $, toast, openModal, polylineLengthM, escapeHtml, sleep } from './util.js';
import { state } from './device.js';
import { computeRoute, reducePoints, fetchStreets, flattenSegments, ROUTE_PROFILES } from './routing.js';
import { packStreets, fwAtLeast } from './protocol.js';
import { loadPlan, savePlan, loadSettings, saveSettings } from './storage.js';
import { icon } from './icons.js';

export const LAYERS = {
  cyclosm: { label: 'CyclOSM', url: 'https://{s}.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png', attr: '© OpenStreetMap, CyclOSM', max: 20 },
  osm: { label: 'OSM', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attr: '© OpenStreetMap', max: 19 },
  topo: { label: 'Topo', url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', attr: '© OpenStreetMap, OpenTopoMap', max: 17 },
};

const wide = () => window.matchMedia('(min-width: 900px)').matches;

let map, tileLayer, posMarker, riddenLine, routeLine, wpLayer, viewEl;
let plan = loadPlan();
let planning = false;
let follow = true;
let debounce = null;
let profile = loadSettings().routeProfile;
let searchSeq = 0;
let lastSearchAt = 0;
let lastQuery = '';
let lastItems = [];

export function initMap(el) {
  viewEl = el;
  el.innerHTML = `
    <div id="map"></div>
    <div class="map-panel">
      <div class="map-top">
        <div class="map-search">
          ${icon('search')}
          <input id="mSearch" type="search" placeholder="Hledat místo… (Enter)" autocomplete="off" spellcheck="false" enterkeyhint="search">
        </div>
        <div class="search-res hidden" id="mResults"></div>
        <div class="stats">
          <span id="mDist">0<small>km</small></span>
          <span id="mAsc">0<small>m ↑</small></span>
          <span id="mSrc" class="muted small"></span>
          <span style="margin-left:auto"></span>
          <button class="chip" id="mGpx" title="Načíst trasu z GPX souboru">${icon('file')}GPX</button>
        </div>
        <div class="chips" id="mProfiles"></div>
        <div class="elev hidden" id="mElev"></div>
        <p class="plan-hint" id="mHint">Klikni na <b>Plánovat</b> a pak do mapy – body trasy jde přetahovat. Trasa se počítá po cyklostezkách a cestách (BRouter).</p>
        <input type="file" id="gpxFile" accept=".gpx,application/gpx+xml" class="hidden">
      </div>
      <div class="map-bottom">
        <button class="btn ghost" id="mPlan">${icon('plan')}<span>Plánovat</span></button>
        <button class="btn ghost" id="mUndo" title="Zpět (⌘Z)">${icon('undo')}<span>Zpět</span></button>
        <button class="btn ghost" id="mClear">${icon('trash')}<span>Smazat</span></button>
        <button class="btn" id="mSend">${icon('send')}<span>Odeslat</span></button>
      </div>
    </div>
    <div class="map-fab">
      <button class="fab" id="fabZoomIn" type="button" title="Přiblížit mapu" aria-label="Přiblížit mapu">+</button>
      <button class="fab" id="fabZoomOut" type="button" title="Oddálit mapu" aria-label="Oddálit mapu">−</button>
      <button class="fab" id="fabLayer" title="Vrstva mapy">${icon('layers')}</button>
      <button class="fab on" id="fabFollow" title="Sledovat polohu">${icon('locate')}</button>
    </div>`;

  map = L.map($('#map', el), { zoomControl: false, attributionControl: true }).setView([50.0755, 14.4378], 13);
  $('#fabZoomIn', el).onclick = () => map.zoomIn();
  $('#fabZoomOut', el).onclick = () => map.zoomOut();
  setLayer(loadSettings().mapLayer);
  wpLayer = L.layerGroup().addTo(map);
  routeLine = L.polyline([], { color: '#3c8cff', weight: 6, opacity: 0.92 }).addTo(map);
  riddenLine = L.polyline([], { color: '#ff7a1a', weight: 5 }).addTo(map);
  posMarker = L.marker([0, 0], { icon: L.divIcon({ className: '', html: '<div class="pos-marker"></div>', iconSize: [22, 22], iconAnchor: [11, 11] }), interactive: false });

  map.on('click', (e) => {
    hideResults();
    if (!planning) return;
    plan.waypoints.push({ lat: e.latlng.lat, lng: e.latlng.lng });
    planChanged();
  });
  map.on('dragstart', () => { follow = false; $('#fabFollow').classList.remove('on'); });

  $('#mPlan', el).onclick = () => setPlanning(!planning);
  $('#mUndo', el).onclick = undo;
  $('#mClear', el).onclick = () => {
    plan = { waypoints: [], route: [], distanceM: 0, ascentM: 0, elevations: [] };
    savePlan(plan); drawPlan();
    if (state.conn === 'connected') state.dev.send('RT:CLEAR').catch(() => {});
  };
  $('#mSend', el).onclick = sendToDevice;
  $('#fabFollow', el).onclick = () => {
    follow = !follow;
    $('#fabFollow').classList.toggle('on', follow);
    if (follow && state.tel?.fix) map.setView([state.tel.lat, state.tel.lng], Math.max(map.getZoom(), 15));
  };
  $('#fabLayer', el).onclick = () => {
    const keys = Object.keys(LAYERS);
    const s = loadSettings();
    const next = keys[(keys.indexOf(s.mapLayer) + 1) % keys.length];
    saveSettings({ ...s, mapLayer: next });
    setLayer(next);
    bus.emit('layer', next);
    toast(`Mapa: ${LAYERS[next].label}`);
  };
  $('#mGpx', el).onclick = () => $('#gpxFile').click();
  $('#gpxFile', el).onchange = importGpx;
  $('#mSearch', el).addEventListener('input', (e) => {
    if (e.target.value.trim() !== lastQuery) hideResults();
  });
  $('#mSearch', el).addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const q = e.target.value.trim();
      if (q === lastQuery && lastItems.length && !$('#mResults').classList.contains('hidden')) goTo(lastItems[0]);
      else search(q);
    }
    if (e.key === 'Escape') { searchSeq++; e.target.value = ''; lastQuery = ''; hideResults(); }
  });
  $('#mSearch', el).addEventListener('search', (e) => {
    if (!e.target.value) { searchSeq++; lastQuery = ''; hideResults(); }
  });

  document.addEventListener('keydown', (e) => {
    if (!el.offsetParent || e.target.closest('input, textarea, select')) return;
    if (e.key === 'Escape' && planning) setPlanning(false);
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
  });

  renderProfiles();
  drawPlan();
  if (plan.route.length > 1) fitRoute(plan.route);

  bus.on('telemetry', (t) => {
    if (t.fix !== 1) return;
    posMarker.setLatLng([t.lat, t.lng]);
    if (!map.hasLayer(posMarker)) posMarker.addTo(map);
    riddenLine.setLatLngs(state.ridden);
    if (follow && !planning && el.offsetParent) map.panTo([t.lat, t.lng], { animate: true });
  });
}

export function onShowMap() {
  setTimeout(() => {
    map.invalidateSize();
    if (follow && state.tel?.fix) map.setView([state.tel.lat, state.tel.lng], Math.max(map.getZoom(), 15));
  }, 50);
}

function fitRoute(route) {
  const b = L.latLngBounds(route.map((p) => [p.lat, p.lng]));
  if (wide()) map.fitBounds(b, { paddingTopLeft: [420, 40], paddingBottomRight: [70, 40] });
  else map.fitBounds(b, { padding: [40, 140] });
}

function setPlanning(on) {
  planning = on;
  const b = $('#mPlan');
  b.innerHTML = planning ? `${icon('check')}<span>Hotovo</span>` : `${icon('plan')}<span>Plánovat</span>`;
  b.classList.toggle('on', planning);
  viewEl.classList.toggle('planning', planning);
  if (planning) {
    follow = false;
    $('#fabFollow').classList.remove('on');
    toast(wide() ? 'Klikej do mapy a přidávej body trasy (Esc = hotovo)' : 'Klepej do mapy a přidávej body trasy');
  }
}

function undo() {
  if (!plan.waypoints.length) return;
  plan.waypoints.pop();
  planChanged();
}

function setLayer(key) {
  const l = LAYERS[key] || LAYERS.cyclosm;
  if (tileLayer) map.removeLayer(tileLayer);
  tileLayer = L.tileLayer(l.url, { maxZoom: l.max, attribution: l.attr, subdomains: 'abc', crossOrigin: true }).addTo(map);
}

function renderProfiles() {
  const box = $('#mProfiles');
  box.innerHTML = ROUTE_PROFILES.map((p) => `<button class="chip ${p.id === profile ? 'on' : ''}" data-p="${p.id}">${p.label}</button>`).join('');
  box.querySelectorAll('[data-p]').forEach((b) => {
    b.onclick = () => {
      profile = b.dataset.p;
      saveSettings({ ...loadSettings(), routeProfile: profile });
      renderProfiles();
      planChanged();
    };
  });
}

function hideResults() { $('#mResults')?.classList.add('hidden'); }

async function search(q) {
  if (q.length < 2) return;
  const box = $('#mResults');
  const my = ++searchSeq;
  lastQuery = q;
  lastItems = [];
  box.innerHTML = '<div class="empty small">Hledám…</div>';
  box.classList.remove('hidden');
  try {
    const wait = lastSearchAt + 1100 - Date.now();
    if (wait > 0) await sleep(wait);
    if (my !== searchSeq) return;
    lastSearchAt = Date.now();
    const c = map.getCenter();
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=cs&q=${encodeURIComponent(q)}`
      + `&viewbox=${c.lng - 2},${c.lat + 1.2},${c.lng + 2},${c.lat - 1.2}`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`hledání ${res.status}`);
    const items = await res.json();
    if (my !== searchSeq) return;
    if (!items.length) { box.innerHTML = '<div class="empty small">Nic nenalezeno</div>'; return; }
    if (items.length === 1) { goTo(items[0]); return; }
    lastItems = items;
    box.innerHTML = items.map((it, i) => {
      const [name, ...rest] = it.display_name.split(', ');
      return `<button data-i="${i}"><b>${escapeHtml(name)}</b><span>${escapeHtml(rest.slice(0, 3).join(', '))}</span></button>`;
    }).join('');
    box.classList.remove('hidden');
    box.querySelectorAll('[data-i]').forEach((b) => { b.onclick = () => goTo(items[+b.dataset.i]); });
  } catch (e) {
    if (my !== searchSeq) return;
    hideResults();
    toast(`Hledání nefunguje: ${e.message}`);
  }
}

function goTo(it) {
  hideResults();
  $('#mSearch').value = it.display_name.split(', ')[0];
  follow = false;
  $('#fabFollow').classList.remove('on');
  const bb = it.boundingbox?.map(Number);
  if (bb && bb.length === 4) map.fitBounds([[bb[0], bb[2]], [bb[1], bb[3]]], { maxZoom: 16 });
  else map.setView([+it.lat, +it.lon], 15);
  if (planning) { plan.waypoints.push({ lat: +it.lat, lng: +it.lon }); planChanged(); }
}

function planChanged() {
  drawPlan();
  clearTimeout(debounce);
  debounce = setTimeout(recompute, 700);
}

async function recompute() {
  if (plan.waypoints.length < 2) {
    plan.route = []; plan.distanceM = 0; plan.ascentM = 0; plan.elevations = [];
    savePlan(plan); drawPlan();
    return;
  }
  $('#mSrc').textContent = 'počítám…';
  try {
    const r = await computeRoute(plan.waypoints, profile);
    Object.assign(plan, { route: r.coords, distanceM: r.distanceM, ascentM: r.ascentM, elevations: r.elevations, source: r.source });
  } catch (e) {
    toast(`Trasu se nepodařilo spočítat: ${e.message}`, 4000);
    Object.assign(plan, { route: plan.waypoints.slice(), distanceM: polylineLengthM(plan.waypoints), ascentM: 0, elevations: [], source: 'přímo' });
  }
  savePlan(plan);
  drawPlan();
}

function drawPlan() {
  wpLayer.clearLayers();
  plan.waypoints.forEach((w, i) => {
    const cls = i === 0 ? 'start' : i === plan.waypoints.length - 1 ? 'end' : '';
    const m = L.marker([w.lat, w.lng], {
      draggable: true,
      icon: L.divIcon({ className: '', html: `<div class="wp-marker ${cls}"></div>`, iconSize: [18, 18], iconAnchor: [9, 9] }),
    });
    m.on('dragend', () => { const p = m.getLatLng(); plan.waypoints[i] = { lat: p.lat, lng: p.lng }; planChanged(); });
    wpLayer.addLayer(m);
  });
  routeLine.setLatLngs(plan.route.map((p) => [p.lat, p.lng]));
  $('#mDist').innerHTML = `${(plan.distanceM / 1000).toFixed(1)}<small>km</small>`;
  $('#mAsc').innerHTML = `${Math.round(plan.ascentM || 0)}<small>m ↑</small>`;
  $('#mSrc').textContent = plan.source && plan.route.length ? plan.source : '';
  $('#mHint').classList.toggle('hidden', plan.waypoints.length > 1);
  drawElevation();
  bus.emit('plan', plan);
}

function drawElevation() {
  const box = $('#mElev');
  const el = (plan.elevations || []).filter((v) => v != null);
  if (el.length < 2) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  const min = Math.min(...el), max = Math.max(...el);
  const span = Math.max(10, max - min);
  const step = Math.max(1, Math.floor(el.length / 200));
  const pts = [];
  for (let i = 0; i < el.length; i += step) pts.push(`${((i / (el.length - 1)) * 300).toFixed(1)},${(52 - ((el[i] - min) / span) * 46).toFixed(1)}`);
  box.innerHTML = `<svg viewBox="0 0 300 54" preserveAspectRatio="none">
    <defs><linearGradient id="elg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".45"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>
    <polygon points="0,54 ${pts.join(' ')} 300,54" fill="url(#elg)"/>
    <polyline points="${pts.join(' ')}" fill="none" stroke="var(--accent)" stroke-width="1.6" vector-effect="non-scaling-stroke"/>
    <text x="3" y="11" font-size="9" fill="var(--muted)">${Math.round(max)} m</text>
    <text x="3" y="51" font-size="9" fill="var(--muted)">${Math.round(min)} m</text></svg>`;
}

async function importGpx(e) {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const xml = new DOMParser().parseFromString(await file.text(), 'application/xml');
  const nodes = [...xml.querySelectorAll('trkpt, rtept')];
  if (nodes.length < 2) { toast('V GPX není žádná trasa'); return; }
  const route = nodes.map((n) => ({ lat: +n.getAttribute('lat'), lng: +n.getAttribute('lon') }));
  const elevations = nodes.map((n) => { const e2 = n.querySelector('ele'); return e2 ? +e2.textContent : null; });
  let asc = 0;
  for (let i = 1; i < elevations.length; i++) if (elevations[i] != null && elevations[i - 1] != null && elevations[i] > elevations[i - 1]) asc += elevations[i] - elevations[i - 1];
  plan = { waypoints: [route[0], route[route.length - 1]], route, distanceM: polylineLengthM(route), ascentM: asc, elevations, source: file.name };
  savePlan(plan);
  drawPlan();
  fitRoute(route);
  toast(`Načteno ${route.length} bodů z GPX`);
}

let sending = false;

async function sendToDevice() {
  if (sending) { toast('Odesílání ještě běží…'); return; }
  if (plan.route.length < 2) { toast('Nejdřív naplánuj trasu (Plánovat) nebo načti GPX'); return; }
  if (state.conn !== 'connected') { toast('CykloComp není připojen'); return; }
  sending = true;
  const m = openModal(`<h2>Odesílám do CykloCompu</h2><p class="muted" id="sendStep">Trasa…</p><div class="progress"><div id="sendBar"></div></div>`);
  const fill = $('#sendBar'), step = $('#sendStep');
  const bar = (p, txt) => { fill.style.width = `${Math.round(p * 100)}%`; if (txt) step.textContent = txt; };
  const closeProgress = () => { if (fill.isConnected) m.close(); };
  try {
    const detailed = fwAtLeast(state.status?.fw, '2.1.0');
    await state.dev.send('RT:CLEAR');
    await state.dev.sendPoints(reducePoints(plan.route, detailed ? 1180 : 280), 'RT:P:', 'RT:BEGIN', 'RT:END', (p) => bar(p * 0.3, 'Trasa…'));
    bar(0.35, 'Stahuji ulice z OpenStreetMap… (může trvat i minutu)');
    let streets = [];
    try { streets = await fetchStreets(plan.route, detailed ? 13800 : 590); } catch (e) { console.warn(e); }
    const progress = (p) => bar(0.5 + p * 0.5, `Ulice (${streets.length})…`);
    if (streets.length && detailed) await state.dev.sendStreets(packStreets(streets), progress);
    else if (streets.length) await state.dev.sendPoints(flattenSegments(streets), 'MP:P:', 'MP:BEGIN', 'MP:END', progress);
    closeProgress();
    if (!streets.length) toast('Trasa odeslána, ale ulice se nepodařilo stáhnout – zkus Odeslat znovu za chvíli', 5000);
    else if (!detailed) toast('Trasa i ulice odeslány ✓ Pro podrobnou mapu s přiblížením nahraj firmware 2.1.0', 5000);
    else toast('Trasa i ulice jsou v CykloCompu ✓', 3500);
  } catch (e) {
    closeProgress();
    toast(`Odeslání selhalo: ${e.message || e}`, 4000);
  } finally {
    sending = false;
  }
}
