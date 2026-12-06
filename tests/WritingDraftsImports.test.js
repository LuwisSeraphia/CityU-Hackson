import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWritingDesk, saveWritingDesk } from '../src/knowledge/WritingDeskState.js';
import { WritingDrafts } from '../src/knowledge/WritingDrafts.js';

test('an open writing desk receives a new extension draft stored by another tab', () => {
  const state = new Map();
  const storage = { getItem: key => state.get(key), setItem: (key, value) => state.set(key, value) };
  const current = new WritingDrafts(storage);
  const other = new WritingDrafts(storage);
  const original = { id: 'summary-id', sourceUrl: 'https://example.com/article', extensionImportToken: 'clip-id' };
  other.save({ title: 'Imported', text: 'Web article text' }, original);
  const [[key, newValue]] = state;
  const event = { key, newValue, storageArea: storage };
  assert.equal(current.receiveImport(event).id, 'summary-id');
  assert.equal(current.entries.get('summary-id').text, 'Web article text');
  assert.equal(current.receiveImport(event), null);
});

test('writing desk restores the selected article and closed tabs after reload', () => {
  const state = new Map();
  const storage = { getItem: key => state.get(key), setItem: (key, value) => state.set(key, value) };
  saveWritingDesk(storage, 'imported-article', new Set(['closed-summary']));
  assert.deepEqual(loadWritingDesk(storage), {
    readingId: 'imported-article',
    closedReaderTabs: new Set(['closed-summary']),
  });
});
