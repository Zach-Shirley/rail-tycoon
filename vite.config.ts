import { defineConfig } from 'vite';
import { pwa } from './build/pwa-plugin';

// Base path: `vite build --base=/rail-tycoon/` (GitHub Pages) or /play/rail-tycoon/. Defaults to "/".
export default defineConfig({
  base: process.env.BASE_PATH || '/',
  plugins: [pwa('rail-tycoon')],
  server: { host: '127.0.0.1', port: 5747, strictPort: true },
  preview: { host: '127.0.0.1', port: 5748, strictPort: true },
});
