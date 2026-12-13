// USB kabel (Web Serial): CykloComp zapojeny do pocitace / Macu.
// Firmware posila po USB presne to same co po Bluetooth - telemetrii (JSON 1x/s),
// "STATUS:{...}" a odpovedi "BULK:{...}" - a prijima stejne textove prikazy.
// Funguje v Chrome / Edge na Macu, Windows a Linuxu a v Mac aplikaci CykloComp.
import { bus, sleep, withTimeout, toast } from './util.js';
import { sendPoints, syncTag, parseJson } from './protocol.js';

export const ESPRESSIF_VID = 0x303a;   // nativni USB ESP32-C3 (USB Serial/JTAG)
const BAUD = 115200;                   // pro nativni USB je rychlost jen formalita
const PACE_MS = 12;                    // mezera mezi prikazy - firmware cte USB ve smycce

const enc = new TextEncoder();
const isEsp = (p) => p.getInfo().usbVendorId === ESPRESSIF_VID;

export class SerialDevice {
  constructor() {
    this.kind = 'usb';
    this.port = null;
    this.reader = null;
    this.writer = null;
    this.readDone = null;
    this.connected = false;
    this.wantConnected = false;
    this.waiters = new Map();       // SYNC: req -> resolve
    this.chain = Promise.resolve(); // zapisy po jednom, s rozestupem
    this._onUnplug = (e) => { if (e.target === this.port) this._lost(); };
  }

  static supported() {
    return typeof navigator !== 'undefined' && 'serial' in navigator;
  }

  get name() { return 'CykloComp · USB'; }

  // systemovy vyber portu (musi byt vyvolan kliknutim); any = i jine nez ESP32 porty
  async pick({ any = false } = {}) {
    this.port = await navigator.serial.requestPort(any ? {} : { filters: [{ usbVendorId: ESPRESSIF_VID }] });
    await this.connect();
  }

  // uz jednou povoleny port (Mac aplikace / Chrome si ho pamatuje) - bez dialogu.
  // Jen ESP32 (0x303A): Mac aplikace vidi vsechny porty (i cu.Bluetooth-Incoming-Port).
  async tryRemembered(port = null) {
    const ports = port ? [port] : await navigator.serial.getPorts();
    const p = ports.find(isEsp);
    if (!p) return false;
    this.port = p;
    try { await this.connect(); return true; } catch { return false; }
  }

  async connect() {
    this.wantConnected = true;
    bus.emit('connection', 'connecting');
    try {
      if (!this.port.readable) await this.port.open({ baudRate: BAUD, bufferSize: 16384 });
    } catch (e) {
      bus.emit('connection', this.wantConnected && this.reconnecting ? 'connecting' : 'disconnected');
      if (e.name === 'NetworkError' || e.name === 'InvalidStateError') {
        throw new Error('Port je obsazený – zavři Arduino Serial Monitor nebo jiný program, který ho používá');
      }
      throw e;
    }
    this.writer = this.port.writable.getWriter();
    this.connected = true;
    this.gotData = false;
    navigator.serial.addEventListener('disconnect', this._onUnplug);
    this.readDone = this._readLoop();
    bus.emit('connection', 'connected');
    clearTimeout(this.dataTimer);
    this.dataTimer = setTimeout(() => {
      if (this.connected && !this.gotData) {
        toast('Z USB nic nechodí – je v CykloCompu firmware v2 s „USB CDC On Boot: Enabled“?', 6000);
      }
    }, 5000);
  }

