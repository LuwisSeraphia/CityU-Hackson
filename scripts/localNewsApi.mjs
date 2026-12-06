import { worldNewsRegions } from '../src/knowledge/worldNewsRegions.js';

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function rssField(item, name) {
  const raw = item.match(new RegExp('<' + name + '>([\\s\\S]*?)</' + name + '>', 'i'))?.[1]?.trim() ?? '';
  if (raw.startsWith('<![CDATA[') && raw.endsWith(']]>')) return raw.slice(9, -3).trim();
  return raw.replace(/&(#(?:x[0-9a-f]+|\d+)|amp|lt|gt|quot|apos);/gi, (original, entity) => {
    if (!entity.startsWith('#')) return entities[entity] ?? original;
    const hex = entity[1].toLowerCase() === 'x';
    const value = parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
    return value > 0 && value <= 0x10ffff ? String.fromCodePoint(value) : original;
  });
}

export function parseNewsFeed(xml) {
  if (!/<rss\b/i.test(xml) || !/<channel\b/i.test(xml)) throw new Error('Invalid BBC RSS feed');
  const articles = new Map();
  for (const [, item] of xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)) {
    const title = rssField(item, 'title').slice(0, 280);
    let url;
    try { url = new URL(rssField(item, 'link')); } catch { continue; }
    if (!title || url.protocol !== 'https:' || url.username || url.password ||
        !/(?:^|\.)bbc\.(?:com|co\.uk)$/.test(url.hostname)) continue;
    url.search = '';
    url.hash = '';
    const publishedAt = Date.parse(rssField(item, 'pubDate'));
    if (!articles.has(url.href)) articles.set(url.href, {
      title, url: url.href, publishedAt: Number.isFinite(publishedAt) ? new Date(publishedAt).toISOString() : null,
    });
    if (articles.size === 12) break;
  }
  return [...articles.values()];
}

export function localNewsApi(request = fetch) {
  let cache, pending;
  async function refresh() {
    const results = await Promise.allSettled(worldNewsRegions.map(async region => {
      const response = await request('https://feeds.bbci.co.uk/news/world/' + region.feed + '/rss.xml', {
        signal: AbortSignal.timeout(8000),
        redirect: 'error',
      });
      if (!response.ok) throw new Error('BBC RSS unavailable');
      return parseNewsFeed(await response.text());
    }));
    if (results.every(result => result.status === 'rejected')) throw new Error('All news feeds unavailable');
    const regions = Object.fromEntries(results.map((result, index) => [
      worldNewsRegions[index].id, result.status === 'fulfilled' ? result.value : null,
    ]));
    return { updatedAt: Date.now(), regions };
  }
  async function middleware(req, res, next) {
    if (new URL(req.url, 'http://localhost').pathname !== '/api/news/world') return next();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET' || req.headers['sec-fetch-site'] === 'cross-site') {
      res.statusCode = req.method === 'GET' ? 403 : 405;
      return res.end(JSON.stringify({ error: { message: '无法执行此新闻请求。' } }));
    }
    try {
      if (!cache || Date.now() - cache.updatedAt >= 300000) {
        pending ??= refresh().then(data => (cache = data)).finally(() => { pending = null; });
        await pending;
      }
      res.end(JSON.stringify(cache));
    } catch {
      if (cache) return res.end(JSON.stringify({ ...cache, stale: true }));
      res.statusCode = 502;
      res.end(JSON.stringify({ error: { message: '暂时无法读取 BBC News，请稍后重试。' } }));
    }
  }
  const configure = server => { server.middlewares.use(middleware); };
  return { name: 'local-news-api', configureServer: configure, configurePreviewServer: configure };
}
