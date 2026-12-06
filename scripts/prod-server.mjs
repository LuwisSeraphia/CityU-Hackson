import http from 'node:http';
import https from 'node:https';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localNewsApi } from './localNewsApi.mjs';
import { localZhihuApi } from './localZhihuApi.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DIST_DIR = resolve(process.env.DIST_DIR || join(ROOT, 'dist'));
const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.PORT || 8080);
const API_ORIGIN = new URL(process.env.AGENT_API_URL || 'http://127.0.0.1:8000');
const API_TOKEN = (process.env.API_TOKEN || '').trim();
const ZHIHU_SECRET = (process.env.ZHIHU_ACCESS_SECRET || '').trim();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.zip': 'application/zip',
  '.bcmap': 'application/octet-stream',
  '.icc': 'application/octet-stream',
  '.pfb': 'application/octet-stream',
};

function makeMiddlewareRunner(plugin) {
  let handler = null;
  plugin.configureServer({
    middlewares: {
      use(fn) { handler = fn; },
    },
  });
  return handler;
}

const zhihuHandler = makeMiddlewareRunner(localZhihuApi(ZHIHU_SECRET));
const newsHandler = makeMiddlewareRunner(localNewsApi());

function proxyToBackend(req, res) {
  const client = API_ORIGIN.protocol === 'https:' ? https : http;
  const headers = { ...req.headers, host: API_ORIGIN.host };
  delete headers.connection;
  if (API_TOKEN) headers.authorization = `Bearer ${API_TOKEN}`;

  const upstream = client.request({
    protocol: API_ORIGIN.protocol,
    hostname: API_ORIGIN.hostname,
    port: API_ORIGIN.port || (API_ORIGIN.protocol === 'https:' ? 443 : 80),
    method: req.method,
    path: req.url,
    headers,
  }, upstreamRes => {
    const responseHeaders = { ...upstreamRes.headers };
    if (String(responseHeaders['content-type'] || '').includes('text/event-stream')) {
      responseHeaders['cache-control'] = 'no-cache';
      responseHeaders['x-accel-buffering'] = 'no';
    }
    res.writeHead(upstreamRes.statusCode || 502, responseHeaders);
    upstreamRes.pipe(res);
  });

  upstream.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({
        error: { code: 'BACKEND_UNAVAILABLE', message: '后端服务暂不可用，请检查 API 容器状态。' },
      }));
    } else {
      res.end();
    }
  });

  req.pipe(upstream);
}

function serveStatic(req, res) {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const decoded = decodeURIComponent(pathname);
  const safePath = normalize(decoded).replace(/^(\.\.[/\\])+/, '');
  let filePath = resolve(DIST_DIR, '.' + safePath);
  if (!filePath.startsWith(DIST_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  if (existsSync(filePath) && statSync(filePath).isDirectory()) {
    filePath = join(filePath, 'index.html');
  }
  if (!existsSync(filePath)) {
    // SPA fallback for client routes (never fallback for missing assets or API routes)
    if (extname(pathname)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    filePath = join(DIST_DIR, 'index.html');
  }
  if (!existsSync(filePath)) {
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Frontend build (dist/index.html) not found.');
    return;
  }

  const ext = extname(filePath).toLowerCase();
  const isAsset = pathname.startsWith('/assets/') || pathname.startsWith('/pdf-assets/');
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': isAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(filePath).pipe(res);
}

export function createProdServer() {
  return http.createServer((req, res) => {
    const pathname = new URL(req.url || '/', 'http://localhost').pathname;

    if (pathname === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({
        ok: true,
        zhihuConfigured: Boolean(ZHIHU_SECRET),
        apiConfigured: Boolean(API_TOKEN),
      }));
      return;
    }

    if (/^\/api\/(v1|v2|knowledge)(\/|$)/.test(pathname)) {
      proxyToBackend(req, res);
      return;
    }

    zhihuHandler(req, res, () => {
      newsHandler(req, res, () => {
        if (!['GET', 'HEAD'].includes(req.method || '')) {
          res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: { message: 'Method Not Allowed' } }));
          return;
        }
        serveStatic(req, res);
      });
    });
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createProdServer();
  server.listen(PORT, HOST, () => {
    console.log(`[hackson-web] listening on http://${HOST}:${PORT} -> api=${API_ORIGIN.origin} zhihu=${Boolean(ZHIHU_SECRET)}`);
  });
}
