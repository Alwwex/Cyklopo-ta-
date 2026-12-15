// JIZDA - palubni deska ve stylu displeje (oblouk rychlosti + dlazdice),
// na pocitaci navic ziva mapa s projetou stopou a naplanovanou trasou.
/* global L */
import { bus, $, fmtTime, fmtNum, cssVar, lerpColor, openModal } from './util.js';
import { state, send } from './device.js';
import { icon } from './icons.js';
import { connectOptions, bindConnectOptions } from './connect-ui.js';
import { LAYERS } from './view-map.js';
import { loadSettings, loadPlan } from './storage.js';

const SEGS = 45;
const CX = 120, CY = 118, R_OUT = 110, R_IN = 94;
let root;
let segEls = [];
let gaugeMax = 60;
let litCount = -1;
let wakeLock = null;
let live = null;   // { map, pos, line, route, follow }

function segPath(i) {
  const a0 = ((135 + i * 6 + 0.6) * Math.PI) / 180;
  const a1 = ((135 + i * 6 + 5.4) * Math.PI) / 180;
  const p = (r, a) => `${(CX + Math.cos(a) * r).toFixed(1)},${(CY + Math.sin(a) * r).toFixed(1)}`;
  return `M${p(R_IN, a0)} L${p(R_OUT, a0)} L${p(R_OUT, a1)} L${p(R_IN, a1)} Z`;
}

function markerPath(kmh) {
  const a = ((135 + (270 * Math.min(kmh, gaugeMax)) / gaugeMax) * Math.PI) / 180;
  const c = Math.cos(a), s = Math.sin(a);
  const tip = [CX + c * 90, CY + s * 90], base = [CX + c * 80, CY + s * 80];
  const px = -s * 5, py = c * 5;
  return `M${tip[0]},${tip[1]} L${base[0] + px},${base[1] + py} L${base[0] - px},${base[1] - py} Z`;
}

function gaugeSvg() {
  let segs = '';
  for (let i = 0; i < SEGS; i++) segs += `<path class="seg" d="${segPath(i)}"/>`;
  let ticks = '';
  for (let v = 0; v <= gaugeMax; v += gaugeMax > 45 ? 10 : 5) {
    const a = ((135 + (270 * v) / gaugeMax) * Math.PI) / 180;
    ticks += `<circle cx="${CX + Math.cos(a) * 76}" cy="${CY + Math.sin(a) * 76}" r="1.6" fill="var(--muted)"/>`;
    const lx = CX + Math.cos(a) * 64, ly = CY + Math.sin(a) * 64 + 3;
    if (v === 0 || v === gaugeMax || v === gaugeMax / 2) ticks += `<text x="${lx}" y="${ly}" font-size="9" fill="var(--muted)" text-anchor="middle">${v}</text>`;
  }
  return `<svg viewBox="0 0 240 206" aria-label="Rychlost">
    <g id="segs">${segs}</g>${ticks}
    <path id="mkMax" fill="var(--danger)" d=""/>
    <path id="mkAvg" fill="var(--accent)" d=""/>
  </svg>`;
}

const TILES = [
  ['dst', 'Vzdálenost', 'km'], ['avg', 'Průměr', 'km/h'], ['max', 'Max', 'km/h'],
  ['asc', 'Stoupání', 'm'], ['alt', 'Výška', 'm'], ['grd', 'Sklon', '%'],
  ['hr', 'Tep', 'bpm'], ['cad', 'Kadence', 'rpm'], ['bat', 'Baterie', '%'],
];

