import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { registerSidebarBridge, trustedAppSender } from '../src/sidebar-bridge.js';
import { READING_EXTENSION_ID, WRITING_IMPORT_KEY, WRITING_APP_KEY } from '../src/bridge-config.js';
import { ReadingExtensionClient } from '../../../src/knowledge/ReadingExtensionClient.js';

const sender = { url: 'http://127.0.0.1:5175/', frameId: 0, tab: { id: 3 } };
function fixture() {
  let handler, data = {}, time = 1000; const calls = [];
  const api = { runtime: { getManifest: () => ({ version: '0.2.0' }), onMessageExternal: { addListener(fn) { handler = fn; } } },
    tabs: { async create(options) { calls.push(options); return { id: 8 }; }, async sendMessage(id, message) { calls.push({ id, message }); return { status: 'ready', article: { key: 'https://www.zhihu.com/question/1/answer/2', title: 'Visible article', blocks: [] } }; } },
    storage: { session: { async get() { return structuredClone(data); }, async set(values) { Object.assign(data, structuredClone(values)); }, async remove(key) { delete data[key]; } } },
  };
  const register = () => registerSidebarBridge(api, { now: () => time, randomToken: () => 'random-capability' }); register();
  const send = (message, from = sender) => new Promise(resolve => { if (!handler(message, from, resolve)) resolve(null); });
  return { api, send, calls, register, advance() { time += 31 * 60_000; }, get data() { return data; } };
}
test('only known localhost app ports and top-frame website senders can connect', () => {
  assert.equal(trustedAppSender(sender), true);
  for (const bad of [{ ...sender, frameId: 1 }, { ...sender, id: 'other-extension' }, { ...sender, tab: undefined }, { ...sender, url: 'http://127.0.0.1:8888/' }, { ...sender, url: 'https://example.com/' }, { ...sender, url: 'http://localhost.evil.example:5175/' }]) assert.equal(trustedAppSender(bad), false);
});
test('sidebar opens only Zhihu and reads only its own capability-bound tab', async () => {
  const f = fixture();
  assert.equal(await f.send({ type: 'HACKSON_READING_PING' }, { ...sender, frameId: 1 }), null);
  assert.equal((await f.send({ type: 'HACKSON_READING_OPEN', url: 'https://example.com/' })).ok, false);
  const opened = await f.send({ type: 'HACKSON_READING_OPEN', url: 'https://www.zhihu.com/question/1/answer/2' });
  assert.equal(opened.ok, true); assert.equal(f.calls.length, 1);
  const msg = { type: 'HACKSON_READING_READ', token: opened.token, tabId: 999 };
  assert.equal((await f.send({ ...msg, token: 'wrong' })).ok, false);
  assert.equal((await f.send(msg, { ...sender, tab: { id: 99 } })).ok, false);
  assert.equal((await f.send(msg)).result.article.title, 'Visible article');
  assert.equal(f.calls.at(-1).id, 8, 'caller cannot supply another tab id');
  assert.ok(!JSON.stringify(f.data).includes('Visible article'), 'article content never enters storage');
  f.register(); assert.equal((await f.send(msg)).ok, true, 'connection survives worker restart');
  f.advance(); assert.equal((await f.send(msg)).ok, false, 'expired capability cannot read');
});
test('stable Chrome ID matches the public manifest key', async () => {
  const manifest = JSON.parse(await readFile(new URL('../manifest.json', import.meta.url), 'utf8'));
  const derived = [...createHash('sha256').update(Buffer.from(manifest.key, 'base64')).digest().subarray(0,16)].map(byte => String.fromCharCode(97+(byte>>4),97+(byte&15))).join('');
  assert.equal(derived, READING_EXTENSION_ID);
});
test('web client handles absent extension and uses the returned connection token', async () => {
  await assert.rejects(new ReadingExtensionClient(null).ping(), /Chrome/);
  const requests = [];
  const runtime = { sendMessage(id, message, cb) { assert.equal(id, READING_EXTENSION_ID); requests.push(message); cb(message.type === 'HACKSON_READING_OPEN' ? { ok: true, token: 'capability' } : { ok: true, result: { status: 'ready' } }); } };
  const client = new ReadingExtensionClient(runtime);
  await assert.rejects(client.read(), /先点击/); await client.open('https://www.zhihu.com/');
  assert.equal((await client.read()).status, 'ready'); assert.equal(requests.at(-1).token, 'capability');
  runtime.lastError = { message: 'not installed' }; await assert.rejects(client.ping(), /未连接/);
});

test('writing import delivers a clip only to its intended app tab and clears it after save', async () => {
  const f = fixture();
  const token = 'abcdef00-0000-4000-a000-000000000001';
  const target = { ...sender, url: 'http://127.0.0.1:5173/' };
  const clip = { key: 'https://example.com/articles/123', text: 'Selected text', images: [{ url: 'https://example.com/image.jpg' }] };
  await f.api.storage.session.set({ [WRITING_IMPORT_KEY + ':' + token]: { tabId: target.tab.id, expires: 5000, clip } });
  const get = { type: 'HACKSON_WRITING_IMPORT_GET', token };
  assert.equal((await f.send(get, sender)).ok, false);
  assert.equal((await f.send(get, { ...target, tab: { id: 99 } })).ok, false);
  assert.deepEqual((await f.send(get, target)).clip, clip);
  assert.equal((await f.send({ ...get, type: 'HACKSON_WRITING_IMPORT_DONE' }, target)).ok, true);
  assert.equal((await f.send(get, target)).ok, false);
});

test('writing import remembers the current Hackson origin and grants access only there', async () => {
  const f = fixture();
  const origin = 'http://localhost:5175';
  const target = { ...sender, url: origin + '/' };
  assert.equal((await f.send({ type: 'HACKSON_WRITING_APP_READY' }, target)).ok, true);
  assert.equal(f.data[WRITING_APP_KEY], origin);
  const token = 'abcdef00-0000-4000-a000-000000000001';
  const clip = { key: 'https://example.com/article' };
  await f.api.storage.session.set({ [WRITING_IMPORT_KEY + ':' + token]: { tabId: target.tab.id, origin, expires: 5000, clip } });
  const get = { type: 'HACKSON_WRITING_IMPORT_GET', token };
  assert.equal((await f.send(get, { ...target, url: 'http://127.0.0.1:5173/' })).ok, false);
  assert.deepEqual((await f.send(get, target)).clip, clip);
});
