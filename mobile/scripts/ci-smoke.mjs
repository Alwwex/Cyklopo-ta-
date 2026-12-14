// Kontrola appky bezici v Android emulatoru (pouziva CI workflow "Aplikace pro telefon").
// Pripoji se k WebView pres Chrome DevTools protokol (debug build ho ma zapnuty)
// a overi, ze se nacetla telefonni cast (Bluetooth most, ukladani souboru) a ze appka
// opravdu funguje: nabidka pripojeni, demo jizda s tachometrem, prepinani zalozek.
//
//   node scripts/ci-smoke.mjs http://127.0.0.1:9222

const base = process.argv[2] || 'http://127.0.0.1:9222';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function findPage() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`${base}/json`)).json();
      const page = list.find((p) => p.type === 'page' && p.webSocketDebuggerUrl);
      if (page) return page;
    } catch { /* WebView jeste nebezi */ }
    await sleep(1000);
  }
  throw new Error('WebView appky se neobjevilo v DevTools');
}

const page = await findPage();
console.log('stranka:', page.url);
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('DevTools spojeni selhalo')); });

let seq = 0;
const pending = new Map();
const errors = [];
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); return; }
  if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text);
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
    errors.push(msg.params.args.map((a) => a.value ?? a.description).join(' '));
  }
};
const send = (method, params = {}) => new Promise((res) => {
  const id = ++seq;
  pending.set(id, res);
  ws.send(JSON.stringify({ id, method, params }));
});
const run = async (fn) => {
  const r = await send('Runtime.evaluate', { expression: `(${fn})()`, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'chyba v appce');
  return r.result?.result?.value;
};
const waitFor = async (what, fn, ms = 15000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await run(fn)) return;
    await sleep(300);
  }
  throw new Error(`Nedockal jsem se: ${what}`);
};

await send('Runtime.enable');
await waitFor('nacteni appky', () => document.readyState === 'complete' && !!document.querySelector('#rideOffline [data-conn]'), 30000);

const env = await run(() => ({
  native: window.cykloNative?.platform || null,
  saveFile: typeof window.cykloNative?.saveFile,
  keepAwake: typeof window.cykloNative?.keepAwake?.on,
  bluetooth: typeof navigator.bluetooth?.requestDevice,
  serial: !!navigator.serial,
  classes: document.documentElement.className,
  options: [...document.querySelectorAll('#rideOffline [data-conn]')].map((e) => e.dataset.conn),
  hero: document.querySelector('#rideOffline')?.innerText.replace(/\s+/g, ' ').slice(0, 120),
  sw: !!navigator.serviceWorker?.controller,
  webview: (navigator.userAgent.match(/Chrome\/([\d.]+)/) || [])[1],
  safeTop: (() => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;height:env(safe-area-inset-top,0px)'; document.body.appendChild(d); const h = d.getBoundingClientRect().height; d.remove(); return h; })(),
}));
console.log('prostredi:', JSON.stringify(env));

const fail = [];
if (env.native !== 'android') fail.push('telefonni cast (native.js) se nenacetla');
if (env.saveFile !== 'function' || env.keepAwake !== 'function') fail.push('chybi ukladani souboru / nezhasinani displeje');
if (env.bluetooth !== 'function') fail.push('chybi Bluetooth most');
if (env.options.join(',') !== 'ble,demo') fail.push(`nabidka pripojeni ma byt Bluetooth + Demo, je: ${env.options.join(',')}`);

// Demo jizda: tachometr musi ukazovat cisla
await run(() => { document.querySelector('#rideOffline [data-conn="demo"]').click(); return true; });
await waitFor('pripojeni dema', () => /demo/i.test(document.querySelector('#connChip')?.innerText || ''));
await sleep(3000);
const closeModal = () => { const b = document.querySelector('#modal:not(.hidden) [data-close]'); if (b) b.click(); return true; };
await run(closeModal);
const dash = await run(() => document.querySelector('.dash')?.innerText.replace(/\s+/g, ' ').slice(0, 100) || '');
const chip = await run(() => document.querySelector('#connChip')?.innerText.trim());
console.log('chip:', chip, '| tachometr:', dash);
if (!/\d/.test(dash)) fail.push('tachometr v demu neukazuje cisla');

for (const tab of ['map', 'history', 'settings', 'ride']) {
  const ok = await run(new Function(`const b = document.querySelector('.tabs [data-tab="${tab}"]'); if (!b) return false; b.click(); return true;`));
  await sleep(1200);
  await run(closeModal);
  console.log(`zalozka ${tab}:`, ok ? 'ok' : 'chybi');
  if (!ok) fail.push(`chybi zalozka ${tab}`);
}
const tiles = await run(() => document.querySelectorAll('.leaflet-tile-loaded').length);
console.log('nactene dlazdice mapy:', tiles);

ws.close();
if (errors.length) { console.log('chyby v appce:'); errors.forEach((e) => console.log('  ', e)); }
const realErrors = errors.filter((e) => !/Failed to load resource|net::ERR_/i.test(e));
if (realErrors.length) fail.push(`${realErrors.length} chyb v JavaScriptu`);
if (fail.length) {
  console.log('\nSELHALO:\n - ' + fail.join('\n - '));
  process.exit(1);
}
console.log('\nOK – appka v Android emulatoru funguje');
