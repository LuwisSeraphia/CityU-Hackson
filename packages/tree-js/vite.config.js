import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  root: fileURLToPath(new URL('./examples/', import.meta.url)),
  base: './',
  server: { host: '127.0.0.1', port: 5174 },
  build: {
    target: 'es2022',
    outDir: '../dist-demo',
    rollupOptions: {
      input: {
        office: fileURLToPath(new URL('./examples/index.html', import.meta.url)),
        model: fileURLToPath(new URL('./examples/model.html', import.meta.url)),
      },
    },
  },
});
