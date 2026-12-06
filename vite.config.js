import { defineConfig, loadEnv } from 'vite';
import { fileURLToPath } from 'node:url';
import { readFileSync, readdirSync } from 'node:fs';
import { localZhihuApi } from './scripts/localZhihuApi.mjs';
import { localNewsApi } from './scripts/localNewsApi.mjs';

function pdfAssets() {
  const root = new URL('./node_modules/pdfjs-dist/', import.meta.url);
  const assets = new Map(['cmaps', 'iccs', 'standard_fonts', 'wasm'].flatMap(folder =>
    readdirSync(new URL(folder + '/', root)).map(name => {
      const path = `${folder}/${name}`;
      return [`pdf-assets/${path}`, new URL(path, root)];
    })));
  return {
    name: 'local-pdf-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = assets.get(req.url?.slice(1));
        if (!file) return next();
        res.setHeader('Content-Type', file.pathname.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream');
        res.end(readFileSync(file));
      });
    },
    generateBundle() {
      for (const [fileName, path] of assets) this.emitFile({ type: 'asset', fileName, source: readFileSync(path) });
    },
  };
}

export default defineConfig(({ mode }) => {
  // This configuration runs on the dev server. Tokens never enter the browser bundle.
  const backend = loadEnv(mode, fileURLToPath(new URL('./apps/api/', import.meta.url)), '');
  return {
    base: './',
    plugins: [
      pdfAssets(),
      localNewsApi(),
      localZhihuApi((process.env.ZHIHU_ACCESS_SECRET || backend.ZHIHU_ACCESS_SECRET || '').trim()),
    ],
    optimizeDeps: {
      entries: ['index.html'],
      include: [
        'pdfjs-dist', 'pdfjs-dist/web/pdf_viewer.mjs', 'docx-preview',
        'react', 'react-dom', 'react-dom/client', '@blocknote/core', '@blocknote/core/locales', '@blocknote/mantine',
      ],
    },
    server: {
      host: '127.0.0.1', port: 5173,
      proxy: {
        '^/api/(v1|v2|knowledge)(/|$)': {
          target: process.env.AGENT_API_URL || backend.AGENT_API_URL || 'http://127.0.0.1:8000',
          headers: { Authorization: `Bearer ${process.env.API_TOKEN || backend.API_TOKEN || ''}` },
          configure(proxy) {
            proxy.on('error', (_error, _request, response) => {
              if (!response.headersSent && response.writeHead) {
                response.writeHead(503, { 'Content-Type': 'application/json' });
                response.end(JSON.stringify({ error: { code: 'BACKEND_UNAVAILABLE', message: '后端未启动，请运行前后端启动命令后重新连接。' } }));
              }
            });
          },
        },
      },
    },
    build: { target: 'es2022' },
  };
});
