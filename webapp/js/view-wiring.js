// ZAPOJENI - piny pro nepajive pole (BOARD_PROFILE 0) a konektory CykloPCB.
// Obrazek se kresli tady v SVG; najeti mysi na radek tabulky zvyrazni dratek.
import { $, $$ } from './util.js';

// ---------- data: jak je to zapojene (stejne jako ve firmwaru) ----------
const C = {
  scl: '#ffd23f', sda: '#3cd264', res: '#b07cff', dc: '#ff9f1c', cs: '#2ec4ff',
  tx: '#e9eef6', rx: '#ff6fb5', mode: '#f72585', start: '#4cc9f0', pause: '#9b5de5',
  v5: '#ff5a36', v33: '#ff4d4d', gnd: '#6b7a90', opt: '#a3b1c6',
};

export const BREADBOARD = [
  { part: 'Displej ST7789 2,0″', pin: 'GND', to: 'GND', net: 'gnd', note: 'lišta − (modrá)' },
  { part: '', pin: 'VCC', to: '3V3', net: 'v33', note: 'lišta + (červená), ne 5 V' },
  { part: '', pin: 'SCL', to: 'GP4', net: 'scl', note: 'SPI hodiny' },
  { part: '', pin: 'SDA', to: 'GP6', net: 'sda', note: 'SPI data (MOSI)' },
  { part: '', pin: 'RES', to: 'GP1', net: 'res', note: 'reset displeje' },
  { part: '', pin: 'DC', to: 'GP2', net: 'dc', note: 'data / příkaz' },
  { part: '', pin: 'CS', to: 'GP3', net: 'cs', note: 'výběr čipu' },
  { part: 'GPS ATGM336H / NEO-6M', pin: 'VCC', to: '3V3', net: 'v33', note: 'lišta +' },
  { part: '', pin: 'GND', to: 'GND', net: 'gnd', note: 'lišta −' },
  { part: '', pin: 'TX', to: 'GP20', net: 'tx', note: 'GPS posílá → ESP přijímá (RX)' },
  { part: '', pin: 'RX', to: 'GP21', net: 'rx', note: 'ESP posílá (TX) → GPS' },
  { part: 'Tlačítko MODE', pin: '1 / 2', to: 'GP8 / GND', net: 'mode', note: 'další obrazovka, dlouze = vypnout' },
  { part: 'Tlačítko START', pin: '1 / 2', to: 'GP9 / GND', net: 'start', note: 'GP9 = BOOT – nedrž při zapínání' },
  { part: 'Tlačítko PAUZA', pin: '1 / 2', to: 'GP10 / GND', net: 'pause', note: 'pauza / zpět, dlouze = téma' },
  { part: 'Nabíječka TP4056', pin: 'B+ / B−', to: 'baterie + / −', net: 'bat', note: 'Li-Po 103450 (s ochranou PCM)' },
  { part: '', pin: 'OUT+', to: '1N5819 → 5V', net: 'v5', note: 'anoda k OUT+, proužek (katoda) k 5V' },
  { part: '', pin: 'OUT−', to: 'GND', net: 'gnd', note: 'lišta −' },
  { part: 'ESP32-C3-Zero', pin: '3V3 / GND', to: 'lišta + / −', net: 'v33', note: 'napájí displej a GPS' },
  { part: 'Volitelně', pin: 'OUT+ → 100k → GP0 → 100k → GND', to: 'GP0', net: 'opt', note: 'měření baterie, ve firmwaru BAT_ADC_PIN 0' },
];

const PCB = [
  ['J2 – displej', '1 GND · 2 3V3 · 3 SCL · 4 SDA · 5 RES · 6 DC · 7 CS · 8 BLK', 'BLK = jas a vypínání podsvícení (GP7)'],
  ['J3 – GPS', '1 VCC (spínané GP10) · 2 GND · 3 TX → GP20 · 4 RX ← GP21', 'GPS se ve spánku úplně vypne'],
  ['J4 – baterie', '+ / − (JST PH 2,0 mm)', 'ruční varianta: + / B− do nabíjecího modulu'],
  ['J5 – externí tlačítka', 'M (MODE) · S (START) · P (PAUZA) · G (GND)', 'volitelně, pro vodotěsná tlačítka na řídítkách'],
  ['Tlačítka na desce', 'MODE = GP5 (budí ze spánku) · START = GP8 · PAUZA = GP9', ''],
  ['Měření baterie', 'dělič 100k/100k z napájecí větve → GP0', 'firmware pozná i nabíjení z USB'],
];