export function initRide(el) {
  root = el;
  root.innerHTML = `
  <section id="rideOffline" class="hero">
    <div class="hero-art">
      <svg viewBox="0 0 120 84" aria-hidden="true">
        <defs><linearGradient id="hg" x1="0" x2="1"><stop offset="0" stop-color="var(--g-lo)"/><stop offset=".55" stop-color="var(--g-mid)"/><stop offset="1" stop-color="var(--accent)"/></linearGradient></defs>
        <path d="M14 70 A46 46 0 1 1 106 70" fill="none" stroke="var(--track)" stroke-width="9" stroke-linecap="round"/>
        <path class="hero-arc" d="M14 70 A46 46 0 0 1 84 30" fill="none" stroke="url(#hg)" stroke-width="9" stroke-linecap="round"/>
        <text x="60" y="66" text-anchor="middle" font-family="DSEG7" font-size="21" fill="var(--text)">24.5</text>
      </svg>
    </div>
    <h2>Připoj svůj CykloComp</h2>
    <p>Rychlost, mapa, trasy a historie jízd – ${window.cykloNative ? 'přes Bluetooth' : 'přes USB kabel nebo Bluetooth'}.</p>
    ${connectOptions()}
  </section>

  <section id="rideOnline" class="dash hidden">
    <div class="dash-left">
      <div class="panel gauge-card">
        <div class="status-strip" id="strip"></div>
        <div class="gauge-wrap">
          ${gaugeSvg()}
          <div class="speed">
            <div class="msg" id="spMsg"></div>
            <div class="num" id="spNum"><span class="ghost">88.8</span><span class="val" id="spVal">0.0</span></div>
            <div class="unit">km/h</div>
          </div>
          <div class="ride-time" id="rideTime">0:00</div>
        </div>
        <div class="ride-actions" id="actions"></div>
        <div class="row ride-tools">
          <button class="btn ghost small" id="btnWake">${icon('sun')}<span>Nezhasínat</span></button>
          <button class="btn ghost small" id="btnScreen">${icon('screen')}<span>Obrazovka CykloCompu</span></button>
          <button class="btn ghost small" id="btnDevOut" title="Oddálit mapu na displeji CykloCompu" aria-label="Oddálit mapu na displeji CykloCompu"><span>Mapa −</span></button>
          <button class="btn ghost small" id="btnDevIn" title="Přiblížit mapu na displeji CykloCompu" aria-label="Přiblížit mapu na displeji CykloCompu"><span>Mapa +</span></button>
        </div>
      </div>
      <div class="tiles">
        ${TILES.map(([k, l, u]) => `<div class="tile"><div class="l">${l}</div><div class="v"><span id="t_${k}">--</span><small>${u}</small></div></div>`).join('')}
      </div>
    </div>
    <div class="panel dash-map">
      <div id="liveMap"></div>
      <div class="live-top"><span class="live-dot"></span><span id="liveTxt">čekám na GPS</span></div>
      <div class="live-actions">
        <button class="fab small on" id="liveFollow" title="Sledovat polohu">${icon('locate')}</button>
        <button class="fab small" id="liveOpen" title="Otevřít mapu">${icon('external')}</button>
      </div>
    </div>
  </section>`;

  segEls = [...root.querySelectorAll('.seg')];
  bindConnectOptions($('#rideOffline', root));
  $('#btnWake', root).onclick = toggleWake;
  $('#btnScreen', root).onclick = () => {
    const scr = ((state.status?.scr ?? 0) + 1) % 4;
    send(`SCREEN:${scr}`).catch(() => {});
    if (state.status) state.status.scr = scr;
  };
  const zoomDevice = (cmd) => {
    send('SCREEN:2').then(() => send(cmd)).catch(() => {});
    if (state.status) state.status.scr = 2;
  };
  $('#btnDevOut', root).onclick = () => zoomDevice('ZOOM:-');
  $('#btnDevIn', root).onclick = () => zoomDevice('ZOOM:+');
  $('#liveOpen', root).onclick = () => bus.emit('goto', 'map');
  $('#liveFollow', root).onclick = () => {
    if (!live) return;
    live.follow = !live.follow;
    $('#liveFollow', root).classList.toggle('on', live.follow);
    if (live.follow && state.tel?.fix) live.map.setView([state.tel.lat, state.tel.lng], Math.max(live.map.getZoom(), 15));
  };

  bus.on('connection', renderConn);
  bus.on('telemetry', renderTel);
  bus.on('status', (s) => {
    if (s.gmax && s.gmax !== gaugeMax) { gaugeMax = s.gmax; rebuildGauge(); }
    $('#t_grd').textContent = fmtNum(s.grd, 1);
  });
  bus.on('theme', () => { litCount = -1; if (state.tel) renderTel(state.tel); });
  bus.on('plan', drawLiveRoute);
  bus.on('layer', () => { if (live) setLiveLayer(); });
  window.addEventListener('resize', () => { ensureLiveMap(); live?.map.invalidateSize(); });
  renderConn(state.conn);
}

