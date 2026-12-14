// Spolecne casti textoveho protokolu CykloCompu (stejne pro Bluetooth i USB kabel).

// prikazy drzime pod 180 B - projdou i pri malem BLE MTU a vejdou se do bufferu firmwaru (256 B)
export const MAX_CMD_LEN = 180;

// Odeslani bodu trasy / ulic: BEGIN, pak davky "lat,lng;lat,lng;..." a END.
export async function sendPoints(dev, points, prefix, beginCmd, endCmd, onProgress) {
  await dev.send(beginCmd);
  let buf = '';
  let sent = 0;
  const flush = async () => {
    if (!buf) return;
    await dev.send(prefix + buf);
    buf = '';
    onProgress && onProgress(sent / points.length);
  };
  for (const p of points) {
    const entry = `${p.lat.toFixed(5)},${p.lng.toFixed(5)};`;
    if (prefix.length + buf.length + entry.length > MAX_CMD_LEN) await flush();
    buf += entry;
    sent++;
  }
  await flush();
  await dev.send(endCmd);
  onProgress && onProgress(1);
}

// klic odpovedi na SYNC dotaz ("TRK:7:0", "SUM:7", "LIST" ...) - firmware ho vraci v poli "req"
export const syncTag = (arg) => arg.split(':').slice(0, 3).join(':');

export function parseJson(text) {
  try { return JSON.parse(text); } catch { return null; }
}

// "2.0.1" >= "2.0.0" ? (verze firmwaru ze STATUS)
export function fwAtLeast(version, min) {
  const a = String(version || '').split('.').map((x) => parseInt(x, 10) || 0);
  const b = min.split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  }
  return true;
}

// pripojovani zruseno uzivatelem (Zrusit / Odpojit behem pripojovani)
export const abortError = () => new DOMException('Připojování zrušeno', 'AbortError');
