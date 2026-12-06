import test from 'node:test';
import assert from 'node:assert/strict';
import { BlockDocumentStore, legacyBlocks, projectBlockDocument } from '../src/knowledge/BlockDocuments.js';
import { documentReadingBlocks, restoreAnchor } from '../src/knowledge/readingAnchors.js';

const doc = {
  id: 'imported', title: 'Old article', text: 'First paragraph\n\nSecond paragraph',
  sourceUrl: 'https://example.com/article', images: [{ url: 'https://example.com/photo.jpg', caption: 'Photo' }],
};
const memoryStorage = () => {
  const data = new Map();
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
};
test('migration keeps original content, source, image and existing paragraph identity', () => {
  const store = new BlockDocumentStore(memoryStorage());
  const state = store.load(doc, () => legacyBlocks(doc));
  const firstId = state.record.blocks[0].id;
  assert.equal(firstId, documentReadingBlocks(doc)[0].id);
  assert.equal(state.record.original.sourceUrl, doc.sourceUrl);
  assert.equal(state.record.blocks[2].props.url, doc.images[0].url);
  state.record.blocks[0].content = 'Edited paragraph';
  state.dirty = true;
  assert.equal(store.save(doc.id, state), true);
  assert.equal(store.current(doc.id).original.text, doc.text);
  assert.equal(store.project(doc).text, 'Edited paragraph\n\nSecond paragraph');
  assert.equal(store.project(doc).id, doc.id);
});
test('stale work survives in memory and cannot replace a newer saved revision', () => {
  const storage = memoryStorage(), first = new BlockDocumentStore(storage), second = new BlockDocumentStore(storage);
  const a = first.load(doc, () => legacyBlocks(doc));
  const b = second.load(doc, () => legacyBlocks(doc));
  a.record.blocks[0].content = 'Newer saved content';
  b.record.blocks[0].content = 'Unsaved other tab';
  assert.equal(first.save(doc.id, a), true);
  assert.equal(second.save(doc.id, b), false);
  assert.equal(second.current(doc.id).blocks[0].content, 'Newer saved content');
  assert.equal(second.load(doc, () => []).record.blocks[0].content, 'Unsaved other tab');
});
test('reading position follows the block when it moves and its text changes', () => {
  const blocks = legacyBlocks(doc);
  const id = blocks[0].id;
  blocks[0].content = 'Different wording';
  const projection = projectBlockDocument(doc, [blocks[1], blocks[0]]);
  const location = restoreAnchor(documentReadingBlocks(projection), {
    blockId: id, version: 'old', offset: 0, progress: 0, fraction: 0.25, quote: 'First paragraph',
  }, 'new', projection.text.length);
  assert.deepEqual(location, { index: 1, fraction: 0.25, approximate: false });
});