export function onShowRide() {
  setTimeout(() => { ensureLiveMap(); live?.map.invalidateSize(); }, 30);
}

function rebuildGauge() {
  const wrap = $('.gauge-wrap', root);
  wrap.querySelector('svg').outerHTML = gaugeSvg();
  segEls = [...root.querySelectorAll('.seg')];
  litCount = -1;
}

function renderConn(c) {
  const online = c === 'connected' || (c === 'connecting' && state.tel);
  $('#rideOffline', root).classList.toggle('hidden', online);
  $('#rideOnline', root).classList.toggle('hidden', !online);
  root.classList.toggle('centered', !online);
  if (online) {
    if (state.tel) renderTel(state.tel);
    else renderActions(false, false);
    setTimeout(() => { ensureLiveMap(); live?.map.invalidateSize(); }, 30);
  }
}

// ---------- ziva mapa (jen kdyz je videt - na pocitaci) ----------
function setLiveLayer() {
  const l = LAYERS[loadSettings().mapLayer] || LAYERS.cyclosm;
  if (live.tiles) live.map.removeLayer(live.tiles);
  live.tiles = L.tileLayer(l.url, { maxZoom: l.max, subdomains: 'abc', crossOrigin: true }).addTo(live.map);
}

function ensureLiveMap() {
  const el = $('#liveMap', root);
  if (live || !el || !el.offsetParent || typeof L === 'undefined') return;
  const map = L.map(el, { zoomControl: false, attributionControl: false }).setView([50.0755, 14.4378], 14);
  live = { map, follow: true };
  setLiveLayer();
  live.route = L.polyline([], { color: '#3c8cff', weight: 5, opacity: 0.85 }).addTo(map);
  live.line = L.polyline(state.ridden, { color: '#ff7a1a', weight: 5 }).addTo(map);
  live.pos = L.marker([0, 0], { icon: L.divIcon({ className: '', html: '<div class="pos-marker"></div>', iconSize: [22, 22], iconAnchor: [11, 11] }), interactive: false });
  map.on('dragstart', () => { live.follow = false; $('#liveFollow', root).classList.remove('on'); });
  drawLiveRoute();
  if (state.tel?.fix) updateLive(state.tel);
}

function drawLiveRoute() {
  if (!live) return;
  const plan = loadPlan();
  live.route.setLatLngs((plan.route || []).map((p) => [p.lat, p.lng]));
  if (!state.tel?.fix && plan.route?.length > 1) live.map.fitBounds(live.route.getBounds(), { padding: [30, 30] });
}

function updateLive(t) {
  $('#liveTxt', root).textContent = `${t.lat.toFixed(5)}° N  ${t.lng.toFixed(5)}° E`;
  root.querySelector('.live-dot')?.classList.add('on');
  if (!live) return;
  live.pos.setLatLng([t.lat, t.lng]);
  if (!live.map.hasLayer(live.pos)) { live.pos.addTo(live.map); live.map.setView([t.lat, t.lng], 15); }
  live.line.setLatLngs(state.ridden);
  if (live.follow) live.map.panTo([t.lat, t.lng], { animate: true });
}

// ---------- budik + dlazdice ----------
function segColor(i) {
  const t = i / (SEGS - 1);
  const lo = cssVar('--g-lo'), mid = cssVar('--g-mid'), hi = cssVar('--g-hi');
  return t < 0.5 ? lerpColor(lo, mid, t * 2) : lerpColor(mid, hi, (t - 0.5) * 2);
}

function renderGauge(kmh) {
  const n = Math.max(0, Math.min(SEGS, Math.round((kmh / gaugeMax) * SEGS)));
  if (n === litCount) return;
  const track = cssVar('--track');
  segEls.forEach((el, i) => { el.setAttribute('fill', i < n ? segColor(i) : track); el.classList.toggle('lit', i < n); });
  litCount = n;
}

