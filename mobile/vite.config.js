// Vyvojovy server: slouzi primo zdrojaky appky z ../webapp (stejne soubory jako
// web a Mac aplikace), po ulozeni souboru se stranka sama obnovi.
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  root: here('../webapp'),
  cacheDir: here('node_modules/.vite'),
  publicDir: false,
  clearScreen: false,
  server: { host: 'localhost', port: 5173 },
  preview: { host: 'localhost', port: 4173 },
  build: { outDir: here('dist'), emptyOutDir: false },   // `npm run preview` ukaze sestaveny dist/
});
