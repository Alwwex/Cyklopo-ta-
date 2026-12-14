// CykloComp web app - vstupni bod: navigace, pripojeni, tema, service worker.
import { bus, $, $$, openModal, escapeHtml } from './util.js';
import { state, connect, disconnect, tryAutoConnect } from './device.js';
import { applyTheme } from './theme.js';
import { icon } from './icons.js';
import { openConnectModal } from './connect-ui.js';
import { initRide, onShowRide } from './view-ride.js';
import { initMap, onShowMap } from './view-map.js';
import { initHistory } from './view-history.js';
import { initProfile, render as renderProfile } from './view-profile.js';
import { initSettings } from './view-settings.js';
import { initWiring } from './view-wiring.js';
import { initConsole, onShowConsole } from './view-console.js';

// Mac aplikace (Electron) o sobe rekne v preload skriptu
const desktop = window.cyklo || null;
if (desktop?.desktop) document.documentElement.classList.add('desktop-app', `os-${desktop.platform}`);

const NAV = [
  { id: 'ride', label: 'Jízda', title: 'Jízda', init: initRide, show: onShowRide },
  { id: 'map', label: 'Mapa', title: 'Mapa a trasy', init: initMap, show: onShowMap },
  { id: 'history', label: 'Historie', title: 'Historie jízd', init: initHistory },
  { id: 'profile', label: 'Profil', title: 'Profil a odznaky', init: initProfile, show: renderProfile },
  { id: 'settings', label: 'Nastavení', title: 'Nastavení', init: initSettings },
  { id: 'wiring', label: 'Zapojení', title: 'Zapojení a piny', init: initWiring, group: 'Hardware' },
  { id: 'console', label: 'Konzole', title: 'USB konzole', init: initConsole, show: onShowConsole },
];
const views = Object.fromEntries(NAV.map((n) => [n.id, { ...n, el: $(`#v-${n.id}`) }]));
let current = null;

$('#sideNav').innerHTML = NAV.map((n) => `
  ${n.group ? `<div class="side-group">${n.group}</div>` : ''}
  <button data-tab="${n.id}">${icon(n.id)}<span>${n.label}</span>
    ${n.id === 'console' ? '<span class="side-badge hidden" id="usbBadge">USB</span>' : ''}</button>`).join('');
$('#tabs').innerHTML = NAV.slice(0, 5).map((n) => `<button data-tab="${n.id}">${icon(n.id)}${n.label}</button>`).join('');

