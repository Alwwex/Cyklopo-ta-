// USB kabel (Web Serial): CykloComp zapojeny do pocitace / Macu.
// Firmware posila po USB presne to same co po Bluetooth - telemetrii (JSON 1x/s),
// "STATUS:{...}" a odpovedi "BULK:{...}" - a prijima stejne textove prikazy.
// Funguje v Chrome / Edge na Macu, Windows a Linuxu a v Mac aplikaci CykloComp.
import { bus, sleep, withTimeout, toast } from './util.js';
import { sendPoints, sendPacked, syncTag, parseJson, fwAtLeast, abortError } from './protocol.js';

export const ESPRESSIF_VID = 0x303a;   // nativni USB ESP32-C3 (USB Serial/JTAG)
const BAUD = 115200;                   // pro nativni USB je rychlost jen formalita
const PACE_MS = 20;                    // mezera mezi prikazy - firmware cte USB ve smycce s kreslenim

const enc = new TextEncoder();
export const isEspPort = (p) => p?.getInfo?.().usbVendorId === ESPRESSIF_VID;

export class SerialDevice {
  constructor() {
    this.kind = 'usb';
    this.port = null;
    this.reader = null;
    this.writer = null;
    this.readDone = null;
    this.connected = false;
    this.wantConnected = false;
    this.reconnecting = false;
    this.fw = null;                 // verze firmwaru ze STATUS
    this.waiters = new Map();       // req -> { resolve, reject } (odpovedi BULK:)
    this.chain = Promise.resolve(); // zapisy po jednom, s rozestupem
    this._onUnplug = (e) => { if (e.target === this.port) this._lost(); };
  }

  static supported() {
    return typeof navigator !== 'undefined' && !!navigator.serial;
  }

  get name() { return 'CykloComp · USB'; }

  // stav spojeni hlasime spravci (device.js) - ten ho preda appce, jen pokud jsme aktualni zarizeni
  _emitConn(status) { bus.emit('dev-connection', { status, dev: this }); }

  // systemovy vyber portu (musi byt vyvolan kliknutim); any = i jine nez ESP32 porty.
  // Mac aplikace misto dialogu ceka az 8 s na zapojeni kabelu - mezitim jde Zrusit.
  async pick({ any = false } = {}) {
    this.wantConnected = true;
    this._emitConn('connecting');
    let port;
    this.picking = true;
    try {
      port = await navigator.serial.requestPort(any ? {} : { filters: [{ usbVendorId: ESPRESSIF_VID }] });
    } finally {
      this.picking = false;
    }
    if (!this.wantConnected) throw abortError();
    this.port = port;
    await this.connect();
  }

  // uz jednou povoleny port (Mac aplikace / Chrome si ho pamatuje) - bez dialogu.
  // Jen ESP32 (0x303A): Mac aplikace vidi vsechny porty (i cu.Bluetooth-Incoming-Port).
  async tryRemembered(port = null) {
    const ports = port ? [port] : await navigator.serial.getPorts();
    const p = ports.find(isEspPort);
    if (!p) return false;
    this.port = p;
    try { await this.connect(); return true; } catch { return false; }
  }

  async connect() {
    this.wantConnected = true;
    this._emitConn('connecting');
    const port = this.port;
    try {
      if (port.readable?.locked || port.writable?.locked) {
        throw new Error('Tenhle USB port už v aplikaci používá jiné spojení – dej Odpojit a připoj znovu');
      }
      if (!port.readable) {
        try {
          await port.open({ baudRate: BAUD, bufferSize: 16384 });
        } catch (e) {
          if (e.name === 'NetworkError' || e.name === 'InvalidStateError') {
            throw new Error('Port je obsazený – zavři Arduino IDE (Serial Monitor) nebo jiný program, který ho používá');
          }
          throw e;
        }
      }
      if (!this.wantConnected || this.port !== port) {   // mezitim Zrusit / Odpojit
        try { await port.close(); } catch { /* nic */ }
        throw abortError();
      }
      this.writer = port.writable.getWriter();
    } catch (e) {
      this._emitConn(this.wantConnected && this.reconnecting ? 'connecting' : 'disconnected');
      throw e;
    }
    this.connected = true;
    this.gotData = false;
    navigator.serial.addEventListener('disconnect', this._onUnplug);
    this.readDone = this._readLoop(port);
    this._emitConn('connected');
    clearTimeout(this.dataTimer);
    this.dataTimer = setTimeout(() => {
      if (this.connected && !this.gotData) {
        toast('Z USB nic nechodí – je v CykloCompu firmware v2 s „USB CDC On Boot: Enabled“?', 6000);
      }
    }, 5000);
  }

