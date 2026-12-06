import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
const root = new URL('../', import.meta.url);

test('packaged MV3 extension stays within the requested site and has no broad/data permissions', async () => {
  const manifest = JSON.parse(await readFile(new URL('dist/manifest.json', root), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.content_scripts[0].matches, ['https://www.zhihu.com/*', 'https://zhuanlan.zhihu.com/p/*']);
  assert.equal(manifest.content_scripts[0].world, 'ISOLATED');
  assert.equal(manifest.content_scripts[0].all_frames, false);
  assert.equal(manifest.content_scripts[0].run_at, 'document_idle');
  assert.deepEqual(manifest.permissions, ['storage', 'activeTab', 'scripting']);
  assert.ok(!manifest.host_permissions?.length && !manifest.optional_host_permissions?.length);
  assert.deepEqual(manifest.externally_connectable.matches, ['http://127.0.0.1/*', 'http://localhost/*', 'http://47.107.84.57:8080/*']);
  assert.ok(!manifest.externally_connectable.ids && !manifest.web_accessible_resources);
  assert.equal(manifest.background.type, 'module');
  for (const name of ['content.js', 'background.js', 'popup.js']) {
    const source = await readFile(new URL(`dist/${name}`, root), 'utf8');
    assert.ok(!/\beval\s*\(|new Function\s*\(|\bfetch\s*\(|XMLHttpRequest|localStorage|indexedDB|API_TOKEN|DASHSCOPE_API_KEY/.test(source), name);
    new vm.Script(source); // Bundle contains no unresolved module imports or inline remote code.
  }
  const popup = await readFile(new URL('dist/popup.html', root), 'utf8');
  assert.ok(!/\son\w+=|<script[^>]*src=["']https?:/.test(popup));
});
test('service worker only handles its own permitted content-script messages and stores no article text', async () => {
  let handler; const badges = [];
  const chrome = { runtime: { id: 'extension-test', onMessage: { addListener(fn) { handler = fn; } }, onMessageExternal: { addListener() {} } }, action: {
    setBadgeText(value) { badges.push(value); return Promise.resolve(); }, setBadgeBackgroundColor() { return Promise.resolve(); },
  } };
  const source = await readFile(new URL('dist/background.js', root), 'utf8');
  vm.runInNewContext(source, { chrome, URL });
  const own = { id: 'extension-test', tab: { id: 8 }, url: 'https://www.zhihu.com/question/1/answer/2' };
  const message = { type: 'DOM_PROBE_READY', status: 'ready', count: 42 };
  handler(message, { ...own, id: 'other-extension' }); handler(message, { ...own, url: 'https://example.com/' });
  handler(message, { ...own, url: 'https://www.zhihu.com.evil.example/' }); handler({ type: 'UPLOAD_ARTICLE' }, own);
  assert.equal(badges.length, 0);
  handler(message, own); assert.equal(badges.at(-1).text, '42'); assert.equal(badges.at(-1).tabId, 8);
  handler({ ...message, count: 10000 }, own); assert.equal(badges.at(-1).text, '999');
  handler({ ...message, status: 'restricted' }, own); assert.equal(badges.at(-1).text, '');
});