export function showTab(name) {
  if (!views[name]) name = 'ride';
  current = name;
  Object.entries(views).forEach(([k, v]) => v.el.classList.toggle('hidden', k !== name));
  $$('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  $('#pageTitle').textContent = views[name].title;
  views[name].show && views[name].show();
  history.replaceState(null, '', `#${name}`);
}

// ---------- stav pripojeni: cip nahore + karta v postrannim panelu ----------
function transportIcon() {
  const k = state.dev?.kind;
  return k === 'usb' ? icon('usb') : k === 'ble' ? icon('bluetooth') : icon('demo');
}

function renderConnChip() {
  const c = state.conn;
  const label = c === 'connected' ? (state.dev?.name || 'CykloComp') : c === 'connecting' ? 'Připojuji…' : 'Připojit';
  $('#connChip').innerHTML = `<span class="dot ${c === 'connected' ? 'on' : c === 'connecting' ? 'busy' : ''}"></span>${escapeHtml(label)}`;
  $('#connChip').classList.toggle('cta', c === 'disconnected');
}

function batteryHtml(t) {
  if (!t || t.bat == null || t.bat < 0) return '';
  const usb = t.bat > 100;
  const pct = usb ? 100 : t.bat;
  const cls = usb ? 'chg' : pct <= 15 ? 'low' : '';
  return `<div class="dev-bat ${cls}"><div class="bat"><div style="width:${pct}%"></div></div>
    <span>${usb ? 'nabíjí (USB)' : `${pct} %`}</span></div>`;
}

let lastCard = '';
function renderDevCard() {
  const c = state.conn;
  const t = state.tel;
  const s = state.status;
  let html;
  if (c === 'connected') {
    html = `<div class="dev-card on">
      <div class="dev-top"><span class="dev-ic">${transportIcon()}</span>
        <div class="dev-name"><b>${escapeHtml(state.dev?.name || 'CykloComp')}</b>
        <span>${s ? `fw ${escapeHtml(s.fw || '?')} · ${s.brd === 1 ? 'CykloPCB' : 'breadboard'}` : 'čtu stav…'}</span></div></div>
      ${batteryHtml(t)}
      <div class="dev-meta"><span>${icon('sat')}${t?.fix ? `${t.sat} sat` : 'hledá GPS'}</span>
        ${state.syncing ? `<span>${icon('sync')}synchronizuji</span>` : ''}</div>
      <button class="btn ghost small" id="cardDisc">${icon('unplug')}Odpojit</button></div>`;
  } else if (c === 'connecting') {
    html = `<div class="dev-card"><div class="dev-top"><span class="spinner"></span>
      <div class="dev-name"><b>Připojuji…</b><span>${state.dev?.kind === 'usb' ? 'čekám na USB kabel' : 'hledám CykloComp'}</span></div></div>
      <button class="btn ghost small" id="cardDisc">Zrušit</button></div>`;
  } else {
    html = `<div class="dev-card off"><div class="dev-top"><span class="dev-ic muted">${icon('unplug')}</span>
      <div class="dev-name"><b>Nepřipojeno</b><span>zapoj CykloComp kabelem</span></div></div>
      <div class="row"><button class="btn small" data-conn="usb">${icon('usb')}USB</button>
      <button class="btn ghost small" data-conn="ble">${icon('bluetooth')}BT</button></div></div>`;
  }
  if (html === lastCard) return;
  lastCard = html;
  const box = $('#devCard');
  box.innerHTML = html;
  const d = $('#cardDisc', box);
  if (d) d.onclick = () => disconnect();
  $$('[data-conn]', box).forEach((b) => { b.onclick = () => connect(b.dataset.conn); });
}

$('#connChip').onclick = () => {
  if (state.conn === 'connected') {
    const s = state.status;
    const m = openModal(`<div class="modal-head"><span class="dev-ic big">${transportIcon()}</span>
      <div><h2>${escapeHtml(state.dev?.name || 'CykloComp')}</h2>
      <p class="muted">Firmware ${escapeHtml(s?.fw || '?')} · ${s?.brd === 1 ? 'CykloPCB' : 'breadboard'} · baterie ${state.tel?.bat > 100 ? 'USB' : `${state.tel?.bat ?? '--'} %`}</p></div></div>
      <div class="row"><button class="btn ghost" data-close>Zavřít</button><button class="btn danger" id="mDisc">${icon('unplug')}Odpojit</button></div>`);
    $('#mDisc', m.root).onclick = () => { m.close(); disconnect(); };
  } else if (state.conn !== 'connecting') {
    openConnectModal();
  }
};

// ---------- start ----------
NAV.forEach((n) => views[n.id].init(views[n.id].el));
$$('[data-tab]').forEach((b) => { b.onclick = () => showTab(b.dataset.tab); });
bus.on('connection', () => {
  renderConnChip(); renderDevCard();
  $('#usbBadge')?.classList.toggle('hidden', !(state.conn === 'connected' && state.dev?.kind === 'usb'));
});
bus.on('telemetry', renderDevCard);
bus.on('status', renderDevCard);
bus.on('sync', renderDevCard);
bus.on('goto', showTab);
renderConnChip();
renderDevCard();
applyTheme();

// Cmd/Ctrl + 1..7 = prepnuti zalozky (pocitac)
document.addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
  const i = Number(e.key) - 1;
  if (NAV[i]) { e.preventDefault(); showTab(NAV[i].id); }
});

showTab(location.hash.slice(1) || 'ride');

if (new URLSearchParams(location.search).has('demo')) connect('demo');
else tryAutoConnect();

// offline cache jen pro web: ne v Mac aplikaci, v aplikaci pro telefon ani pri vyvoji (npm start)
const devServer = !!import.meta.env?.DEV;
if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !desktop?.desktop && !window.cykloNative && !devServer) {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
}

export { current };
