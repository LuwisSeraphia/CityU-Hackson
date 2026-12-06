const endpoint = 'https://developer.zhihu.com/api/v1/content/';
const hotRoute = '/api/zhihu/hot';
const searchRoute = '/api/zhihu/search';

function contentItem(item, rank) {
  if (typeof item?.Title !== 'string' || !item.Title.trim() || typeof item.Url !== 'string') return null;
  let link;
  try { link = new URL(item.Url); } catch { return null; }
  if (link.protocol !== 'https:' || link.username || link.password ||
      !(link.hostname === 'zhihu.com' || link.hostname.endsWith('.zhihu.com'))) return null;
  const snippet = item.Summary ?? item.ContentText;
  return {
    title: item.Title.replace(/<\/?em>/gi, '').trim().slice(0, 250),
    url: link.href,
    summary: typeof snippet === 'string' ? snippet.replace(/<\/?em>/gi, '').trim().slice(0, 700) : '',
    author: typeof item.AuthorName === 'string' ? item.AuthorName.slice(0, 80) : '',
    rank,
  };
}

function apiError(status, message) {
  return Object.assign(new Error(message), { status });
}

export function localZhihuApi(secret, request = fetch) {
  let cache;
  let hotRequest;
  async function retrieve(hot, query) {
    const upstream = new URL(hot ? 'hot_list' : 'zhihu_search', endpoint);
    if (hot) upstream.searchParams.set('Limit', '20');
    else {
      upstream.searchParams.set('Query', query);
      upstream.searchParams.set('Count', '10');
    }
    const response = await request(upstream, {
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: `Bearer ${secret}`,
        'X-Request-Timestamp': String(Math.floor(Date.now() / 1000)),
        'Content-Type': 'application/json',
      },
    });
    if (response.status === 429) throw apiError(429, '知乎开放平台请求过多，请稍后重试。');
    if ([401, 403].includes(response.status)) throw apiError(502, '知乎鉴权失败，请检查 Access Secret 和接口权限。');
    if (!response.ok) throw apiError(502, '知乎服务暂时不可用。');
    const data = await response.json();
    if (data.Code !== 0 || !Array.isArray(data.Data?.Items)) {
      const message = typeof data.Message === 'string' ? data.Message : '';
      if (/(配额|额度|限流|频率|rate limit|quota)/i.test(message)) throw apiError(429, '知乎开放平台额度或频率受限。');
      throw apiError(502, '知乎开放平台返回错误，请检查接口权限或稍后重试。');
    }
    return {
      items: data.Data.Items.slice(0, hot ? 20 : 10).map((item, index) => contentItem(item, hot ? index + 1 : null)).filter(Boolean),
      updatedAt: new Date().toISOString(),
    };
  }
  function hotList() {
    if (cache && Date.now() - Date.parse(cache.updatedAt) < 120000) return cache;
    hotRequest ??= retrieve(true).then(result => (cache = result)).finally(() => { hotRequest = null; });
    return hotRequest;
  }
  async function middleware(req, res, next) {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname !== hotRoute && url.pathname !== searchRoute) return next();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    const hot = url.pathname === hotRoute;
    const query = (url.searchParams.get('q') ?? '').trim();
    try {
      if (req.headers['sec-fetch-site'] === 'cross-site') throw apiError(403, '仅允许本应用调用知乎服务。');
      if (req.method !== 'GET') throw apiError(405, '仅支持 GET 请求。');
      if (!hot && (!query || query.length > 120)) throw apiError(400, '请输入 1 到 120 个字符。');
      if (!secret) throw apiError(503, '服务端尚未配置知乎 Access Secret。');
      res.end(JSON.stringify(hot ? await hotList() : await retrieve(false, query)));
    } catch (error) {
      res.statusCode = error.status ?? 502;
      res.end(JSON.stringify({ error: { message: error.status ? error.message : '暂时无法连接知乎开放平台，请稍后重试。' } }));
    }
  }
  const configure = server => { server.middlewares.use(middleware); };
  return { name: 'local-zhihu-api', configureServer: configure, configurePreviewServer: configure };
}