// ---------- kresleni ----------
function roundPath(pts, r = 9) {
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
    const l1 = Math.hypot(x1 - x0, y1 - y0), l2 = Math.hypot(x2 - x1, y2 - y1);
    const k = Math.min(r, l1 / 2, l2 / 2);
    const ax = x1 - ((x1 - x0) / l1) * k, ay = y1 - ((y1 - y0) / l1) * k;
    const bx = x1 + ((x2 - x1) / l2) * k, by = y1 + ((y2 - y1) / l2) * k;
    d += ` L${ax.toFixed(1)},${ay.toFixed(1)} Q${x1},${y1} ${bx.toFixed(1)},${by.toFixed(1)}`;
  }
  const [xe, ye] = pts[pts.length - 1];
  return `${d} L${xe},${ye}`;
}

const wire = (net, pts, dashed = false) => `<g class="wire" data-net="${net}">
  <path d="${roundPath(pts)}" class="w-out"/>
  <path d="${roundPath(pts)}" class="w-in" stroke="${C[net]}" ${dashed ? 'stroke-dasharray="7 6"' : ''}/></g>`;
const pad = (x, y) => `<circle cx="${x}" cy="${y}" r="6.5" class="pad"/><circle cx="${x}" cy="${y}" r="2.6" class="hole"/>`;
const pill = (x, y, txt, net, anchor = 'start') => {
  const w = txt.length * 6.6 + 16;
  const x0 = anchor === 'end' ? x - w : x;
  return `<g class="pill" data-net="${net}"><rect x="${x0}" y="${y - 10}" width="${w}" height="20" rx="10" fill="${C[net]}"/>
    <text x="${x0 + w / 2}" y="${y + 4}" text-anchor="middle">${txt}</text></g>`;
};
const lbl = (x, y, t, a = 'start', cls = 'pl') => `<text x="${x}" y="${y + 4}" text-anchor="${a}" class="${cls}">${t}</text>`;

