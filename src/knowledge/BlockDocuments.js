import { documentReadingBlocks, fingerprint } from './readingAnchors.js';

const prefix = 'hackson.block-documents.v1:';
const sourceFingerprint = doc => fingerprint(JSON.stringify([doc.title, doc.text, doc.html, doc.images, doc.structuredBlocks]));

export function blockText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map(blockText).join('');
  if (Array.isArray(content?.rows)) return content.rows.map(row => row.cells.map(cell => blockText(cell.content ?? cell)).join(' | ')).join('\n');
  return content?.text ?? blockText(content?.content ?? '');
}

export function flattenBlocks(blocks) {
  return blocks.flatMap(block => [block, ...flattenBlocks(block.children ?? [])]);
}

export function projectBlockDocument(source, blocks) {
  const legacy = new Map((source.structuredBlocks ?? []).map(block => [block.id, block]));
  const structuredBlocks = flattenBlocks(blocks).flatMap(block => {
    const text = blockText(block.content);
    if (!text.trim()) return [];
    const prior = legacy.get(block.id);
    return [{ ...prior, id: block.id, type: block.type, level: block.props?.level, text }];
  });
  return { ...source, text: structuredBlocks.map(block => block.text).join('\n\n'), structuredBlocks, blockDocument: true };
}

function imageBlock(image, index) {
  if (!/^https?:\/\//i.test(image?.url ?? '')) return [];
  return [{ id: 'original-image-' + index, type: 'image', props: {
    url: image.url, name: image.alt || '', caption: image.caption || '',
  } }];
}

export function legacyBlocks(doc, parser) {
  const existing = documentReadingBlocks(doc);
  let blocks;
  if (parser && (doc.html || /\.md$|\.markdown$/i.test(doc.title))) {
    blocks = doc.html ? parser.tryParseHTMLToBlocks(doc.html) : parser.tryParseMarkdownToBlocks(doc.text);
    const matches = new Map();
    for (const item of existing) {
      if (!matches.has(item.text)) matches.set(item.text, []);
      matches.get(item.text).push(item.id);
    }
    for (const block of flattenBlocks(blocks)) {
      const id = matches.get(blockText(block.content))?.shift();
      if (id) block.id = id;
    }
  } else {
    blocks = existing.map(block => {
      if (block.type === 'table' && block.rows?.length && block.rows[0].length &&
          block.rows.every(row => row.length === block.rows[0].length)) {
        return { id: block.id, type: 'table', content: {
          type: 'tableContent',
          rows: block.rows.map(row => ({ cells: row.map(cell => [String(cell)]) })),
        } };
      }
      const type = ['heading', 'page', 'slide'].includes(block.type) ? 'heading' :
        block.type === 'bullet' ? 'bulletListItem' : 'paragraph';
      return { id: block.id, type, content: block.text,
        ...(type === 'heading' && { props: { level: Math.max(1, Math.min(6, block.level || 2)) } }) };
    });
  }
  const originalImages = Array.isArray(doc.images) ? doc.images : [];
  const urls = new Set(flattenBlocks(blocks).filter(block => block.type === 'image').map(block => block.props?.url));
  if (!doc.html && !/\.(md|markdown)$/i.test(doc.title) && originalImages.some(image => Number.isInteger(image?.after))) {
    const positions = Array.from({ length: blocks.length + 1 }, () => []);
    let cursor = 0;
    for (const [index, image] of originalImages.entries()) {
      if (Number.isInteger(image.after)) {
        while (cursor < existing.length && existing[cursor].offset < image.after) cursor++;
        positions[cursor].push(...imageBlock(image, index));
      } else if (!urls.has(image?.url)) positions.at(-1).push(...imageBlock(image, index));
    }
    blocks = [...blocks.flatMap((block, index) => [...positions[index], block]), ...positions.at(-1)];
  } else {
    blocks.push(...originalImages.flatMap((image, index) => urls.has(image?.url) ? [] : imageBlock(image, index)));
  }
  return blocks.length ? blocks : [{ id: 'original-empty', type: 'paragraph', content: '' }];
}

export class BlockDocumentStore {
  constructor(storage) {
    this.storage = storage;
    this.pending = new Map();
  }

  current(id) {
    const value = this.storage.getItem(prefix + id);
    if (!value) return null;
    const record = JSON.parse(value);
    if (record?.version !== 1 || !Array.isArray(record.blocks) || !Number.isInteger(record.revision)) {
      throw new Error('区块文档格式无法读取，已保留原始数据。');
    }
    return record;
  }

  load(doc, createBlocks) {
    if (this.pending.has(doc.id)) return this.pending.get(doc.id);
    const sourceVersion = sourceFingerprint(doc);
    let disk;
    let readError;
    try { disk = this.current(doc.id); }
    catch (error) { readError = error; }
    if (disk && (disk.revision > 0 || disk.sourceVersion === sourceVersion)) {
      return { record: disk, expected: disk.stamp, dirty: false };
    }
    const original = disk?.original ?? {
      id: doc.id, title: doc.title, text: doc.text, sourceUrl: doc.sourceUrl, documentType: doc.documentType,
      html: doc.html, images: doc.images, structuredBlocks: doc.structuredBlocks,
    };
    const record = { version: 1, revision: 0, stamp: crypto.randomUUID(), original, sourceVersion, blocks: createBlocks() };
    const state = { record, expected: disk?.stamp, dirty: false, error: readError?.message };
    if (!readError) {
      try {
        this.storage.setItem(prefix + doc.id, JSON.stringify(record));
        state.expected = record.stamp;
      } catch { state.error = '未能保存原文快照。请检查浏览器存储空间。'; }
    }
    return state;
  }

  save(id, state) {
    try {
      const disk = this.current(id);
      if (disk?.stamp !== state.expected) throw new Error('另一标签页已保存更新。本页修改暂留，请先导出再重新打开。');
      const record = { ...state.record, stamp: crypto.randomUUID(), revision: (disk?.revision ?? 0) + 1 };
      this.storage.setItem(prefix + id, JSON.stringify(record));
      Object.assign(state, { record, expected: record.stamp, dirty: false, error: undefined });
      this.pending.delete(id);
      return true;
    } catch (error) {
      state.error = error.name === 'QuotaExceededError' ? '浏览器存储空间不足，修改暂留在本页。' : error.message || '保存失败。';
      this.pending.set(id, state);
      return false;
    }
  }

  workingCopy(doc) {
    if (!doc) return null;
    try {
      const pending = this.pending.get(doc.id)?.record;
      const record = pending ?? this.current(doc.id);
      return record && (record.revision || pending || record.sourceVersion === sourceFingerprint(doc)) ? record : null;
    } catch { return null; }
  }

  project(doc) {
    const record = this.workingCopy(doc);
    return record ? projectBlockDocument(doc, record.blocks) : doc;
  }
}
