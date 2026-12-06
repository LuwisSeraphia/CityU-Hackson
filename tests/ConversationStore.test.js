import test from 'node:test';
import assert from 'node:assert/strict';
import { ConversationStore } from '../src/state/ConversationStore.js';
const memory = () => {
  const values = new Map();
  return { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) };
};

test('new sessions preserve independent messages, agent identity and drafts across reloads', () => {
  const storage = memory();
  const store = new ConversationStore(storage);
  const first = store.create('browser');
  store.append('整理网页资料', { id: 'browser' });
  const second = store.create('file');
  second.draft = '下一项文件任务'; store.save();
  store.append('整理目录', { id: 'file' });
  second.draft = '补充要求'; store.save();
  assert.equal(store.sessions.length, 2);
  assert.equal(first.messages[1].agentId, 'browser');
  const restored = new ConversationStore(storage);
  assert.ok(restored.select(first.id));
  assert.equal(restored.active.title, '整理网页资料');
  assert.equal(restored.active.messages[0].text, '整理网页资料');
  restored.select(second.id);
  assert.equal(restored.active.draft, '补充要求');
  assert.equal(restored.active.messages[1].agentId, 'file');
});

test('history hides empty sessions across reload and sync, while keeping drafts and sent messages accessible', () => {
  const storage = memory();
  const store = new ConversationStore(storage);
  store.create();
  const draft = store.create();
  draft.draft = '  ';
  store.upsertRemote({ id: 'remote', title: '新对话', messages: [] });
  assert.deepEqual(store.history, []);
  assert.deepEqual(new ConversationStore(storage).history, []);
  draft.draft = '接着读';
  store.save();
  assert.deepEqual(new ConversationStore(storage).history.map(s => s.id), [draft.id]);
  draft.draft = '';
  assert.deepEqual(store.history, []);
  const remote = store.upsertRemote({ id: 'remote', title: '文章要点', messages: [{ role: 'user', text: '文章要点' }] });
  assert.deepEqual(store.history, [remote]);
});

test('missing sessions and unavailable storage do not discard in-memory conversations', () => {
  const store = new ConversationStore({ getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
  const session = store.create();
  assert.equal(store.select('unknown'), false);
  assert.equal(store.active.id, session.id);
  assert.equal(store.append(' ', { id: 'browser' }), false);
  assert.ok(store.append('hello', { id: 'browser' }));
  assert.equal(store.active.messages.length, 2);
  assert.equal(store.storageFailed, true);
});

test('pending memory receipts stay out of synced and cached chat history', () => {
  const storage = memory();
  const text = '原始记录已收到，正在整理记忆。';
  const messages = [{ role: 'user', text }, { role: 'assistant', text: '正常回答' },
    { role: 'assistant', text, receipt: { kind: 'pending' } }];
  const session = { id: 'chat', title: '对话', messages };
  storage.setItem('office-conversations-v1', JSON.stringify([session]));
  const store = new ConversationStore(storage);
  assert.deepEqual(store.sessions[0].messages, messages.slice(0, 2));
  assert.deepEqual(store.upsertRemote(session).messages.map(m => m.text), [text, '正常回答']);
});


test('switching between the three partners retains the shared thread and prior reply identity', () => {
  const storage = memory();
  const store = new ConversationStore(storage);
  const shared = store.openShared('browser');
  shared.draft = '保留这个草稿';
  store.upsertRemote({ id: 'backend-thread', messages: [{ id: 'reply-1', role: 'assistant', text: '一号回答' }] }, 'browser', shared.id);
  assert.equal(store.openShared('computer').id, shared.id);
  assert.equal(store.openShared('file').backendId, 'backend-thread');
  store.upsertRemote({ id: 'backend-thread', messages: [
    { id: 'reply-1', role: 'assistant', text: '一号回答' },
    { id: 'reply-2', role: 'assistant', text: '三号回答' },
  ] }, 'file');
  const reopened = new ConversationStore(storage);
  assert.equal(reopened.openShared().id, shared.id);
  assert.equal(reopened.active.draft, '保留这个草稿');
  assert.deepEqual(reopened.active.messages.map(message => message.agentId), ['browser', 'file']);
  assert.equal(reopened.sessions.length, 1);
});