function diagram() {
  const L = ['5V', 'GND', '3V3', 'GP0', 'GP1', 'GP2', 'GP3', 'GP4', 'GP5'];
  const R = ['GP21', 'GP20', 'GP19', 'GP18', 'GP10', 'GP9', 'GP8', 'GP7', 'GP6'];
  const ly = (i) => 215 + i * 26;
  const XL = 468, XR = 652;
  const e = (name) => (L.includes(name) ? [XL, ly(L.indexOf(name))] : [XR, ly(R.indexOf(name))]);
  const d = (i) => 250 + i * 26;   // piny displeje (GND, VCC, SCL, SDA, RES, DC, CS)
  const DX = 236;
  const g = (i) => 90 + i * 26;    // piny GPS (VCC, GND, TX, RX)
  const GX = 772;

  let s = '';
  // --- baterie + TP4056 + dioda (vlevo nahore) ---
  s += `<g class="part"><rect x="36" y="48" width="118" height="78" rx="12" class="batt"/>
    <rect x="154" y="74" width="8" height="26" rx="3" class="batt"/>
    ${lbl(95, 80, 'Li-Po 3,7 V', 'middle', 'pt')}${lbl(95, 100, '103450', 'middle', 'pm')}</g>`;
  s += `<g class="part"><rect x="196" y="36" width="160" height="120" rx="8" class="pcb blue"/>
    <rect x="186" y="66" width="22" height="30" rx="5" class="usbc"/>
    ${lbl(276, 56, 'TP4056 USB-C', 'middle', 'pt')}
    ${pad(228, 138)}${pad(256, 138)}${pad(340, 90)}${pad(340, 128)}
    ${lbl(228, 118, 'B+', 'middle', 'pm')}${lbl(256, 118, 'B−', 'middle', 'pm')}
    ${lbl(326, 90, 'OUT+', 'end', 'pm')}${lbl(326, 128, 'OUT−', 'end', 'pm')}</g>`;
  s += wire('v5', [[130, 126], [130, 170], [228, 170], [228, 138]]);
  s += wire('gnd', [[110, 126], [110, 180], [256, 180], [256, 138]]);
  s += wire('v5', [[340, 90], [372, 90]]);
  s += `<g class="diode"><polygon points="372,80 372,100 392,90" fill="#e9eef6"/><rect x="392" y="79" width="4" height="22" fill="#e9eef6"/>
    ${lbl(384, 66, '1N5819', 'middle', 'pm')}</g>`;
  s += wire('v5', [[396, 90], [440, 90], [440, ly(0)], e('5V')]);
  s += wire('gnd', [[340, 128], [372, 128]]) + pill(372, 128, 'GND −', 'gnd');

  // --- ESP32-C3-Zero ---
  s += `<g class="part"><rect x="452" y="178" width="216" height="270" rx="10" class="pcb esp"/>
    <rect x="532" y="164" width="56" height="26" rx="7" class="usbc"/>
    <rect x="522" y="286" width="76" height="76" rx="6" class="chip"/>
    ${lbl(560, 320, 'ESP32', 'middle', 'chipt')}${lbl(560, 338, 'C3', 'middle', 'chipt')}
    ${L.map((n, i) => pad(XL, ly(i)) + lbl(XL + 14, ly(i), n)).join('')}
    ${R.map((n, i) => pad(XR, ly(i)) + lbl(XR - 14, ly(i), n, 'end')).join('')}
    ${lbl(560, 468, 'ESP32-C3-Zero (USB-C nahoře)', 'middle', 'pt')}</g>`;
  s += wire('gnd', [e('GND'), [440, ly(1)]]) + pill(440, ly(1), 'GND −', 'gnd', 'end');
  s += wire('v33', [e('3V3'), [440, ly(2)]]) + pill(440, ly(2), '3V3 +', 'v33', 'end');

  // --- displej ---
  s += `<g class="part"><rect x="34" y="184" width="214" height="316" rx="10" class="pcb disp"/>
    <rect x="50" y="214" width="150" height="230" rx="4" class="screen"/>
    ${lbl(125, 316, 'ST7789', 'middle', 'scr')}${lbl(125, 336, '2,0″ 240×320', 'middle', 'scrm')}
    ${lbl(141, 476, 'displej (bez BLK)', 'middle', 'pt')}
    ${['GND', 'VCC', 'SCL', 'SDA', 'RES', 'DC', 'CS'].map((n, i) => pad(DX, d(i)) + lbl(DX - 14, d(i), n, 'end')).join('')}</g>`;
  s += wire('gnd', [[DX, d(0)], [262, d(0)]]) + pill(262, d(0), 'GND −', 'gnd');
  s += wire('v33', [[DX, d(1)], [262, d(1)]]) + pill(262, d(1), '3V3 +', 'v33');
  s += wire('sda', [[DX, d(3)], [330, d(3)], [330, 494], [680, 494], [680, ly(8)], e('GP6')]);
  s += wire('res', [[DX, d(4)], [380, d(4)], [380, ly(4)], e('GP1')]);
  s += wire('dc', [[DX, d(5)], [400, d(5)], [400, ly(5)], e('GP2')]);
  s += wire('cs', [[DX, d(6)], [420, d(6)], [420, ly(6)], e('GP3')]);
  s += wire('scl', [[DX, d(2)], [440, d(2)], [440, ly(7)], e('GP4')]);

  // --- GPS ---
  s += `<g class="part"><rect x="760" y="40" width="270" height="170" rx="10" class="pcb gps"/>
    <rect x="890" y="66" width="104" height="104" rx="8" class="patch"/><circle cx="942" cy="118" r="14" class="patchdot"/>
    ${lbl(942, 194, 'GPS ATGM336H / NEO-6M', 'middle', 'pt')}
    ${['VCC', 'GND', 'TX', 'RX'].map((n, i) => pad(GX, g(i)) + lbl(GX + 14, g(i), n)).join('')}</g>`;
  s += wire('v33', [[GX, g(0)], [748, g(0)]]) + pill(748, g(0), '3V3 +', 'v33', 'end');
  s += wire('gnd', [[GX, g(1)], [748, g(1)]]) + pill(748, g(1), 'GND −', 'gnd', 'end');
  s += wire('tx', [[GX, g(2)], [700, g(2)], [700, ly(1)], e('GP20')]);
  s += wire('rx', [[GX, g(3)], [680, g(3)], [680, ly(0)], e('GP21')]);

  // --- tlacitka ---
  const btn = (y, name, net, pin) => {
    const ch = { GP10: 740, GP9: 720, GP8: 700 }[pin];
    return wire(net, [e(pin), [ch, e(pin)[1]], [ch, y], [818, y]])
      + `<g class="part"><rect x="818" y="${y - 22}" width="44" height="44" rx="8" class="sw"/><circle cx="840" cy="${y}" r="12" class="swcap"/></g>`
      + wire('gnd', [[862, y], [890, y]]) + pill(890, y, 'GND −', 'gnd')
      + lbl(840, y + 36, name, 'middle', 'pt') + lbl(840, y - 30, pin, 'middle', 'pm');
  };
  s += btn(300, 'PAUZA', 'pause', 'GP10');
  s += btn(392, 'START', 'start', 'GP9');
  s += btn(484, 'MODE', 'mode', 'GP8');

  // --- napajeci listy ---
  s += `<g class="rails">
    <rect x="34" y="540" width="996" height="34" rx="10" class="railbg"/>
    <line x1="58" y1="551" x2="1006" y2="551" stroke="${C.v33}" stroke-width="3" stroke-linecap="round"/>
    <line x1="58" y1="563" x2="1006" y2="563" stroke="#3c8cff" stroke-width="3" stroke-linecap="round"/>
    ${lbl(64, 594, 'Napájecí lišty nepájivého pole: všechny „3V3 +“ spoj s červenou, všechny „GND −“ s modrou.', 'start', 'pm')}</g>`;
  return `<svg class="wiring-svg" viewBox="20 24 1024 584" role="img" aria-label="Schéma zapojení na nepájivém poli">${s}</svg>`;
}

