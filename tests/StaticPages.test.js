import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Script } from 'node:vm';
import { AgentClient } from '../scripts/pages/StaticAgentClient.js';
import { ChatController } from '../src/state/ChatController.js';
import { ConversationStore } from '../src/state/ConversationStore.js';

test('static chat preserves context, history, idempotency, cancellation and retry', async () => {
  const memory = new Map();
  const storage = { getItem: key => memory.get(key), setItem: (key, value) => memory.set(key, value) };
  const client = new AgentClient(storage);
  const conversations = new ConversationStore(storage);
  const session = conversations.create();
  const controller = new ChatController(conversations, { client });
  await controller.send('检索笔记', { context: '原文：取书后返回工位。' });
  assert.equal(controller.error, '');
  assert.equal(session.messages.length, 2);
  assert.match(session.messages[1].text, /非 AI 回答/);
  const source = await client.evidence(session.messages[1].citations[0]);
  assert.match(source.text, /取书后返回工位/);
  const restored = new AgentClient(storage);
  assert.equal((await restored.conversation(session.backendId)).messages.length, 2);

  const request = { conversation_id: session.backendId, request_id: 'cancel-test', text: '取消测试' };
  const first = await client.start(request);
  assert.deepEqual(await client.start(request), first);
  await client.cancel(first.run_id);
  assert.equal((await client.watch(first.run_id, () => {})).status, 'CANCELLED');
  await controller.activate(session);
  const cancelled = session.messages.at(-1);
  assert.equal(cancelled.answer.retryText, '取消测试');
  await controller.send(cancelled.answer.retryText, { retryMessageId: cancelled.id });
  assert.equal(controller.error, '');
  assert.match(session.messages.at(-1).text, /静态演示/);
  assert.equal(session.pendingRunId, undefined);
});

test('both exported HTML pages contain valid embedded scripts and no backend requests', async () => {
  for (const filename of ['index.html', 'preview.html']) {
    const html = await readFile(new URL('../github-pages/' + filename, import.meta.url), 'utf8');
    assert.doesNotMatch(html, /<script[^>]+src=/);
    assert.doesNotMatch(html, /\/api\/(?:v1|knowledge|zhihu|news)/);
    assert.match(html, /<style>/);
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    // The app includes a randomUUID compatibility shim before its bundle.
    assert.equal(scripts.length, filename === 'index.html' ? 2 : 1);
    if (filename === 'index.html') assert.match(scripts[0][1], /crypto.randomUUID/);
    for (const [, source] of scripts) new Script(source, { filename });
  }
});
