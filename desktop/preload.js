// Webova cast aplikace se dozvi, ze bezi jako desktopova aplikace (Mac: semafory okna).
const { contextBridge, ipcRenderer } = require('electron');

const kindOf = (kind) => (kind === 'ble' ? 'ble' : 'usb');

contextBridge.exposeInMainWorld('cyklo', {
  desktop: true,
  platform: process.platform,
  // hledani CykloCompu zacalo / uzivatel dal Zrusit - hlavni proces ceka na kabel nebo Bluetooth
  deviceRequest: (kind) => ipcRenderer.send('cc:device-request', kindOf(kind)),
  deviceCancel: (kind) => ipcRenderer.send('cc:device-cancel', kindOf(kind)),
});
