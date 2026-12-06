import { APP_ORIGINS, WRITING_IMPORT_KEY, WRITING_APP_KEY } from './bridge-config.js';
import { isAllowedPage, webPageKey } from './dom/identity.js';

export function trustedAppSender(sender) {
  try {
    const url = new URL(sender.url);
    return !sender.id && Number.isInteger(sender.tab?.id) && sender.frameId === 0 && APP_ORIGINS.includes(url.origin) && !url.username && !url.password;
  } catch { return false; }
}

/** Explicit per-app-tab, per-reader-tab capabilities. No tab search or browsing-history scan. */
export function registerSidebarBridge(chromeAPI, { now = Date.now, randomToken = () => crypto.randomUUID() } = {}) {
  // Chrome session storage survives worker suspension but is cleared when Chrome exits.
  // Only capability metadata is stored, never paragraph text or browsing history.
  const storageKey = 'hacksonReadingSidebarConnections';
  chromeAPI.runtime.onMessageExternal.addListener((message, sender, respond) => {
    if (!trustedAppSender(sender)) return false;
    const key = `${new URL(sender.url).origin}:${sender.tab.id}`;
    const run = async () => {
      if (message?.type === 'HACKSON_READING_PING') return { ok: true, version: chromeAPI.runtime.getManifest().version };
      if (message?.type === 'HACKSON_WRITING_APP_READY') {
        await chromeAPI.storage.session.set({ [WRITING_APP_KEY]: new URL(sender.url).origin });
        return { ok: true };
      }
      if (message?.type === 'HACKSON_WRITING_IMPORT_GET' || message?.type === 'HACKSON_WRITING_IMPORT_DONE') {
        if (typeof message.token !== 'string' || !/^[a-f0-9-]{36}$/i.test(message.token)) throw new Error('导入链接无效。');
        const importKey = WRITING_IMPORT_KEY + ':' + message.token;
        const pending = (await chromeAPI.storage.session.get(importKey))[importKey];
        if (!pending || pending.tabId !== sender.tab.id || new URL(sender.url).origin !== (pending.origin ?? APP_ORIGINS[0]) ||
            pending.expires < now() || !webPageKey(pending.clip?.key)) {
          throw new Error('导入已过期，请回知乎页重新导入。');
        }
        if (message.type === 'HACKSON_WRITING_IMPORT_DONE') {
          await chromeAPI.storage.session.remove(importKey);
          return { ok: true };
        }
        return { ok: true, clip: pending.clip };
      }
      if (message?.type === 'HACKSON_READING_OPEN') {
        const url = message.url || 'https://www.zhihu.com/';
        if (!isAllowedPage(url)) throw new Error('只支持知乎网页或专栏文章。');
        const tab = await chromeAPI.tabs.create({ url, active: true });
        if (!Number.isInteger(tab.id)) throw new Error('未能打开知乎标签页。');
        // New sessions supersede old capabilities, without closing the user's old tabs.
        const records = (await chromeAPI.storage.session.get(storageKey))[storageKey] || {};
        for (const [id, record] of Object.entries(records)) if (record.expires < now()) delete records[id];
        const keys = Object.keys(records); if (keys.length >= 32) delete records[keys[0]];
        const session = { token: randomToken(), tabId: tab.id, expires: now() + 30 * 60_000 };
        records[key] = session; await chromeAPI.storage.session.set({ [storageKey]: records }); return { ok: true, token: session.token };
      }
      if (message?.type === 'HACKSON_READING_READ') {
        const session = (await chromeAPI.storage.session.get(storageKey))[storageKey]?.[key];
        if (!session || session.expires < now() || session.token !== message.token) {
          throw new Error('连接已过期，请重新点击“打开知乎并连接”。');
        }
        // There is intentionally no caller-supplied tab ID. A dedicated connected tab only.
        let result;
        try { result = await chromeAPI.tabs.sendMessage(session.tabId, { type: 'GET_DOM_PROBE' }, { frameId: 0 }); }
        catch { throw new Error('知乎页尚未就绪、已关闭或进入了其他网站。请正常登录并打开独立回答或专栏文章，必要时刷新后重试。'); }
        if (!result || !['ready', 'partial', 'restricted', 'unsupported', 'waiting'].includes(result.status)) throw new Error('未收到有效的知乎 DOM 诊断结果。');
        if (result.article && !isAllowedPage(result.article.key)) throw new Error('文章来源不在允许范围内。');
        return { ok: true, result };
      }
      if (message?.type === 'HACKSON_READING_CAPTURE') {
        const session = (await chromeAPI.storage.session.get(storageKey))[storageKey]?.[key];
        if (session && session.expires >= now()) {
          try {
            const probe = await chromeAPI.tabs.sendMessage(session.tabId, { type: 'GET_WRITING_CLIP' }, { frameId: 0 });
            if (probe?.article) {
              const fullText = (probe.article.blocks || []).map(block => block.text).filter(Boolean).join('\n\n');
              const text = probe.picked?.text || probe.selectedText || fullText;
              if (text && webPageKey(probe.article.key)) {
                return {
                  ok: true,
                  clip: {
                    key: probe.article.key,
                    title: probe.article.title,
                    author: probe.article.author || '',
                    text,
                    images: (probe.article.images || []).filter(image => /^https:\/\//i.test(image.url)),
                  },
                };
              }
            }
          } catch { /* Fall back to latest popup clip. */ }
        }
        const latest = (await chromeAPI.storage.session.get('hacksonLatestClip')).hacksonLatestClip;
        if (latest && latest.expires >= now() && latest.clip?.text && webPageKey(latest.clip.key)) {
          return { ok: true, clip: latest.clip };
        }
        throw new Error('已检测到 Hackson 阅读扩展！请先切到要导入的文章标签页，点浏览器右上角的「Hackson · 网页阅读助手」图标读取正文，再回来点「导入 Chrome 文章」（或直接在扩展里点「导入写作台」）。');
      }
      throw new Error('不支持的阅读操作。');
    };
    run().then(respond, error => respond({ ok: false, error: error.message }));
    return true;
  });
}
