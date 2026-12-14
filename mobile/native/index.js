// Doplnky pro aplikaci na telefonu (Capacitor - Android / iPhone).
// Sbali se do dist/js/native.js a nacte se pred webovou appkou. V prohlizeci
// (pocitac, npm start) nedela nic - tam appka pouziva USB / Bluetooth prohlizece.
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { BleClient } from '@capacitor-community/bluetooth-le';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { KeepAwake } from '@capacitor-community/keep-awake';
import { installBluetooth } from './bluetooth.js';

if (Capacitor.isNativePlatform()) {
  const platform = Capacitor.getPlatform();   // 'android' | 'ios'

  // WebView nema Web Bluetooth -> navigator.bluetooth nad nativnim pluginem
  installBluetooth(BleClient);

  window.cykloNative = {
    platform,

    // GPX / zaloha: WebView neumi stahovat soubory -> ulozit do telefonu a nabidnout Sdilet
    // (Strava, Soubory, Disk Google, e-mail...)
    async saveFile(filename, text) {
      const safe = filename.replace(/[^\w.-]+/g, '_');
      const res = await Filesystem.writeFile({ path: safe, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
      try {
        await Share.share({ title: safe, files: [res.uri], dialogTitle: 'Uložit nebo sdílet' });
      } catch (e) {
        if (!/cancel/i.test(e?.message || '')) throw e;   // zavreny dialog Sdilet neni chyba
      }
    },

    // „Nezhasínat“ behem jizdy
    keepAwake: {
      on: () => KeepAwake.keepAwake(),
      off: () => KeepAwake.allowSleep(),
    },
  };

  const root = document.documentElement;
  root.classList.add('native-app', `os-${platform}`);

  // Kresli appka i pod stavovou listou? iPhone vzdy; Android s WebView >= 140 ano
  // (env(safe-area-inset-top) > 0). Starsi WebView Capacitor odsadi a pod listou je
  // tmave pozadi okna (styles.xml) -> tam musi zustat svetle ikony.
  const underBars = () => {
    if (platform !== 'android') return true;
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:env(safe-area-inset-top,0px);visibility:hidden;pointer-events:none';
    root.appendChild(probe);
    const h = probe.getBoundingClientRect().height;
    probe.remove();
    return h > 0;
  };

  // barva ikon ve stavove liste podle motivu appky (den = svetly -> tmave ikony)
  const syncBars = () => {
    const light = root.dataset.theme === 'den' && underBars();
    SystemBars.setStyle({ style: light ? SystemBarsStyle.Light : SystemBarsStyle.Dark }).catch(() => {});
  };
  new MutationObserver(syncBars).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  syncBars();
  addEventListener('load', syncBars, { once: true });
}
