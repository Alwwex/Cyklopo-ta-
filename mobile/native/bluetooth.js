// Web Bluetooth (navigator.bluetooth) pro aplikaci na telefonu.
// WebView na Androidu ani na iPhonu Web Bluetooth nema, takze ho tu postavime
// nad nativnim pluginem @capacitor-community/bluetooth-le. Webova appka
// (webapp/js/ble.js) pak funguje na telefonu uplne stejne jako v Chrome.
//
// Implementovano jen to, co appka pouziva: requestDevice, getDevices,
// device.gatt.connect/disconnect, gattserverdisconnected, getPrimaryService,
// getCharacteristic, startNotifications + characteristicvaluechanged,
// readValue, writeValueWithResponse / writeValue.

const LAST_ID = 'cc.lastDeviceId';
const LAST_NAME = 'cc.lastDeviceName';

const norm = (uuid) => String(uuid).toLowerCase();
const toDataView = (data) => {
  if (data instanceof DataView) return data;
  if (ArrayBuffer.isView(data)) return new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (data instanceof ArrayBuffer) return new DataView(data);
  throw new TypeError('Neplatná data pro zápis');
};
const domError = (name, message) => new DOMException(message, name);

export function createBluetooth(BleClient) {
  let ready = null;
  const init = () => {
    // androidNeverForLocation: na Androidu 12+ se neptame na polohu (jen na "zarizeni v okoli")
    ready ||= BleClient.initialize({ androidNeverForLocation: true }).catch((e) => { ready = null; throw e; });
    return ready;
  };
  const devices = new Map();   // deviceId -> NativeDevice

  class NativeCharacteristic extends EventTarget {
    constructor(device, service, uuid) {
      super();
      this.service = { uuid: service, device };
      this.uuid = uuid;
      this.value = null;
      this._device = device;
    }
    async readValue() {
      const v = await BleClient.read(this._device.id, this.service.uuid, this.uuid);
      this.value = v;
      return v;
    }
    async writeValueWithResponse(data) {
      await BleClient.write(this._device.id, this.service.uuid, this.uuid, toDataView(data));
    }
    async writeValueWithoutResponse(data) {
      await BleClient.writeWithoutResponse(this._device.id, this.service.uuid, this.uuid, toDataView(data));
    }
    writeValue(data) { return this.writeValueWithResponse(data); }
    async startNotifications() {
      await BleClient.startNotifications(this._device.id, this.service.uuid, this.uuid, (value) => {
        this.value = value;
        this.dispatchEvent(new Event('characteristicvaluechanged'));
      });
      return this;
    }
    async stopNotifications() {
      await BleClient.stopNotifications(this._device.id, this.service.uuid, this.uuid).catch(() => {});
      return this;
    }
  }

  class NativeService {
    constructor(device, uuid, chars) {
      this.device = device;
      this.uuid = uuid;
      this.isPrimary = true;
      this._chars = chars;          // uuid -> NativeCharacteristic
    }
    async getCharacteristic(uuid) {
      const c = this._chars.get(norm(uuid));
      if (!c) throw domError('NotFoundError', `Charakteristika ${uuid} nenalezena`);
      return c;
    }
  }

  class NativeServer {
    constructor(device) {
      this.device = device;
      this.connected = false;
      this._services = new Map();   // uuid -> NativeService
    }
    async connect() {
      const dev = this.device;
      await init();
      await BleClient.connect(dev.id, () => dev._lost(), { timeout: 15000 });
      if (dev._cancelled) {           // mezitim disconnect()
        await BleClient.disconnect(dev.id).catch(() => {});
        throw domError('AbortError', 'Připojování zrušeno');
      }
      const list = await BleClient.getServices(dev.id);
      this._services.clear();
      for (const s of list || []) {
        const chars = new Map();
        const svc = new NativeService(dev, norm(s.uuid), chars);
        for (const c of s.characteristics || []) chars.set(norm(c.uuid), new NativeCharacteristic(dev, norm(s.uuid), norm(c.uuid)));
        this._services.set(norm(s.uuid), svc);
      }
      this.connected = true;
      return this;
    }
    disconnect() {
      const dev = this.device;
      dev._cancelled = true;
      const was = this.connected;
      this.connected = false;
      BleClient.disconnect(dev.id).catch(() => {});
      if (was) dev._fireDisconnected();
    }
    async getPrimaryService(uuid) {
      if (!this.connected) throw domError('NetworkError', 'CykloComp není připojen');
      const s = this._services.get(norm(uuid));
      if (!s) throw domError('NotFoundError', `Služba ${uuid} nenalezena`);
      return s;
    }
  }

  class NativeDevice extends EventTarget {
    constructor(id, name) {
      super();
      this.id = id;
      this.name = name || null;
      this._cancelled = false;
      const gatt = new NativeServer(this);
      // connect() znovu povoli spojeni po predchozim disconnect()
      const origConnect = gatt.connect.bind(gatt);
      gatt.connect = () => { this._cancelled = false; return origConnect(); };
      this.gatt = gatt;
    }
    _lost() {                         // spojeni spadlo (CykloComp vypnuty, mimo dosah...)
      if (!this.gatt.connected) return;
      this.gatt.connected = false;
      this._fireDisconnected();
    }
    _fireDisconnected() { this.dispatchEvent(new Event('gattserverdisconnected')); }
  }

  const deviceFor = (id, name) => {
    let d = devices.get(id);
    if (!d) { d = new NativeDevice(id, name); devices.set(id, d); }
    if (name) d.name = name;
    return d;
  };

  return {
    async getAvailability() {
      try { await init(); return await BleClient.isEnabled(); } catch { return false; }
    },

    // systemovy dialog s nalezenymi zarizenimi (plugin ho ukaze sam)
    async requestDevice(options = {}) {
      await init();
      if (!(await BleClient.isEnabled().catch(() => true))) {
        // Android: nabidne zapnuti Bluetooth; iPhone: uzivatel ho musi zapnout sam
        await BleClient.requestEnable().catch(() => {});
        if (!(await BleClient.isEnabled().catch(() => true))) {
          throw domError('NotFoundError', 'Bluetooth je vypnutý – zapni ho v telefonu');
        }
      }
      const services = [];
      let namePrefix;
      for (const f of options.filters || []) {
        for (const s of f.services || []) services.push(norm(s));
        if (f.name && !namePrefix) namePrefix = f.name;
      }
      const req = services.length ? { services } : { namePrefix };
      if (options.optionalServices?.length) req.optionalServices = options.optionalServices.map(norm);
      let dev;
      try {
        dev = await BleClient.requestDevice(req);
      } catch (e) {
        throw domError('NotFoundError', e?.message || 'CykloComp nenalezen');
      }
      try {
        localStorage.setItem(LAST_ID, dev.deviceId);
        if (dev.name) localStorage.setItem(LAST_NAME, dev.name);
      } catch { /* nic */ }
      return deviceFor(dev.deviceId, dev.name);
    },

    // naposledy pouzity CykloComp (pripojeni bez dialogu)
    async getDevices() {
      let id = null;
      let name = null;
      try { id = localStorage.getItem(LAST_ID); name = localStorage.getItem(LAST_NAME); } catch { /* nic */ }
      if (!id) return [];
      try {
        await init();
        const found = await BleClient.getDevices([id]);   // iPhone: najde znamy periferal podle id
        if (found?.length) return found.map((d) => deviceFor(d.deviceId, d.name || name));
      } catch { /* zkusime aspon podle ulozeneho id */ }
      return [deviceFor(id, name || 'CykloComp')];
    },
  };
}

export function installBluetooth(BleClient) {
  const bluetooth = createBluetooth(BleClient);
  Object.defineProperty(navigator, 'bluetooth', { value: bluetooth, configurable: true });
  return bluetooth;
}
