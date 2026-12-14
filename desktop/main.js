// CykloComp pro Mac (a Windows / Linux) - okno s aplikaci CykloComp.
// Je to ten samy kod jako webova appka (slozka webapp/), jen v samostatne
// aplikaci: pripojeni k CykloCompu pres USB kabel (Web Serial) i Bluetooth.
const { app, BrowserWindow, Menu, dialog, ipcMain, net, protocol, session, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const WEB = app.isPackaged ? path.join(process.resourcesPath, 'web') : path.join(__dirname, '..', 'webapp');
const HOST = 'cyklocomp';
const ORIGIN = `app://${HOST}`;
const ESPRESSIF_VID = 0x303a;                 // nativni USB ESP32-C3
const REFERER = 'https://github.com/alwwex/cyklopo-ta-';
const SMOKE = process.env.CC_SMOKE_SHOT;     // test: vyfotit okno do souboru a skoncit

app.setName('CykloComp');
protocol.registerSchemesAsPrivileged([{
  scheme: 'app',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
}]);

if (!app.requestSingleInstanceLock()) app.quit();

let win = null;

// je adresa / origin z nasi aplikace (app://cyklocomp)?
function isOurs(u) {
  try { const x = new URL(u); return x.protocol === 'app:' && x.host === HOST; } catch { return false; }
}

// ---------- vyber USB portu (Web Serial) ----------
const isEsp = (p) => {
  const v = String(p.vendorId || '').toLowerCase();
  return Number.parseInt(v, 10) === ESPRESSIF_VID || v === '303a' || v === '0x303a';
};
const portLabel = (p) => p.displayName || p.portName || p.portId;

async function choosePort(list, callback) {
  const esp = list.filter(isEsp);
  const pick = esp.length ? esp : list;
  if (pick.length === 1) { callback(pick[0].portId); return; }
  const { response } = await dialog.showMessageBox(win, {
    type: 'question',
    message: 'Který port je CykloComp?',
    detail: 'Je zapojeno víc zařízení. CykloComp (ESP32-C3) bývá „USB JTAG/serial debug unit“ nebo „cu.usbmodem…“.',
    buttons: [...pick.map(portLabel), 'Zrušit'],
    cancelId: pick.length,
  });
  callback(response < pick.length ? pick[response].portId : '');
}

// nic zapojeno -> chvili cekame, jestli se CykloComp neobjevi (zapojeni kabelu). Vzdy jen jeden pozadavek.
let serialWait = null;
function endSerialWait(portId = '') {
  const w = serialWait;
  if (!w) return;
  serialWait = null;
  clearTimeout(w.timer);
  w.ses.removeListener('serial-port-added', w.added);
  w.callback(portId);
}

function setupDevices(ses) {
  ses.on('select-serial-port', (event, portList, _webContents, callback) => {
    event.preventDefault();
    endSerialWait('');                      // predchozi pozadavek (napr. dvojklik) uz neplati
    if (portList.length) { choosePort(portList, callback); return; }
    const w = { ses, callback };
    w.added = (_e, port) => { if (serialWait === w) endSerialWait(port.portId); };
    w.timer = setTimeout(() => { if (serialWait === w) endSerialWait(''); }, 8000);
    ses.on('serial-port-added', w.added);
    serialWait = w;
  });

  // screen-wake-lock = volba „Nezhasínat“ (displej nezhasne behem jizdy)
  const allowed = new Set(['serial', 'bluetooth', 'clipboard-sanitized-write', 'clipboard-read', 'screen-wake-lock', 'fullscreen']);
  ses.setPermissionCheckHandler((_wc, permission, origin) => isOurs(origin) && allowed.has(permission));
  ses.setPermissionRequestHandler((wc, permission, cb, details) => cb(isOurs(details?.requestingUrl || wc.getURL()) && allowed.has(permission)));
  ses.setDevicePermissionHandler((d) => isOurs(d.origin) && (d.deviceType === 'serial' || d.deviceType === 'bluetooth'));

  // mapove dlazdice a hledani (OpenStreetMap) chteji poznat, kdo se pta
  ses.webRequest.onBeforeSendHeaders(
    { urls: ['https://*.openstreetmap.org/*', 'https://*.openstreetmap.fr/*', 'https://*.opentopomap.org/*'] },
    (details, cb) => {
      details.requestHeaders.Referer = REFERER;
      cb({ requestHeaders: details.requestHeaders });
    },
  );
}

// ---------- Bluetooth (Web Bluetooth) ----------
// Electron posila 'select-bluetooth-device' opakovane, jak hledani nachazi zarizeni;
// plati vzdy posledni callback. Stav drzime pro jedno hledani (bleReq).
let bleReq = null;
function endBleSearch(deviceId = '') {
  const r = bleReq;
  if (!r) return;
  bleReq = null;
  clearTimeout(r.timer);
  clearTimeout(r.fallback);
  if (r.callback) r.callback(deviceId);
}

function setupBluetooth(wc) {
  wc.on('select-bluetooth-device', (event, devices, callback) => {
    event.preventDefault();
    if (!bleReq) bleReq = { timer: setTimeout(() => endBleSearch(''), 20000) };   // CykloComp se neozval
    const r = bleReq;
    r.callback = callback;
    r.devices = devices;
    const named = devices.find((d) => /cyklocomp/i.test(d.deviceName || ''));
    if (named) { endBleSearch(named.deviceId); return; }
    // seznam uz filtruje prohlizec (sluzba nebo jmeno CykloComp) - kdyz jmeno nedorazi, vezmeme prvni
    if (devices.length && !r.fallback) {
      r.fallback = setTimeout(() => { if (bleReq === r && r.devices.length) endBleSearch(r.devices[0].deviceId); }, 2000);
    }
  });
}

// appka hlasi zacatek hledani a Zrusit (pri cekani na kabel / Bluetooth)
ipcMain.on('cc:device-request', (e, kind) => {
  if (!isOurs(e.senderFrame?.url)) return;
  if (kind === 'ble' && bleReq) { clearTimeout(bleReq.timer); clearTimeout(bleReq.fallback); bleReq = null; }
});
ipcMain.on('cc:device-cancel', (e, kind) => {
  if (!isOurs(e.senderFrame?.url)) return;
  if (kind === 'ble') endBleSearch(''); else endSerialWait('');
});

// ---------- okno ----------
function createWindow() {
  win = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 980,
    minHeight: 640,
    title: 'CykloComp',
    backgroundColor: '#04080f',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 18, y: 18 },
    autoHideMenuBar: process.platform !== 'darwin',
    show: !!SMOKE,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      spellcheck: false,
    },
  });
  setupBluetooth(win.webContents);
  win.once('ready-to-show', () => win.show());

  // odkazy ven (OpenStreetMap, GitHub...) do prohlizece
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!isOurs(url)) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); }
  });

  win.loadURL(`${ORIGIN}/index.html${SMOKE ? '?demo' : ''}#ride`);

  if (SMOKE) {
    const errors = [];
    win.webContents.on('console-message', (...args) => {
      const e = args[0] && typeof args[0] === 'object' && 'message' in args[0] ? args[0] : { level: args[1], message: args[2] };
      if (e.level === 'error' || e.level === 3) errors.push(e.message);
    });
    win.webContents.once('did-finish-load', () => setTimeout(async () => {
      const img = await win.webContents.capturePage();
      fs.writeFileSync(SMOKE, img.toPNG());
      const info = await win.webContents.executeJavaScript(
        "JSON.stringify({ desktop: document.documentElement.className, title: document.querySelector('#pageTitle')?.textContent, serial: 'serial' in navigator, bluetooth: 'bluetooth' in navigator })",
      );
      console.log(`SMOKE ${info} errors=${JSON.stringify(errors)}`);
      app.quit();
    }, 4000));
  }
}

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    { role: 'fileMenu' },
    { role: 'editMenu' },
    {
      label: 'Zobrazení',
      submenu: [
        { role: 'reload', label: 'Znovu načíst' },
        { role: 'toggleDevTools', label: 'Vývojářské nástroje' },
        { type: 'separator' },
        { role: 'resetZoom', label: 'Skutečná velikost' },
        { role: 'zoomIn', label: 'Zvětšit' },
        { role: 'zoomOut', label: 'Zmenšit' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Celá obrazovka' },
      ],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [{ label: 'CykloComp na GitHubu', click: () => shell.openExternal(REFERER) }],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.on('second-instance', () => {
  if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
});

app.whenReady().then(() => {
  // app://cyklocomp/... -> soubory webove appky (jen uvnitr slozky WEB)
  protocol.handle('app', async (req) => {
    let rel;
    try {
      const url = new URL(req.url);
      if (url.host !== HOST) return new Response('Nenalezeno', { status: 404 });
      rel = decodeURIComponent(url.pathname);
    } catch {
      return new Response('Chybná adresa', { status: 400 });
    }
    if (rel.includes('\0')) return new Response('Chybná adresa', { status: 400 });
    if (rel === '/' || rel === '') rel = '/index.html';
    const file = path.resolve(WEB, `.${rel}`);
    const inside = path.relative(WEB, file);
    if (!inside || inside === '..' || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside)) {
      return new Response('Nepovoleno', { status: 403 });
    }
    try {
      return await net.fetch(pathToFileURL(file).toString());
    } catch {
      return new Response('Nenalezeno', { status: 404 });
    }
  });
  setupDevices(session.defaultSession);
  app.setAboutPanelOptions({
    applicationName: 'CykloComp',
    applicationVersion: app.getVersion(),
    credits: 'Mapy © OpenStreetMap, CyclOSM · trasy BRouter / OSRM',
  });
  buildMenu();
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' || SMOKE) app.quit();
});
