import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';

let result;
try {
  const { url, token, cdpUrl } = JSON.parse(readFileSync(0, 'utf8'));
  const target = new URL(url).href;
  const headers = { Authorization: 'Bearer ' + token };
  const baseCdp = String(cdpUrl || process.env.PLAYWRITER_CDP_URL || 'ws://127.0.0.1:19988/cdp').replace(/\/+$/, '');
  const browser = await chromium.connectOverCDP(baseCdp + '/' + randomUUID(), { headers, timeout: 6500 });
  const page = browser.contexts().flatMap(context => context.pages()).find(tab => tab.url() === target);
  if (!page) {
    result = { error: 'TAB_NOT_SHARED' };
  } else {
    const extract = readFileSync(new URL('./browser_article.js', import.meta.url), 'utf8');
    const clip = await page.evaluate('(() => { if (location.href !== ' + JSON.stringify(target) +
      ') return null; const article = (' + extract + ')(); return article?.text ? { ...article, key: location.href } : null; })()');
    result = clip ? { clip } : { error: 'NO_ARTICLE' };
  }
} catch {
  result = { error: 'CONNECT_FAILED' };
}
// Exit the local CDP client without closing the user's browser or tabs.
process.stdout.write(JSON.stringify(result), () => process.exit(0));
