// npm start: spusti appku na http://localhost:5173 a otevre ji v Chrome / Edge.
// USB (Web Serial) umi jen prohlizece Chromium - Safari ani Firefox ne.
import { createServer } from 'vite';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const appDir = fileURLToPath(new URL('..', import.meta.url));
const noOpen = process.argv.includes('--no-open') || process.env.CC_NO_OPEN === '1';

function findChromium() {
  if (process.platform === 'darwin') {
    for (const app of ['Google Chrome', 'Microsoft Edge', 'Chromium', 'Google Chrome Canary']) {
      for (const dir of ['/Applications', path.join(process.env.HOME || '', 'Applications')]) {
        if (existsSync(path.join(dir, `${app}.app`))) return { name: app, open: (url) => spawn('open', ['-a', app, url], { stdio: 'ignore', detached: true }).unref() };
      }
    }
    return null;
  }
  if (process.platform === 'win32') {
    const roots = [process.env['ProgramFiles'], process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean);
    const rel = [['Google Chrome', 'Google\\Chrome\\Application\\chrome.exe'], ['Microsoft Edge', 'Microsoft\\Edge\\Application\\msedge.exe']];
    for (const [name, r] of rel) {
      for (const root of roots) {
        const exe = path.join(root, r);
        if (existsSync(exe)) return { name, open: (url) => spawn(exe, [url], { stdio: 'ignore', detached: true }).unref() };
      }
    }
    return null;
  }
  for (const bin of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge']) {
    if (spawnSync('which', [bin], { stdio: 'ignore' }).status === 0) {
      return { name: bin, open: (url) => spawn(bin, [url], { stdio: 'ignore', detached: true }).unref() };
    }
  }
  return null;
}

const server = await createServer({ configFile: path.join(appDir, 'vite.config.js') });
await server.listen();
const url = server.resolvedUrls?.local?.[0] || 'http://localhost:5173/';

console.log('\n  🚲 CykloComp běží na  \x1b[1m%s\x1b[0m', url);
console.log('     Zapoj CykloComp USB kabelem a klikni na „USB kabel“.');
console.log('     Konec: Ctrl+C\n');

if (!noOpen) {
  const browser = findChromium();
  if (browser) {
    browser.open(url);
    console.log(`  Otevírám v: ${browser.name}\n`);
  } else {
    console.log('  ⚠️  Nenašel jsem Chrome ani Edge. Otevři adresu výše v Chrome nebo Edge –');
    console.log('     Safari a Firefox USB (Web Serial) neumí.\n');
  }
}
