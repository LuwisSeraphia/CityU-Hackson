import { recallMemoryPassages } from '../src/knowledge/ReadingMemoryContext.js';
import { prepareReadingFocus } from '../src/knowledge/ReadingFocus.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ReadingMemoryStore } from '../src/knowledge/ReadingMemoryStore.js';
import { buildReconnectionExcerpt } from '../src/knowledge/ReadingReconnection.js';
import { sectionAtParagraph, sectionRange } from '../src/knowledge/ArticleStructureView.js';
import { readCharactersAtCheckpoint } from '../src/knowledge/ReadingRecallView.js';
import { pdfReadingPage } from '../src/knowledge/PdfReadingView.js';
import { documentReadingBlocks, fingerprint, readingParagraphs, readingPositionLabel, restoreAnchor, structureLocations } from '../src/knowledge/readingAnchors.js';

const text = '开头 😀\r\n\r\n第二段\n单换行\n \n结尾';
const paragraphs = readingParagraphs(text);
const checkpoint = {
  version: fingerprint(text), offset: text.indexOf('第二段'), quote: '第二段\n单换行',
  fraction: 0.4, progress: 0.5,
};

test('web article blocks preserve offsets and restore earlier reading location', () => {
  const doc = { text: '  同一段 😀\r\n关键词\n\n 同一段 😀  ' };
  const blocks = documentReadingBlocks(doc);
  assert.deepEqual(blocks.map(block => block.text), ['同一段 😀', '关键词', '同一段 😀']);
  assert.deepEqual(blocks.map(block => doc.text.slice(block.offset, block.offset + block.text.length)), blocks.map(block => block.text));
  assert.equal(new Set(blocks.map(block => block.id)).size, 3);
  assert.equal(documentReadingBlocks({ text: '新开头\n' + doc.text })[2].id, blocks[1].id);
  const old = { version: fingerprint(doc.text), offset: doc.text.indexOf('关键词'), fraction: .2 };
  assert.equal(restoreAnchor(blocks, old, old.version, doc.text.length).index, 1);
});

test('original page adapters restore visual PDF and slide checkpoints and migrate older anchors', () => {
  const doc = { fileHash: 'original', text: 'Page one\n\nPage two', structuredBlocks: [
    { id: 'p1', type: 'paragraph', page: 1, text: 'Page one' },
    { id: 'p2', type: 'paragraph', page: 2, text: 'Page two' },
  ] };
  assert.deepEqual(pdfReadingPage(doc, { contentHash: 'original', pageNumber: 2, pageOffsetRatio: .4 }),
    { page: 2, ratio: .4, approximate: false });
  assert.deepEqual(pdfReadingPage(doc, { contentHash: 'original', slideNumber: 2, pageOffsetRatio: .2 }),
    { page: 2, ratio: .2, approximate: false });
  assert.deepEqual(pdfReadingPage(doc, { ...checkpoint, version: fingerprint(doc.text), offset: 10 }),
    { page: 2, ratio: 0, approximate: true });
});

test('recall section matching uses inclusive paragraph boundaries', () => {
  const sections = [{ id: 'a', start: 0, end: 2 }, { id: 'b', start: 3, end: 6 }];
  assert.equal(sectionAtParagraph(sections, 2).id, 'a');
  assert.equal(sectionAtParagraph(sections, 3).id, 'b');
  assert.equal(sectionAtParagraph(sections, 7), undefined);
});

test('structured reading anchors retain source block, page and exact text offsets', () => {
  const doc = {
    text: 'First block\n\nSecond block\n\nExtra line',
    structuredBlocks: [
      { id: 'page-1', type: 'page', page: 1, text: '' },
      { id: 'text-1', type: 'paragraph', page: 1, text: 'First block' },
      { id: 'page-2', type: 'page', page: 2, text: '' },
      { id: 'text-2', type: 'paragraph', page: 2, text: 'Second block\n\nExtra line' },
    ],
  };
  const blocks = documentReadingBlocks(doc);
  assert.deepEqual(blocks.map(block => block.id), ['text-1', 'text-2']);
  assert.equal(doc.text.slice(blocks[1].offset), blocks[1].text);
  assert.equal(readingPositionLabel(blocks[1], 1), '第 2 页 · 文本块 1');
  const version = fingerprint(doc.text);
  const saved = { ...checkpoint, version, blockId: 'text-2', offset: 0 };
  assert.deepEqual(restoreAnchor(blocks, saved, version, doc.text.length),
    { index: 1, fraction: saved.fraction, approximate: false });
  const legacy = { ...saved, blockId: undefined, offset: doc.text.indexOf('Extra line') };
  assert.equal(restoreAnchor(blocks, legacy, version, doc.text.length).index, 1);
  assert.equal(restoreAnchor(blocks, legacy, version, doc.text.length).approximate, true);
});

