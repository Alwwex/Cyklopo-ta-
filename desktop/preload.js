// Webova cast aplikace se dozvi, ze bezi jako desktopova aplikace (Mac: semafory okna).
const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('cyklo', {
  desktop: true,
  platform: process.platform,
});