  async _readLoop(port) {
    const dec = new TextDecoder();
    let buf = '';
    while (port.readable && this.connected && this.port === port) {
      this.reader = port.readable.getReader();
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
    if (this.wantConnected && this.connected && this.port === port) this._lost();
  }

  _line(line) {
    let kind = 'log';
    if (line.startsWith('STATUS:')) {
      const j = parseJson(line.slice(7));
      if (j) { this.fw = j.fw || this.fw; bus.emit('status', j); kind = 'status'; }
    } else if (line.startsWith('BULK:')) {
      const j = parseJson(line.slice(5));
      if (j) {
        kind = 'bulk';
        if (j.req === 'ERR') {                       // napr. firmware bez uloziste
          this.waiters.forEach((w) => w.resolve(j));
          this.waiters.clear();
        } else {
          const w = this.waiters.get(j.req);
          if (w) { this.waiters.delete(j.req); w.resolve(j); }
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
      if (!this.connected || !this.writer) throw new Error('CykloComp se odpojil');
      await this.writer.write(enc.encode(`${cmd}\n`));
      bus.emit('devlog', { dir: 'out', kind: 'cmd', text: cmd });
      await sleep(PACE_MS);
    });
    this.chain = p.catch(() => {});
    return p;
  }

  // ceka na radek BULK:{"req":<tag>,...}; wait() vrati null po vyprseni casu
  _expect(tag) {
    let entry;
    const got = new Promise((resolve, reject) => { entry = { resolve, reject }; });
    got.catch(() => {});                     // odpojeni behem cekani neni "unhandled"
    this.waiters.set(tag, entry);
    const drop = () => { if (this.waiters.get(tag) === entry) this.waiters.delete(tag); };
    return {
      cancel: drop,
      wait: async (ms) => {
        try { return await withTimeout(got, ms, 'timeout'); }
        catch (e) { if (e.message === 'timeout') return null; throw e; }
        finally { drop(); }
      },
    };
  }

  // SYNC dotaz: odpoved prijde jako radek "BULK:{"req":"<dotaz>",...}"
  async bulk(arg) {
    const tag = syncTag(arg);
    for (let attempt = 0; attempt < 3; attempt++) {
      const reply = this._expect(tag);
      try { await this.send(`SYNC:${arg}`); } catch (e) { reply.cancel(); throw e; }
      const j = await reply.wait(2500);
      if (!j) continue;
      if (j.req === 'ERR') throw new Error(j.err === 'nofs' ? 'CykloComp nemá úložiště (Partition Scheme!)' : 'Chyba úložiště');
      return j;
    }
    throw new Error(`Bez odpovědi na SYNC:${arg}`);
  }

  // Trasa / ulice po davkach. Firmware 2.0.1+ po END potvrdi, kolik bodu prijal
  // (BULK:{"req":"RT:END","n":...}) - kdyz se neco po ceste ztratilo, posleme to znovu.
  sendPoints(points, prefix, beginCmd, endCmd, onProgress) {
    return this._verified(endCmd, points.length, () => sendPoints(this, points, prefix, beginCmd, endCmd, onProgress));
  }

  sendStreets(packed, onProgress) {
    return this._verified('MP:END', packed.count, () => sendPacked(this, packed, onProgress));
  }

  async _verified(endCmd, count, transfer) {
    const acks = !this.fw || fwAtLeast(this.fw, '2.0.1');
    for (let attempt = 1; ; attempt++) {
      let reply = acks ? this._expect(endCmd) : null;
      try {
        await transfer();
      } catch (e) { reply?.cancel(); throw e; }
      if (!reply) return;
      let j = await reply.wait(1500);
      if (!j) {                                   // ztratil se END nebo jeho potvrzeni -> jeste jednou
        reply = this._expect(endCmd);
        try { await this.send(endCmd); } catch (e) { reply.cancel(); throw e; }
        j = await reply.wait(1500);
      }
      if (!j || j.req === 'ERR') return;          // firmware bez potvrzeni (starsi nez 2.0.1)
      if (j.n === count) return;
      console.warn(`USB: ${endCmd} – CykloComp přijal ${j.n} z ${count} bodů`);
      if (attempt >= 2) throw new Error('Část trasy se po USB ztratila – zkus to znovu');
    }
  }

  async _release() {
    this.connected = false;
    clearTimeout(this.dataTimer);
    navigator.serial.removeEventListener('disconnect', this._onUnplug);
    const gone = new Error('CykloComp se odpojil');
    this.waiters.forEach((w) => w.reject(gone));
    this.waiters.clear();
    try { await this.reader?.cancel(); } catch { /* odpojeno */ }
    try { await this.readDone; } catch { /* nic */ }
    try { this.writer?.releaseLock(); } catch { /* nic */ }
    this.writer = null;
    try { await this.port?.close(); } catch { /* uz zavreny / odpojeny / prave se otevira */ }
  }

  async disconnect() {
    this.wantConnected = false;
    if (this.picking) globalThis.cyklo?.deviceCancel?.('usb');   // Mac aplikace: prestat cekat na kabel
    await this._release();
    this._emitConn('disconnected');
  }

  // kabel vytazeny / CykloComp se restartoval nebo usnul -> cekame, az se vrati
  async _lost() {
    if (this.reconnecting) return;
    this.reconnecting = true;
    try {
      await this._release();
      this._emitConn(this.wantConnected ? 'connecting' : 'disconnected');
      while (this.wantConnected && !this.connected) {
        await sleep(1500);
        if (!this.wantConnected) break;
        const ports = await navigator.serial.getPorts().catch(() => []);
        const p = ports.find(isEspPort);
        if (!p) continue;
        this.port = p;
        try { await this.connect(); } catch { /* zkusime znovu */ }
      }
    } finally {
      this.reconnecting = false;
    }
  }
}