test('document analysis hints and section labels use the same original structure', () => {
  const doc = { documentType: 'docx', structuredBlocks: [
    { id: 'a', type: 'heading', level: 1, text: 'Parent' },
    { id: 'b', type: 'heading', level: 2, text: 'Child' },
    { id: 'c', type: 'paragraph', text: 'Details' },
  ] };
  const blocks = documentReadingBlocks(doc);
  assert.deepEqual(structureLocations(doc, blocks), {
    documentType: 'docx', locations: [{ id: 'a', headingLevel: 1 }, { id: 'b', headingLevel: 2 }, { id: 'c' }],
  });
  assert.match(readingPositionLabel(blocks[2], 2), /Parent › Child/);
  assert.equal(sectionRange({ start: 1, end: 2 }, blocks), 'Parent › Child · 第 2–3 块');
  assert.equal(sectionRange({ start: 0, end: 1 }, [{ page: 3 }, { page: 5 }]), '第 3–5 页');
  assert.equal(sectionRange({ start: 0, end: 0 }, [{ slide: 2 }]), '第 2 张幻灯片');
});

test('quiz checkpoint measures only the confirmed prefix in server code points', () => {
  const paragraph = { offset: 12, text: '读😀完后还有内容' };
  assert.equal(readCharactersAtCheckpoint(paragraph, { offset: 12, readEnd: 16 }), 3);
  assert.equal(readCharactersAtCheckpoint(paragraph, { offset: 12, readEnd: 14 }), 1);
  assert.equal(readCharactersAtCheckpoint(paragraph, { offset: 12 }), 0);
  assert.equal(readCharactersAtCheckpoint(paragraph, { offset: 12, readEnd: 999 }), 0);
});

test('AI input uses only the bounded read prefix and rejects stale checkpoints', () => {
  const article = '始'.repeat(4500) + '已读后半段' + '未读结尾';
  const version = fingerprint(article);
  const readEnd = article.indexOf('未读结尾');
  const excerpt = buildReconnectionExcerpt(article, { version, offset: 4500, readEnd }, version);
  assert.equal(excerpt.length, 4000);
  assert.ok(excerpt.endsWith('已读后半段'));
  assert.ok(!excerpt.includes('未读结尾'));
  assert.equal(buildReconnectionExcerpt(article, { version, offset: 0 }, version), '');
  assert.equal(buildReconnectionExcerpt(article, { version, offset: 4500 }, version), '始'.repeat(4000));
  assert.equal(buildReconnectionExcerpt(article, { version, readEnd }, 'updated'), '');
});

test('keeps source offsets and restores the saved position', () => {
  assert.deepEqual(paragraphs.map(p => p.text), ['开头 😀', '第二段\n单换行', '结尾']);
  assert.deepEqual(restoreAnchor(paragraphs, checkpoint, fingerprint(text), text.length),
    { index: 1, fraction: 0.4, approximate: false });
  assert.deepEqual(readingParagraphs(' \r\n'), []);
});

test('locates an unchanged passage in edited text and falls back when it is removed', () => {
  const edited = '新增段落\n\n' + text;
  assert.deepEqual(restoreAnchor(readingParagraphs(edited), checkpoint, fingerprint(edited), edited.length),
    { index: 2, fraction: 0.4, approximate: true });
  const replacement = '全新正文';
  assert.deepEqual(restoreAnchor(readingParagraphs(replacement), checkpoint, fingerprint(replacement), replacement.length),
    { index: 0, fraction: 0, approximate: true });
});

test('checkpoints survive reload, remain scoped to the document, and can be removed', () => {
  const data = new Map();
  const storage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key),
  };
  assert.equal(new ReadingMemoryStore(storage).saveCheckpoint('one', checkpoint), true);
  const restored = new ReadingMemoryStore(storage);
  assert.deepEqual(restored.get('one'), checkpoint);
  assert.equal(restored.get('two'), null);
  assert.equal(restored.remove('one'), true);
  assert.equal(new ReadingMemoryStore(storage).get('one'), null);
});

