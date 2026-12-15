export const MAX_CMD_LEN = 180;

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

const num3 = (v) => String.fromCharCode(48 + ((v >> 12) & 63), 48 + ((v >> 6) & 63), 48 + (v & 63));

export function packStreets(streets) {
  let s = 90, n = -90, w = 180, e = -180;
  for (const { pts } of streets) {
    for (const p of pts) { s = Math.min(s, p.lat); n = Math.max(n, p.lat); w = Math.min(w, p.lng); e = Math.max(e, p.lng); }
  }
  const unit = Math.max(1, Math.ceil((Math.max(n - s, e - w) * 1e5) / 65000));
  const k = 1e5 / unit;
  const tokens = [];
  for (const { cls, pts } of streets) {
    tokens.push('!"#'[cls]);
    for (const p of pts) tokens.push(num3(Math.round((p.lat - s) * k)) + num3(Math.round((p.lng - w) * k)));
  }
  const cmds = [];
  let buf = '';
  for (const t of tokens) {
    if (5 + buf.length + t.length > MAX_CMD_LEN) { cmds.push(`MP:D:${buf}`); buf = ''; }
    buf += t;
  }
  if (buf) cmds.push(`MP:D:${buf}`);
  return { begin: `MP:BEGIN:${s.toFixed(5)},${w.toFixed(5)},${unit}`, cmds, count: tokens.length };
}

export async function sendPacked(dev, packed, onProgress) {
  await dev.send(packed.begin);
  for (let i = 0; i < packed.cmds.length; i++) {
    await dev.send(packed.cmds[i]);
    onProgress && onProgress((i + 1) / packed.cmds.length);
  }
  await dev.send('MP:END');
}

export const syncTag = (arg) => arg.split(':').slice(0, 3).join(':');

export function parseJson(text) {
  try { return JSON.parse(text); } catch { return null; }
}

export function fwAtLeast(version, min) {
  const a = String(version || '').split('.').map((x) => parseInt(x, 10) || 0);
  const b = min.split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  }
  return true;
}

export const abortError = () => new DOMException('Připojování zrušeno', 'AbortError');
