import { blockText, flattenBlocks, projectBlockDocument } from './BlockDocuments.js';

export function formatProvenance(provenance) {
  if (!provenance) return '';
  const sources = (provenance.sources ?? []).map(item => item.title || item.url).filter(Boolean);
  const time = provenance.generatedAt ? new Date(provenance.generatedAt).toLocaleString('zh-CN') : '';
  return [
    provenance.avatarName && `分身：${provenance.avatarName}`,
    sources.length && `来源：${sources.join('、')}`,
    provenance.runId && `执行 ID：${provenance.runId.slice(0, 12)}`,
    time && `生成时间：${time}`,
  ].filter(Boolean).join(' · ');
}

export function extractMarkdownTitle(markdown, fallback = '工作流生成文档') {
  const match = String(markdown ?? '').match(/^\s*#\s+(.+?)\s*$/m);
  return (match?.[1] || fallback).replace(/[*_`]/g, '').trim().slice(0, 120);
}

/**
 * Convert Markdown to BlockNote Block JSON using the official BlockNote API.
 * Uses dynamic import so pure Node unit tests can inject a parser or use fallback.
 */
export async function markdownToBlockJSON(markdown, customParser) {
  if (typeof customParser === 'function') {
    const blocks = await customParser(markdown);
    if (Array.isArray(blocks) && blocks.length) return blocks;
  }
  const { parseMarkdownToBlocks } = await import('./BlockNoteEditorView.js');
  return parseMarkdownToBlocks(markdown);
}

export function createWorkflowDeskService({
  panel,
  writingDrafts,
  blockDocuments,
  readingMemory,
  readingHighlights,
  markdownParser,
  onPendingChange,
}) {
  const pendingDeliveries = new Map();

  function listDocuments() {
    return panel.readerDocuments().map(doc => ({
      id: doc.id,
      title: doc.title,
      category: doc.category,
      updatedAt: doc.updatedAt,
    }));
  }

  function getDocument(id) {
    const source = panel.readerDocument(id);
    if (!source) return null;
    return blockDocuments?.project(source) ?? source;
  }

  function getHighlightsText(docId) {
    const parts = [];
    const highlights = readingHighlights?.list?.(docId) ?? [];
    for (const item of highlights) {
      if (item.quote) parts.push(`- [高亮] ${item.quote}`);
    }
    const annotations = readingMemory?.getAnnotations?.(docId) ?? [];
    for (const item of annotations) {
      const quote = item.parts?.map(part => part.quote).filter(Boolean).join(' ');
      parts.push(`- [批注] ${item.note || ''}${quote ? `（原文：${quote}）` : ''}`);
    }
    const explanations = readingMemory?.getExplanations?.(docId) ?? [];
    for (const item of explanations) {
      if (item.note) parts.push(`- [AI 批注] ${item.note}`);
    }
    return parts.join('\n');
  }

  async function deliver({ mode = 'create', markdown, title, documentId, provenance }) {
    const cleanMarkdown = String(markdown ?? '').trim();
    if (!cleanMarkdown) throw new Error('没有可导入写作台的内容。');

    if (mode === 'create') {
      const blocks = await markdownToBlockJSON(cleanMarkdown, markdownParser);
      const docTitle = title || extractMarkdownTitle(cleanMarkdown, `${provenance?.avatarName ?? '分身'}生成文档`);
      const primarySource = provenance?.sources?.[0];
      const plainText = flattenBlocks(blocks).map(block => blockText(block.content)).filter(Boolean).join('\n\n') || cleanMarkdown;
      const { doc } = writingDrafts.save({
        title: docTitle,
        text: plainText,
        category: '待整理',
        tags: ['工作流生成', provenance?.avatarName].filter(Boolean).join(','),
      }, {
        sourceUrl: primarySource?.url,
        workflowProvenance: provenance,
      });
      // Persist Block JSON directly into BlockDocumentStore so BlockNote opens the exact converted blocks.
      const state = blockDocuments.load(doc, () => blocks);
      state.record = {
        ...state.record,
        blocks,
        original: { ...state.record.original, workflowProvenance: provenance },
      };
      state.dirty = true;
      blockDocuments.save(doc.id, state);
      const projected = projectBlockDocument(doc, blocks);
      writingDrafts.save({ title: docTitle, text: projected.text }, doc);
      return {
        mode: 'create',
        applied: true,
        requiresConfirmation: false,
        documentId: doc.id,
        title: doc.title,
        blockCount: blocks.length,
        provenance,
        summary: `已通过 BlockNote 创建新文档《${doc.title}》（${blocks.length} 个区块）。`,
      };
    }

    const targetId = documentId || panel.readingId;
    const targetDoc = targetId && getDocument(targetId);
    if (!targetDoc) throw new Error('请先选择目标写作台文档（或在写作台打开一篇文章）。');

    if (mode === 'annotation') {
      if (!readingMemory) throw new Error('阅读批注存储不可用。');
      const working = blockDocuments?.workingCopy(targetDoc);
      const firstBlock = working?.blocks?.[0] ?? targetDoc.structuredBlocks?.[0];
      const blockId = firstBlock?.id ?? 'paragraph-0';
      const quote = (firstBlock ? blockText(firstBlock.content ?? firstBlock.text) : targetDoc.text).slice(0, 160) || targetDoc.title;
      const noteText = `[${provenance?.avatarName ?? '分身工作流'} · ${provenance?.runId?.slice(0, 8) ?? ''}]\n${cleanMarkdown}`.slice(0, 2000);
      const record = {
        id: crypto.randomUUID(),
        kind: 'ai',
        note: noteText,
        provenance,
        parts: [{ blockId, quote, start: 0, end: quote.length }],
      };
      const saved = readingMemory.saveExplanations(targetDoc.id, [...readingMemory.getExplanations(targetDoc.id), record]);
      if (!saved) throw new Error('保存 AI 批注失败，请检查浏览器存储空间。');
      if (panel.blockDesk && panel.readingId === targetDoc.id) panel.blockDesk.renderNotes();
      return {
        mode: 'annotation',
        applied: true,
        requiresConfirmation: false,
        documentId: targetDoc.id,
        title: targetDoc.title,
        provenance,
        summary: `已保存为《${targetDoc.title}》的 AI 批注。`,
      };
    }

    if (mode === 'append' || mode === 'insert') {
      const blocks = await markdownToBlockJSON(cleanMarkdown, markdownParser);
      const delivery = {
        id: crypto.randomUUID(),
        mode,
        documentId: targetDoc.id,
        title: targetDoc.title,
        markdown: cleanMarkdown,
        blocks,
        provenance,
        createdAt: Date.now(),
      };
      pendingDeliveries.set(targetDoc.id, delivery);
      onPendingChange?.(delivery);
      return {
        mode,
        applied: false,
        requiresConfirmation: true,
        deliveryId: delivery.id,
        documentId: targetDoc.id,
        title: targetDoc.title,
        blockCount: blocks.length,
        provenance,
        summary: `已生成 ${blocks.length} 个 BlockNote 区块，待在《${targetDoc.title}》编辑模式中确认后${mode === 'append' ? '追加' : '插入'}。`,
      };
    }

    throw new Error(`不支持的写作台写入方式：${mode}`);
  }

  function getPending(documentId) {
    return pendingDeliveries.get(documentId) ?? null;
  }

  function discardPending(documentId) {
    pendingDeliveries.delete(documentId);
    onPendingChange?.(null);
  }

  /**
   * Apply a staged delivery to an open BlockWritingDesk.
   * Strictly refuses in reading mode!
   */
  function applyPending(documentId, deskApi) {
    const delivery = pendingDeliveries.get(documentId);
    if (!delivery) throw new Error('没有待确认的 AI 生成内容。');
    if (!deskApi) throw new Error('请先在写作台打开目标文档。');
    if (deskApi.isReading()) {
      throw new Error('当前为阅读模式，禁止直接修改正文；请先切换到编辑模式后再确认应用。');
    }
    const blocks = deskApi.getDocument();
    const targetBlock = delivery.mode === 'insert'
      ? (deskApi.getCurrentBlock() ?? blocks.at(-1))
      : blocks.at(-1);
    if (!targetBlock?.id) throw new Error('无法定位目标区块。');
    deskApi.insertBlocks(delivery.blocks, targetBlock.id, 'after');
    deskApi.flush?.();
    pendingDeliveries.delete(documentId);
    onPendingChange?.(null);
    return delivery;
  }

  return {
    currentId: () => panel.readingId,
    list: listDocuments,
    get: getDocument,
    highlights: getHighlightsText,
    deliver,
    getPending,
    discardPending,
    applyPending,
  };
}
