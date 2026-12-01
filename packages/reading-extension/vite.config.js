import { defineConfig } from 'vite';
export default defineConfig({
  server: { host: '127.0.0.1', port: 5186, strictPort: true },
  // Only the local synthetic DOM fixture is a web page. popup.html runs in Chrome.
  optimizeDeps: { entries: ['tests/browser-fixture.html'] },
});