function renderTel(t) {
  if (!root) return;
  const fix = t.fix === 1;
  const v = fix ? t.spd : 0;
  renderGauge(v);
  const avg = t.tim > 0 ? t.dst / (t.tim / 3600) : 0;
  $('#mkAvg', root).setAttribute('d', t.rid || t.dst > 0.1 ? markerPath(avg) : '');
  $('#mkMax', root).setAttribute('d', t.max > 1 ? markerPath(t.max) : '');

  const txt = Math.min(v, 99.9).toFixed(1);
  $('#spVal', root).textContent = txt.length < 4 ? `!${txt}` : txt; // "!" = prazdna pozice v DSEG7
  $('#spNum', root).classList.toggle('nofix', !fix);
  const apa = state.status?.apa === 1;
  $('#spMsg', root).textContent = !fix ? 'HLEDÁM GPS' : t.pau ? 'PAUZA' : (t.rid && apa) ? 'AUTOPAUZA' : (state.status?.sim ? 'SIMULACE' : '');

  const rt = $('#rideTime', root);
  rt.textContent = fmtTime(t.tim);
  rt.className = `ride-time ${t.rid ? (t.pau || apa ? 'paused' : 'rec') : ''}`;

  $('#t_dst').textContent = t.dst.toFixed(2);
  $('#t_avg').textContent = avg.toFixed(1);
  $('#t_max').textContent = fmtNum(t.max, 1);
  $('#t_asc').textContent = t.asc != null ? Math.round(t.asc) : '--';
  $('#t_alt').textContent = fix ? Math.round(t.alt) : '--';
  $('#t_hr').textContent = t.hr ? t.hr : '--';
  $('#t_cad').textContent = t.cad ? t.cad : '--';
  $('#t_bat').textContent = t.bat == null || t.bat < 0 ? '--' : t.bat > 100 ? 'USB' : t.bat;

  const k = state.dev?.kind;
  $('#strip', root).innerHTML = `
    ${t.rid ? (t.pau ? '<span class="badge pause">❚❚ PAUZA</span>' : '<span class="badge rec">ZÁZNAM</span>') : '<span class="badge">STOP</span>'}
    <span class="badge">${icon('sat')}${fix ? `${t.sat} sat` : 'hledám'}</span>
    <span class="badge">${k === 'usb' ? `${icon('usb')}USB` : k === 'ble' ? `${icon('bluetooth')}BT` : `${icon('demo')}DEMO`}</span>
    ${state.syncing ? `<span class="badge">${icon('sync')}sync</span>` : ''}`;
  renderActions(t.rid === 1, t.pau === 1);
  if (fix) updateLive(t);
  else $('#liveTxt', root).textContent = 'čekám na GPS';
}

let lastActions = '';
function renderActions(rec, paused) {
  const key = `${rec}-${paused}`;
  if (key === lastActions) return;
  lastActions = key;
  const a = $('#actions', root);
  if (!rec) {
    a.innerHTML = `<button class="btn go" id="aStart">${icon('play')}ZAČÍT JÍZDU</button>`;
    $('#aStart', a).onclick = () => send('RIDE:START').catch(() => {});
  } else {
    a.innerHTML = `<div class="row">
      <button class="btn ghost" id="aPause">${paused ? `${icon('play')}POKRAČOVAT` : `${icon('pause')}PAUZA`}</button>
      <button class="btn danger" id="aStop">${icon('stop')}UKONČIT</button></div>`;
    $('#aPause', a).onclick = () => send(paused ? 'RIDE:RESUME' : 'RIDE:PAUSE').catch(() => {});
    $('#aStop', a).onclick = () => {
      const m = openModal(`<h2>Ukončit jízdu?</h2><p class="muted">Jízda se uloží v CykloCompu a stáhne do historie.</p>
        <div class="row"><button class="btn ghost" data-close>Zpět</button><button class="btn danger" id="cfStop">Ukončit</button></div>`);
      $('#cfStop', m.root).onclick = () => { m.close(); send('RIDE:STOP').catch(() => {}); };
    };
  }
}

async function toggleWake() {
  const b = $('#btnWake', root);
  try {
    const native = window.cykloNative?.keepAwake;          // aplikace pro telefon
    if (native) {
      if (wakeLock) { await native.off(); wakeLock = null; } else { await native.on(); wakeLock = native; }
    } else if (wakeLock) { await wakeLock.release(); wakeLock = null; }
    else if ('wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; b.classList.remove('on'); });
    }
  } catch (e) { console.warn(e); }
  b.classList.toggle('on', !!wakeLock);
}
