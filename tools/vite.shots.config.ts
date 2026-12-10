// Dev server without HMR (port 5174) – used for automated screenshots so file edits don't reload the page mid-capture.
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export default defineConfig({
  root,
  base: './',
  cacheDir: path.join(root, 'node_modules/.vite-shots'),
  server: { host: '127.0.0.1', port: 5174, hmr: false },
});