test('falls back to memory when writes fail and tolerates damaged storage', () => {
  const storage = {
    getItem: () => '{',
    setItem: () => { throw new Error('Quota exceeded'); },
    removeItem: () => { throw new Error('Storage unavailable'); },
  };
  const store = new ReadingMemoryStore(storage);
  assert.equal(store.get('one'), null);
  assert.equal(store.saveCheckpoint('one', checkpoint), false);
  assert.deepEqual(store.get('one'), checkpoint);
  assert.equal(store.remove('one'), false);
  assert.equal(store.get('one'), null);
});

test('inline annotations persist independently per article and are removed with it', () => {
  const records = new Map();
  const storage = {
    getItem: key => records.get(key),
    setItem: (key, value) => records.set(key, value),
    removeItem: key => records.delete(key),
  };
  const store = new ReadingMemoryStore(storage);
  const annotation = { id: 'a', note: 'Comment', parts: [
    { blockId: 'paragraph-1', start: 1, end: 4, quote: 'one' },
    { blockId: 'paragraph-2', start: 0, end: 3, quote: 'two' },
  ] };
  assert.equal(store.saveAnnotations('article-one', [annotation]), true);
  const reopened = new ReadingMemoryStore(storage);
  assert.deepEqual(reopened.getAnnotations('article-one'), [annotation]);
  assert.deepEqual(reopened.getAnnotations('article-two'), []);
  assert.equal(reopened.remove('article-one'), true);
  assert.deepEqual(store.getAnnotations('article-one'), []);
});

test('notes survive reopening and stay independent from checkpoint writes', () => {
  const data = new Map();
  const storage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key),
  };
  const reader = new ReadingMemoryStore(storage);
  const otherView = new ReadingMemoryStore(storage);
  reader.saveNote('one', '  Why does this happen?  ');
  otherView.saveCheckpoint('one', checkpoint);
  assert.equal(otherView.getNote('one'), 'Why does this happen?');
  assert.equal(otherView.getNote('two'), '');
  reader.saveNote('one', '   ');
  assert.equal(otherView.getNote('one'), '');
  assert.deepEqual(otherView.get('one'), checkpoint);
  reader.saveNote('one', 'a'.repeat(1100));
  assert.equal(otherView.getNote('one').length, 1000);
  assert.equal(reader.remove('one'), true);
  assert.equal(otherView.getNote('one'), '');
  assert.equal(otherView.get('one'), null);
});

test('keeps unsaved notes in memory if browser storage is full', () => {
  const store = new ReadingMemoryStore({
    getItem: () => 'older note',
    setItem: () => { throw new Error('Quota exceeded'); },
    removeItem: () => { throw new Error('Storage unavailable'); },
  });
  assert.equal(store.saveNote('one', 'new note'), false);
  assert.equal(store.getNote('one'), 'new note');
  assert.equal(store.saveNote('one', ''), false);
  assert.equal(store.getNote('one'), '');
});

test('homepage reminder selects the latest unfinished article with a valid checkpoint', () => {
  const records = new Map();
  const storage = {
    getItem: key => records.get(key) ?? null,
    setItem: (key, value) => records.set(key, value),
  };
  const store = new ReadingMemoryStore(storage);
  const documents = ['old', 'latest', 'finished', 'bookmark', 'undated', 'invalid'].map(id => ({
    id, text: id === 'bookmark' ? '' : text,
  }));
  store.saveCheckpoint('old', { ...checkpoint, savedAt: 10 });
  store.saveCheckpoint('latest', { ...checkpoint, savedAt: 20 });
  store.saveCheckpoint('finished', { ...checkpoint, savedAt: 30, finished: true });
  store.saveCheckpoint('bookmark', { ...checkpoint, savedAt: 40 });
  store.saveCheckpoint('undated', checkpoint);
  store.saveCheckpoint('invalid', { ...checkpoint, savedAt: 60, offset: -1 });
  assert.equal(new ReadingMemoryStore(storage).latestUnfinished(documents).doc.id, 'latest');
  assert.equal(store.latestUnfinished(documents.slice(2)), null);
});

