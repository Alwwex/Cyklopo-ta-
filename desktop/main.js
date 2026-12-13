// CykloComp pro Mac (a Windows / Linux) - okno s aplikaci CykloComp.
// Je to ten samy kod jako webova appka (slozka webapp/), jen v samostatne
// aplikaci: pripojeni k CykloCompu pres USB kabel (Web Serial) i Bluetooth.
const { app, BrowserWindow, Menu, dialog, net, protocol, session, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const WEB = app.isPackaged ? path.join(process.resourcesPath, 'web') : path.join(__dirname, '..', 'webapp');
const ORIGIN = 'app://cyklocomp';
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

function setupDevices(ses) {
  ses.on('select-serial-port', (event, portList, webContents, callback) => {
    event.preventDefault();
    if (portList.length) { choosePort(portList, callback); return; }
    // nic zapojeno - chvili pockame, jestli se CykloComp neobjevi (zapojeni kabelu)
    let done = false;
    const added = (_e, port) => {
      if (done) return;
      done = true;
      ses.removeListener('serial-port-added', added);
      callback(port.portId);
    };
    ses.on('serial-port-added', added);
    setTimeout(() => {
      if (done) return;
      done = true;
      ses.removeListener('serial-port-added', added);
      callback('');
    }, 8000);
  });

  const allowed = new Set(['serial', 'bluetooth', 'clipboard-sanitized-write', 'clipboard-read']);
  ses.setPermissionCheckHandler((_wc, permission, origin) => origin.startsWith(ORIGIN) && allowed.has(permission));
  ses.setPermissionRequestHandler((wc, permission, cb) => cb(wc.getURL().startsWith(ORIGIN) && allowed.has(permission)));
  ses.setDevicePermissionHandler((d) => d.origin.startsWith(ORIGIN) && (d.deviceType === 'serial' || d.deviceType === 'bluetooth'));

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
function setupBluetooth(wc) {
  let pending = null;
  let timer = null;
  wc.on('select-bluetooth-device', (event, devices, callback) => {
    event.preventDefault();
    pending = callback;
    const dev = devices.find((d) => /cyklocomp/i.test(d.deviceName || ''));
    if (dev) {
      clearTimeout(timer);
      timer = null;
      pending = null;
      callback(dev.deviceId);
      return;
    }
    if (!timer) {
      timer = setTimeout(() => {           // CykloComp se neozval - hledani zrusit
        timer = null;
        if (pending) { pending(''); pending = null; }
      }, 20000);
    }
  });
}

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
    if (!url.startsWith(ORIGIN)) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); }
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
  protocol.handle('app', (req) => {
    const url = new URL(req.url);
    let p = decodeURIComponent(url.pathname);
    if (p === '/' || p === '') p = '/index.html';
    const file = path.normalize(path.join(WEB, p));
    if (!file.startsWith(WEB)) return new Response('Nepovoleno', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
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
