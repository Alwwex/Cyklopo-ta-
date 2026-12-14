// npm run build: hotova appka do dist/ (pro telefon - Capacitor - i jako obycejny web).
//   1. zkopiruje webovou appku z ../webapp
//   2. sbali doplnky pro telefon (native/index.js -> dist/js/native.js)
//   3. vlozi native.js do index.html (v prohlizeci nic nedela)
import { build } from 'vite';
import { cp, rm, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const appDir = fileURLToPath(new URL('..', import.meta.url));
const webDir = path.join(appDir, '..', 'webapp');
const dist = path.join(appDir, 'dist');

await rm(dist, { recursive: true, force: true });
await cp(webDir, dist, {
  recursive: true,
  filter: (src) => !/(^|[\\/])(README\.md|node_modules|\.DS_Store)$/.test(src),
});

await build({
  configFile: false,
  root: appDir,
  logLevel: 'warn',
  build: {
    outDir: path.join(dist, 'js'),
    emptyOutDir: false,
    target: 'es2020',
    minify: true,
    lib: {
      entry: path.join(appDir, 'native', 'index.js'),
      formats: ['iife'],
      name: 'CykloNative',
      fileName: () => 'native.js',
    },
  },
});

const indexPath = path.join(dist, 'index.html');
const html = await readFile(indexPath, 'utf8');
const marker = '<script src="vendor/leaflet/leaflet.js"></script>';
if (!html.includes(marker)) throw new Error('index.html: nenašel jsem místo pro native.js');
await writeFile(indexPath, html.replace(marker, `<script src="js/native.js"></script>\n  ${marker}`));

console.log(`✓ Appka sestavená do ${path.relative(process.cwd(), dist) || 'dist'}/ (telefon: npm run android / npm run ios)`);
