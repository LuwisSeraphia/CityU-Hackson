import { documentReadingBlocks, fingerprint, readingPositionLabel, structureLocations } from './readingAnchors.js';
import { recallMemoryPassages } from './ReadingMemoryContext.js';
import { buildReconnectionExcerpt } from './ReadingReconnection.js';

export function focusFromEntry({ doc, marked, selection, checkpoint }) {
  return {
    origin: 'browser', document_id: doc.id, title: doc.title,
    version: selection?.version || checkpoint?.version || fingerprint(doc.text),
    intent: marked ? 'explain' : checkpoint ? 'resume' : 'overview',
    quote: marked ? selection.quote : checkpoint?.quote || '',
    offset: marked ? selection.anchor?.offset ?? selection.offset : checkpoint?.offset,
    blockId: selection?.anchor?.block_id ?? selection?.blockId ?? checkpoint?.blockId,
    checkpoint: checkpoint || undefined,
  };
}

export async function focusDocument(focus, knowledge) {
  const source = knowledge.resolveReadingDraft?.(focus.document_id) ?? knowledge.documents.find(item => item.id === focus.document_id);
  const doc = knowledge.blockDocuments?.project(source) ?? source;
  if (!doc) throw new Error('文章已移除，请重新选段或移除原文标签。');
  return { ...doc, version: fingerprint(doc.text) };
}

function locate(doc, focus) {
  const quote = focus.quote;
  if (!quote) throw new Error('这个阅读位置还没有可定位的文字，请选择梳理全文。');
  const blocks = documentReadingBlocks(doc);
  const known = blocks.find((block, i) => String(block.id ?? i) === String(focus.blockId));
  if (doc.version === focus.version && Number.isInteger(focus.offset) &&
      doc.text.startsWith(quote, focus.offset)) return focus.offset;
  if (known && (doc.blockDocument || doc.version === focus.version) && known.text.includes(quote) &&
      known.text.indexOf(quote) === known.text.lastIndexOf(quote)) return known.offset + known.text.indexOf(quote);
  const index = doc.text.indexOf(quote);
  if (index < 0) throw new Error('新版原文中未找到这句，请重新选段。');
  if (index !== doc.text.lastIndexOf(quote)) {
    const choices = [];
    for (let at = index; at >= 0; at = doc.text.indexOf(quote, at + quote.length)) {
      choices.push({ offset: at, version: doc.version, label: doc.text.slice(Math.max(0, at - 14), at + quote.length + 16) });
      if (choices.length >= 20) break;
    }
    throw Object.assign(new Error('原文有多处相同文字，请在原文标签下选择位置。'), { choices });
  }
  return index;
}

export async function prepareReadingFocus(focus, question, knowledge, memory, highlights) {
  const doc = await focusDocument(focus, knowledge);
  if (!doc.text?.trim()) throw new Error('这篇资料尚未保存正文，请移除标签或重新收藏原文。');
  const blocks = documentReadingBlocks(doc);
  const intent = /(?:总结|概括|梳理|分析)(?:这篇文章的?)?(?:全文|整篇)|全文(?:总结|概要|主旨)/.test(question) ? 'overview' : focus.intent;
  const passages = [];
  const add = (offset, text, quote, label, summary = '', quote_offset = text.indexOf(quote)) => passages.push({ offset, text, quote, quote_offset, label, summary });
  if (intent === 'memory') {
    passages.push(...recallMemoryPassages(blocks, focus.blockId, memory?.getMap(doc.id),
      memory?.getAnnotations(doc.id), highlights?.records(doc.id).entries));
    return { origin: focus.origin, document_id: doc.id, version: doc.version, title: doc.title, intent: 'resume', passages };
  }
  if (intent === 'overview' && doc.text.length > 6000) {
    const response = await fetch('/api/knowledge/article-structure', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ documentId: doc.id, version: fingerprint(doc.text), title: doc.title,
        paragraphs: blocks.map(b => b.text), ...structureLocations(doc, blocks) }),
      signal: AbortSignal.timeout(900000),
    });
    if (!response.ok) throw new Error('全文结构分析暂不可用，请重新发送或选择较短的段落。');
    const result = await response.json();
    if (result.documentId !== doc.id || result.version !== fingerprint(doc.text) || !result.sections?.length)
      throw new Error('全文分析与当前文章版本不符，请重新发送。');
    for (const section of result.sections) {
      const b = blocks[section.start], text = b.text.slice(0, 950);
      add(b.offset, text, text.slice(0, 80), section.title, section.summary);
    }
  } else if (intent === 'overview') {
    add(0, doc.text, blocks[0].text.slice(0, 80), '全文');
  } else {
    const at = locate(doc, focus);
    const i = blocks.findIndex(b => at >= b.offset && at < b.offset + b.text.length);
    if (i < 0) throw new Error('段落位置已变化，请重新选段。');
    if (intent === 'resume') {
      const checkpoint = focus.checkpoint;
      const version = fingerprint(doc.text);
      const end = checkpoint.version === version ? checkpoint.readEnd ?? at : at;
      const excerpt = buildReconnectionExcerpt(doc.text, { ...checkpoint, version, readEnd: end }, version);
      if (!excerpt) throw new Error('这个位置之前还没有已读正文，请先阅读一段或改为总结全文。');
      const offset = doc.text.lastIndexOf(excerpt, end - excerpt.length);
      add(offset, excerpt, excerpt.slice(-80), '上次读到 · ' + readingPositionLabel(blocks[i], i), '', Math.max(0, excerpt.length - 80));
    } else {
      const start = Math.max(blocks[Math.max(0, i - 1)].offset, at - 900);
      const end = Math.max(at + focus.quote.length, Math.min(blocks[i].offset + blocks[i].text.length, at + focus.quote.length + 800));
      add(start, doc.text.slice(start, end), focus.quote, readingPositionLabel(blocks[i], i), '', at - start);
    }
  }
  return { origin: focus.origin, document_id: doc.id, version: doc.version, title: doc.title, intent, passages };
}
