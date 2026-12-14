// Volba pripojeni: USB kabel / Bluetooth / demo (karta v dialogu i na uvodni obrazovce).
import { $$, openModal } from './util.js';
import { connect } from './device.js';
import { SerialDevice } from './serial.js';
import { BleDevice } from './ble.js';
import { icon } from './icons.js';

const isMobile = () => /Android|iPhone|iPad/i.test(navigator.userAgent);
const phoneApp = () => !!window.cykloNative;   // aplikace pro telefon: jen Bluetooth (USB umi pocitac)

export function connectOptions() {
  const usb = SerialDevice.supported();
  const ble = BleDevice.supported();
  const usbFirst = usb && !isMobile();
  const usbCard = `<button class="conn-opt ${usb ? '' : 'na'}" data-conn="usb" ${usb ? '' : 'disabled'}>
      <span class="conn-ic">${icon('usb')}</span>
      <span class="conn-txt"><b>USB kabel</b>
      <span>${usb ? 'CykloComp zapojený do počítače. Příště se připojí sám, jakmile ho zapojíš.'
        : 'Tento prohlížeč USB neumí – použij Chrome nebo Edge (nebo Mac aplikaci CykloComp).'}</span></span></button>`;
  const bleCard = `<button class="conn-opt ${ble ? '' : 'na'}" data-conn="ble" ${ble ? '' : 'disabled'}>
      <span class="conn-ic ble">${icon('bluetooth')}</span>
      <span class="conn-txt"><b>Bluetooth</b>
      <span>${ble ? 'Bez kabelu – CykloComp na kole, telefon nebo počítač vedle.'
        : 'Tento prohlížeč Bluetooth neumí – Android: Chrome, iPhone: Bluefy, Mac/PC: Chrome nebo Edge.'}</span></span></button>`;
  const demoCard = `<button class="conn-opt" data-conn="demo">
      <span class="conn-ic demo">${icon('demo')}</span>
      <span class="conn-txt"><b>Demo</b><span>Vyzkoušej aplikaci bez hardwaru – simulovaná jízda po Praze.</span></span></button>`;
  if (phoneApp()) return `<div class="conn-opts">${bleCard}${demoCard}</div>`;
  return `<div class="conn-opts">${usbFirst ? usbCard + bleCard : bleCard + usbCard}${demoCard}</div>`;
}

export function bindConnectOptions(root, after) {
  $$('[data-conn]', root).forEach((b) => {
    b.onclick = (e) => { after && after(); connect(b.dataset.conn, { any: e.altKey }); };
  });
}

export function openConnectModal() {
  const m = openModal(`<h2>Připojit CykloComp</h2>
    <p class="muted">Vyber, jak je CykloComp spojený s tímto zařízením.</p>
    ${connectOptions()}
    ${phoneApp() ? '<p class="hint">Zapni CykloComp a měj ho poblíž – telefon ho najde přes Bluetooth.</p>'
    : `<p class="hint">USB: zapoj kabel do konektoru na <b>ESP32-C3-Zero</b> (ne do nabíjecího modulu).
    Kabel musí umět data – čistě nabíjecí kabely nefungují.</p>`}`);
  bindConnectOptions(m.root, m.close);
}