test('reopening checks the selected document, including slides with only a visual position', () => {
  const records = new Map();
  const store = new ReadingMemoryStore({
    getItem: key => records.get(key),
    setItem: (key, value) => records.set(key, value),
  });
  const article = { id: 'article', text };
  const presentation = { id: 'slides', text: '', documentType: 'pptx' };
  const saved = { ...checkpoint, savedAt: 10 };
  store.saveCheckpoint(article.id, saved);
  store.saveCheckpoint(presentation.id, { ...saved, slideNumber: 2, savedAt: 20 });
  assert.equal(store.latestUnfinished([article, presentation]).doc, presentation);
  assert.deepEqual(store.unfinished(article), { doc: article, checkpoint: saved });
  assert.equal(store.unfinished(presentation).checkpoint.slideNumber, 2);
  store.saveCheckpoint(article.id, { ...saved, finished: true });
  assert.equal(store.unfinished(article), null);
});

test('选句按版本定位，重复句在新版中必须重新选择', async () => {
  const doc = { id: 'a', title: '同名', text: '开头。\n\n重复。重复。\n\n未读结局。' };
  const scope = { origin: 'browser', document_id: 'a', version: 'old', quote: '重复', intent: 'explain' };
  const knowledge = { documents: [doc] };
  await assert.rejects(prepareReadingFocus(scope, '解释', knowledge), e => e.choices.length === 2);
  const offset = doc.text.lastIndexOf(scope.quote);
  const exact = await prepareReadingFocus({ ...scope, version: fingerprint(doc.text), offset }, '解释', knowledge);
  const selected = exact.passages[0];
  assert.equal(selected.offset + selected.quote_offset, offset);
  assert.ok(!selected.text.includes('未读结局'));
  const resume = await prepareReadingFocus({ ...scope, version: exact.version, offset, intent: 'resume',
    checkpoint: { version: exact.version, offset, readEnd: offset } }, '继续', knowledge);
  assert.equal(resume.passages[0].text, doc.text.slice(0, offset));
});

test('改问全文时使用结构分析，保留末节及原文位置', async t => {
  const blocks = ['甲'.repeat(2200), '乙'.repeat(2200), '丙'.repeat(2200)];
  const doc = { id: 'long', title: '长篇', text: blocks.join('\n\n') };
  const version = fingerprint(doc.text);
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/api/knowledge/article-structure');
    assert.deepEqual(JSON.parse(options.body).paragraphs, blocks);
    return { ok: true, json: async () => ({ documentId: doc.id, version, sections: blocks.map((_, i) =>
      ({ start: i, end: i, title: '第' + (i + 1) + '节', summary: '章节概括' })) }) };
  });
  const focus = await prepareReadingFocus({ origin: 'browser', document_id: doc.id, version,
    intent: 'explain', quote: '甲' }, '请总结全文', { documents: [doc] });
  assert.equal(focus.intent, 'overview');
  assert.equal(focus.passages.length, 3);
  assert.equal(focus.passages[2].offset, doc.text.indexOf('丙'));
  assert.equal(focus.passages[2].summary, '章节概括');
});

test('reading-map recall prioritizes bookmarks and ignores deleted or later blocks', () => {
  const blocks = documentReadingBlocks({
    structuredBlocks: Array.from({ length: 9 }, (_, index) => ({ id: String(index), type: 'paragraph', text: '段落 ' + index })),
  });
  const state = { seen: ['2', '3', '4', '5', '8'], bookmarks: [{ id: '0' }, { id: '7' }, { id: 'deleted' }] };
  const notes = [{ note: '自定义阅读批注', parts: [{ blockId: '1' }] }];
  const passages = recallMemoryPassages(blocks, '6', state, notes, [{ blockId: '3', title: '已有阅读重点' }]);
  assert.deepEqual(passages.map(item => item.text), ['段落 0', '段落 1', '段落 3', '段落 5', '段落 6']);
  assert.equal(passages[1].summary, '自定义阅读批注');
  assert.throws(() => recallMemoryPassages(blocks, 'deleted', state), /已删除/);
});

test('reading-map bookmarks survive closing and are scoped to their document', () => {
  const data = new Map();
  const storage = { setItem: (key, value) => data.set(key, value), getItem: key => data.get(key), removeItem: key => data.delete(key) };
  const map = { seen: ['block-a', 'block-b'], bookmarks: [{ id: 'block-a', quote: '第一段' }] };
  assert.equal(new ReadingMemoryStore(storage).saveMap('article-a', map), true);
  const reopened = new ReadingMemoryStore(storage);
  assert.deepEqual(reopened.getMap('article-a'), map);
  assert.deepEqual(reopened.getMap('article-b'), { seen: [], bookmarks: [] });
  reopened.remove('article-a');
  assert.deepEqual(reopened.getMap('article-a'), { seen: [], bookmarks: [] });
});
