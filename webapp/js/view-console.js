// USB KONZOLE - vypis z CykloCompu a prime prikazy (jako Serial Monitor v Arduino IDE).
import { bus, $, $$, toast } from './util.js';
import { state, send } from './device.js';
import { icon } from './icons.js';

const MAX_LINES = 500;
const QUICK = [
  ['INFO', 'stav'], ['SIM:1', 'simulace'], ['SIM:0', 'konec simulace'], ['RIDE:START', 'start'],
  ['RIDE:STOP', 'stop'], ['SCREEN:2', 'mapa'], ['THEME:1', 'retro'], ['SYNC:LIST', 'uložené jízdy'],
];
const HELP = [
  ['RIDE:START | STOP | PAUSE | RESUME', 'jízda'], ['RESET_TRIP', 'vynulovat trip'],
  ['SCREEN:0–3', 'obrazovka (jízda, statistiky, mapa, systém)'], ['THEME:0–2', 'noc / retro / den'],
  ['ZOOM:+ | - | 0–4', 'přiblížení mapy (4 = celá trasa)'],
  ['BL:5–100', 'jas (CykloPCB)'], ['GAUGE:<km/h>', 'rozsah budíku'], ['CFG:FIELDS:a,b,c,d', 'dlaždice 0–13'],
  ['AP:0|1', 'autopauza'], ['SENS:0|1', 'BLE senzory'], ['AUTOOFF:<min>', 'automatické vypnutí'],
  ['ODO:<km>', 'odometr'], ['SIM:0|1', 'simulace GPS'], ['TIME:<unix>', 'hodiny'], ['SET_TZ:<h>', 'časové pásmo'],
  ['SYNC:LIST | SUM:id | TRK:id:strana | DEL:id', 'uložené jízdy'], ['PWROFF', 'vypnout'], ['INFO', 'pošli stav'],
];

let root, logEl;
let showTel = false;
let paused = false;
let telCount = 0;
const hist = [];
let histIdx = -1;

export function initConsole(el) {
  root = el;
  root.innerHTML = `<div class="wrap wide console">
    <div class="console-grid">
      <div class="panel console-panel">
        <div class="console-bar">
          <span class="c-state" id="cState"></span>
          <span style="margin-left:auto"></span>
          <button class="chip" id="cTel" title="Telemetrie chodí 1× za sekundu">Telemetrie <b id="cTelN">0</b></button>
          <button class="chip" id="cPause">${icon('pause')}Pozastavit</button>
          <button class="chip" id="cCopy">${icon('copy')}Kopírovat</button>
          <button class="chip" id="cClear">${icon('trash')}Vymazat</button>
        </div>
        <div class="console-log" id="cLog"></div>
        <form class="console-input" id="cForm" autocomplete="off">
          <span class="prompt">›</span>
          <input id="cIn" placeholder="Příkaz, např. INFO nebo SIM:1  (↑ historie)" spellcheck="false">
          <button class="btn small" type="submit">${icon('send')}Odeslat</button>
        </form>
        <div class="chips quick">${QUICK.map(([c, t]) => `<button class="chip" data-q="${c}" title="${t}">${c}</button>`).join('')}</div>
      </div>
      <div class="panel console-help">
        <h3>Příkazy</h3>
        ${HELP.map(([c, t]) => `<div class="help-row" data-fill="${c.split(' ')[0].replace(/[<|].*$/, '')}"><code>${c}</code><span>${t}</span></div>`).join('')}
        <p class="hint" style="text-align:left">Výpis řádků funguje přes <b>USB kabel</b>. Přes Bluetooth se tu ukazují jen odeslané příkazy.</p>
      </div>
    </div></div>`;
  logEl = $('#cLog', root);

  $('#cForm', root).onsubmit = (e) => {
    e.preventDefault();
    const inp = $('#cIn', root);
    const cmd = inp.value.trim();
    if (!cmd) return;
    hist.unshift(cmd);
    histIdx = -1;
    inp.value = '';
    exec(cmd);
  };
  $('#cIn', root).addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp' && hist.length) { histIdx = Math.min(hist.length - 1, histIdx + 1); e.target.value = hist[histIdx]; e.preventDefault(); }
    if (e.key === 'ArrowDown') { histIdx = Math.max(-1, histIdx - 1); e.target.value = histIdx >= 0 ? hist[histIdx] : ''; e.preventDefault(); }
  });
  $$('[data-q]', root).forEach((b) => { b.onclick = () => exec(b.dataset.q); });
  $$('[data-fill]', root).forEach((r) => {
    r.onclick = () => { const i = $('#cIn', root); i.value = r.dataset.fill; i.focus(); };
  });
  $('#cTel', root).onclick = () => { showTel = !showTel; $('#cTel', root).classList.toggle('on', showTel); };
  $('#cPause', root).onclick = () => {
    paused = !paused;
    $('#cPause', root).classList.toggle('on', paused);
    $('#cPause', root).innerHTML = paused ? `${icon('play')}Pokračovat` : `${icon('pause')}Pozastavit`;
  };
  $('#cClear', root).onclick = () => { logEl.innerHTML = ''; };
  $('#cCopy', root).onclick = async () => {
    try { await navigator.clipboard.writeText(logEl.innerText); toast('Výpis zkopírován'); } catch { toast('Kopírování nejde'); }
  };

  bus.on('devlog', add);
  bus.on('connection', renderState);
  renderState();
}

export function onShowConsole() {
  setTimeout(() => $('#cIn', root)?.focus(), 30);
  logEl.scrollTop = logEl.scrollHeight;
}

function exec(cmd) {
  if (state.conn !== 'connected') { toast('CykloComp není připojen'); return; }
  if (state.dev?.kind !== 'usb') add({ dir: 'out', kind: 'cmd', text: cmd });   // USB zapisuje sam
  send(cmd).catch((e) => toast(e.message));
}

function renderState() {
  const k = state.dev?.kind;
  const el = $('#cState', root);
  if (state.conn !== 'connected') el.innerHTML = `<span class="dot"></span>nepřipojeno`;
  else el.innerHTML = `<span class="dot on"></span>${k === 'usb' ? `${icon('usb')}USB · 115200` : k === 'ble' ? `${icon('bluetooth')}Bluetooth` : 'demo'}`;
}

function add(e) {
  if (e.kind === 'tel') {
    telCount++;
    const n = $('#cTelN', root);
    if (n) n.textContent = telCount;
    if (!showTel) return;
  }
  if (paused || !logEl) return;
  const stick = logEl.scrollTop + logEl.clientHeight >= logEl.scrollHeight - 30;
  const row = document.createElement('div');
  row.className = `ln ${e.dir} ${e.kind}`;
  const t = new Date();
  const ts = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}:${String(t.getSeconds()).padStart(2, '0')}`;
  row.innerHTML = `<span class="ts">${ts}</span><span class="tx"></span>`;
  row.lastChild.textContent = (e.dir === 'out' ? '› ' : '') + e.text;
  logEl.appendChild(row);
  while (logEl.childElementCount > MAX_LINES) logEl.firstElementChild.remove();
  if (stick) logEl.scrollTop = logEl.scrollHeight;
}