// ---------- view ----------
let root;

export function initWiring(el) {
  root = el;
  root.innerHTML = `<div class="wrap wide wiring">
    <div class="seg-tabs" id="wTabs">
      <button class="on" data-w="bb">Nepájivé pole (breadboard)</button>
      <button data-w="pcb">CykloPCB</button>
    </div>
    <div id="wBB">
      <div class="panel wiring-panel">${diagram()}</div>
      <div class="wiring-grid">
        <div class="panel">
          <h3>Piny – co kam zapojit</h3>
          <table class="pins">
            <thead><tr><th>Součástka</th><th>Pin</th><th></th><th>ESP32-C3-Zero</th><th>Poznámka</th></tr></thead>
            <tbody>${BREADBOARD.map((r) => `<tr data-net="${r.net}"><td>${r.part}</td><td><b>${r.pin}</b></td>
              <td><span class="sw-dot" style="background:${C[r.net] || C.gnd}"></span></td><td><b>${r.to}</b></td><td class="muted">${r.note}</td></tr>`).join('')}</tbody>
          </table>
        </div>
        <div class="panel tips">
          <h3>Pozor na</h3>
          <ul>
            <li><b>Dioda 1N5819</b> mezi OUT+ a pin 5V je nutná: když pak zapojíš USB do ESP, nepustí 5 V do baterie.</li>
            <li><b>START = GP9 = tlačítko BOOT.</b> Když ho držíš při zapnutí, ESP čeká na nahrání programu.</li>
            <li><b>PAUZA = GP10</b> sdílí datový pin barevné LED na modulu – při stisku LED blikne, to je v pořádku.</li>
            <li>Displej a GPS napájej z <b>3V3</b>, ne z 5V. Všechny <b>GND</b> musí být spojené.</li>
            <li>Displej bez pinu BLK svítí pořád (jas se ovládá jen na CykloPCB).</li>
            <li>Ve firmwaru nech <code>BOARD_PROFILE BOARD_BREADBOARD</code>. Měření baterie: dělič 2× 100k na GP0 a <code>BAT_ADC_PIN 0</code>.</li>
            <li>Tlačítka nepotřebují rezistory – ESP má vnitřní pull-upy.</li>
          </ul>
        </div>
      </div>
    </div>
    <div id="wPCB" class="hidden">
      <div class="panel">
        <h3>Konektory CykloPCB v1 / v1 R</h3>
        <table class="pins pcb">
          <tbody>${PCB.map(([a, b, c]) => `<tr><td><b>${a}</b></td><td>${b}</td><td class="muted">${c}</td></tr>`).join('')}</tbody>
        </table>
        <p class="hint" style="text-align:left">Na desce je potisk u každého pinu. Ve firmwaru nastav <code>BOARD_PROFILE BOARD_CYKLOPCB_V1</code>.
          Podrobnosti a fotky postupu: <code>hardware/pcb/README.md</code>.</p>
      </div>
    </div>
  </div>`;

  $$('[data-w]', root).forEach((b) => {
    b.onclick = () => {
      $$('[data-w]', root).forEach((x) => x.classList.toggle('on', x === b));
      $('#wBB', root).classList.toggle('hidden', b.dataset.w !== 'bb');
      $('#wPCB', root).classList.toggle('hidden', b.dataset.w !== 'pcb');
    };
  });
  const svg = $('.wiring-svg', root);
  const hl = (net) => {
    svg.classList.toggle('dim', !!net);
    $$('[data-net]', svg).forEach((w) => w.classList.toggle('hl', w.dataset.net === net));
  };
  $$('tr[data-net]', root).forEach((tr) => {
    tr.onmouseenter = () => hl(tr.dataset.net);
    tr.onmouseleave = () => hl(null);
  });
  $$('.wire, .pill', svg).forEach((w) => {
    w.onmouseenter = () => hl(w.dataset.net);
    w.onmouseleave = () => hl(null);
  });
}