  async _readLoop() {
    const dec = new TextDecoder();
    let buf = '';
    while (this.port?.readable && this.connected) {
      this.reader = this.port.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await this.reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, i).replace(/\r$/, '');
            buf = buf.slice(i + 1);
            if (line) this._line(line);
          }
          if (buf.length > 8192) buf = '';   // smeti bez konce radku (napr. boot log)
        }
      } catch (e) {
        console.warn('USB čtení', e);       // chyba ramce apod. - zkusime cist dal
      } finally {
        try { this.reader.releaseLock(); } catch { /* uz uvolnen */ }
        this.reader = null;
      }
      if (!this.wantConnected) break;
    }
    if (this.wantConnected && this.connected) this._lost();
  }

  _line(line) {
    let kind = 'log';
    if (line.startsWith('STATUS:')) {
      const j = parseJson(line.slice(7));
      if (j) { bus.emit('status', j); kind = 'status'; }
    } else if (line.startsWith('BULK:')) {
      const j = parseJson(line.slice(5));
      if (j) {
        kind = 'bulk';
        if (j.req === 'ERR') {                       // napr. firmware bez uloziste
          this.waiters.forEach((resolve) => resolve(j));
          this.waiters.clear();
        } else {
          const w = this.waiters.get(j.req);
          if (w) { this.waiters.delete(j.req); w(j); }
        }
      }
    } else if (line[0] === '{') {
      const j = parseJson(line);
      if (j && 'spd' in j) { bus.emit('telemetry', j); kind = 'tel'; }
    }
    if (kind !== 'log') this.gotData = true;
    bus.emit('devlog', { dir: 'in', kind, text: line });
  }

  send(cmd) {
    if (!this.connected || !this.writer) return Promise.reject(new Error('CykloComp není připojen'));
    const p = this.chain.then(async () => {
      await this.writer.write(enc.encode(`${cmd}\n`));
      bus.emit('devlog', { dir: 'out', kind: 'cmd', text: cmd });
      await sleep(PACE_MS);
    });
    this.chain = p.catch(() => {});
    return p;
  }

  // SYNC dotaz: odpoved prijde jako radek "BULK:{"req":"<dotaz>",...}"
  async bulk(arg) {
    const tag = syncTag(arg);
    for (let attempt = 0; attempt < 3; attempt++) {
      const got = new Promise((resolve) => this.waiters.set(tag, resolve));
      await this.send(`SYNC:${arg}`);
      try {
        const j = await withTimeout(got, 2500, 'timeout');
        if (j.req === 'ERR') throw new Error(j.err === 'nofs' ? 'CykloComp nemá úložiště (Partition Scheme!)' : 'Chyba úložiště');
        return j;
      } catch (e) {
        this.waiters.delete(tag);
        if (e.message !== 'timeout') throw e;
      }
    }
    throw new Error(`Bez odpovědi na SYNC:${arg}`);
  }

  sendPoints(points, prefix, beginCmd, endCmd, onProgress) {
    return sendPoints(this, points, prefix, beginCmd, endCmd, onProgress);
  }

  async _release() {
    this.connected = false;
    clearTimeout(this.dataTimer);
    navigator.serial.removeEventListener('disconnect', this._onUnplug);
    try { await this.reader?.cancel(); } catch { /* odpojeno */ }
    try { await this.readDone; } catch { /* nic */ }
    try { this.writer?.releaseLock(); } catch { /* nic */ }
    this.writer = null;
    try { await this.port?.close(); } catch { /* uz zavreny / odpojeny */ }
  }

  async disconnect() {
    this.wantConnected = false;
    await this._release();
    bus.emit('connection', 'disconnected');
  }

  // kabel vytazeny / CykloComp se restartoval nebo usnul -> cekame, az se vrati
  async _lost() {
    if (this.reconnecting) return;
    this.reconnecting = true;
    await this._release();
    bus.emit('connection', this.wantConnected ? 'connecting' : 'disconnected');
    while (this.wantConnected && !this.connected) {
      await sleep(1500);
      if (!this.wantConnected) break;
      const ports = await navigator.serial.getPorts().catch(() => []);
      const p = ports.find(isEsp);
      if (!p) continue;
      this.port = p;
      try { await this.connect(); } catch { /* zkusime znovu */ }
    }
    this.reconnecting = false;
  }
}
