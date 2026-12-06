import './blockNoteDesk.css';
import { blockText, flattenBlocks, projectBlockDocument } from './BlockDocuments.js';
import { WritingMode } from './WritingMode.js';
import { createBlockEditor, mountBlockNoteView, parseSourceBlocks } from './BlockNoteEditorView.js';
import { readingBlockId } from './ReadingTextRanges.js';
import { openWritingAssistant } from './BlockWritingAssistant.js';

function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function importImage(file) {
  if (!/^image\/(png|jpeg|gif|webp|avif)$/.test(file.type) || file.size > 2 * 1024 * 1024) {
    throw new Error('请选择小于 2 MB 的 PNG、JPEG、GIF、WebP 或 AVIF 图片。');
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('无法读取图片。'));
    reader.readAsDataURL(file);
  });
}

export function mountBlockWritingDesk(host, options) {
  const { doc, documents, readingMemory, bar, notes, notify, onReading } = options;
  const state = documents.load(doc, () => parseSourceBlocks(doc));
  const editor = createBlockEditor(state.record.blocks, importImage);
  const mount = document.createElement('div');
  mount.className = 'hackson-bn-content';
  host.replaceChildren(mount);
  host.classList.add('hackson-block-desk');
  const status = bar.querySelector('[data-block-save]');
  const actions = document.createElement('div');
  actions.className = 'hackson-bn-actions';
  actions.innerHTML = `<button type="button" data-block-undo>撤销</button>
    <button type="button" data-block-redo>重做</button>
    <button type="button" data-block-markdown-import>导入 Markdown</button>
    <button type="button" data-block-image>插入本地图片</button>
    <button type="button" data-block-ai>刘看山写作助手</button>`;
  actions.hidden = true;
  host.prepend(actions);
  const listeners = new AbortController();
  const { signal } = listeners;
  let timer, disposeAssistant;
  let disposed = false;
  function showStatus(message, error = false) {
    status.textContent = message;
    status.dataset.error = String(error);
  }
  function flush() {
    clearTimeout(timer);
    if (!state.dirty) return true;
    if (documents.save(doc.id, state)) {
      if (options.count) options.count.textContent = api.projected().text.length;
      showStatus('已保存');
      return true;
    }
    showStatus(state.error, true);
    return false;
  }
  const mode = new WritingMode(editor, mount, flush, value => {
    host.dataset.mode = value;
    const editing = value === 'editing';
    actions.hidden = !editing;
    for (const button of bar.querySelectorAll('[data-writing-mode]')) {
      button.setAttribute('aria-pressed', String(button.dataset.writingMode === value));
    }
    view.setEditing(editing);
    onReading(api, false, editing);
  });
  host.dataset.mode = mode.mode;
  const view = mountBlockNoteView(mount, editor);

  function elementFor(id) {
    return mount.querySelector(`[data-node-type="blockContainer"][data-id="${CSS.escape(id)}"],.bn-block[data-id="${CSS.escape(id)}"]`);
  }
  function renderNotes() {
    if (!readingMemory) return;
    const records = [...readingMemory.getAnnotations(doc.id), ...readingMemory.getExplanations(doc.id)];
    notes.hidden = !records.length;
    notes.querySelector('ol').replaceChildren(...records.map(record => {
      const item = document.createElement('li');
      const content = document.createElement('p');
      content.textContent = record.note || record.parts.map(part => part.quote).join(' ');
      const jump = document.createElement('button');
      jump.type = 'button';
      jump.className = 'knowledge-secondary';
      const part = record.parts.find(p => editor.getBlock(p.blockId));
      jump.textContent = part ? '回到批注' : '原区块已删除';
      jump.disabled = !part;
      if (part) jump.onclick = () => api.scrollToBlock(part.blockId);
      item.append(content, jump);
      return item;
    }));
  }
  const selectedAnchor = () => {
    const selection = window.getSelection();
    const anchor = selection?.anchorNode;
    return anchor && mount.contains(anchor)
      ? readingBlockId(anchor) : undefined;
  };
  const api = {
    getDocument: () => structuredClone(editor.document),
    getCurrentBlock() {
      const selected = selectedAnchor();
      return selected ? editor.getBlock(selected) : editor.getTextCursorPosition().block;
    },
    getSelectedText() {
      const selection = window.getSelection();
      return selection && mount.contains(selection.anchorNode) && mount.contains(selection.focusNode)
        ? selection.toString() : '';
    },
    getDocumentOutline: () => flattenBlocks(editor.document).filter(block => block.type === 'heading')
      .flatMap(block => {
        const text = blockText(block.content).trim();
        return text ? [{ id: block.id, text, level: block.props.level }] : [];
      }),
    scrollToBlock(id, alignment = 'center') {
      const node = elementFor(id);
      if (!node) return false;
      node.scrollIntoView({ block: alignment, behavior: 'instant' });
      node.classList.add('reading-highlight-flash');
      setTimeout(() => node.classList.remove('reading-highlight-flash'), 1200);
      return true;
    },
    insertBlocks(blocks, id, placement = 'after') {
      if (mode.mode !== 'editing' || !editor.getBlock(id)) throw new Error('请在编辑模式选择有效的目标区块。');
      return editor.insertBlocks(blocks, id, placement);
    },
    updateBlock(id, block) {
      if (mode.mode !== 'editing' || !editor.getBlock(id)) throw new Error('请在编辑模式选择有效的目标区块。');
      return editor.updateBlock(id, block);
    },
    addReadingNote(note, parts) {
      if (!readingMemory) return false;
      if (!parts?.length) return false;
      const entries = readingMemory.getAnnotations(doc.id);
      const saved = readingMemory.saveAnnotations(doc.id, [...entries, { id: crypto.randomUUID(), note: note.slice(0, 1000), parts }]);
      renderNotes();
      return saved;
    },
    addAIExplanation(text, id) {
      const block = editor.getBlock(id);
      const quote = blockText(block?.content).slice(0, 200);
      if (!quote) return false;
      const record = { id: crypto.randomUUID(), kind: 'ai', note: '刘看山：' + text,
        parts: [{ blockId: id, quote, start: 0, end: quote.length }] };
      const saved = readingMemory.saveExplanations(doc.id, [...readingMemory.getExplanations(doc.id), record]);
      renderNotes();
      return saved;
    },
    onDocumentChange: callback => editor.onChange(callback),
    projected: () => projectBlockDocument(doc, editor.document),
    elementFor,
    renderNotes,
    isReading: () => mode.mode === 'reading',
    openAssistant(selected) {
      try { disposeAssistant?.(); disposeAssistant = openWritingAssistant(host, api, selected); }
      catch (error) { notify(error.message); }
    },
    flush,
    dispose() {
      disposed = true;
      if (!flush()) notify(state.error);
      unsubscribe();
      listeners.abort();
      disposeAssistant?.();
      view.dispose();
      notes.hidden = true;
    },
  };

  const unsubscribe = editor.onChange(() => {
    if (disposed) return;
    state.record = { ...state.record, blocks: editor.document };
    state.dirty = true;
    documents.pending.set(doc.id, state);
    showStatus('正在保存…');
    clearTimeout(timer);
    timer = setTimeout(flush, 400);
    renderNotes();
  });
  for (const button of bar.querySelectorAll('[data-writing-mode]')) {
    button.onclick = () => mode.set(button.dataset.writingMode);
  }
  actions.querySelector('[data-block-undo]').onclick = () => editor.undo();
  actions.querySelector('[data-block-redo]').onclick = () => editor.redo();
  const aiButton = actions.querySelector('[data-block-ai]');
  aiButton.onmousedown = event => event.preventDefault();
  aiButton.onclick = () => api.openAssistant();
  actions.querySelector('[data-block-markdown-import]').onclick = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.md,.markdown,text/markdown,text/plain';
    input.onchange = async () => {
      const file = input.files[0];
      if (!file) return;
      try {
        if (file.size > 400_000) throw new Error('Markdown 文件不得大于 400 KB。');
        const blocks = editor.tryParseMarkdownToBlocks(await file.text());
        if (!disposed && mode.mode === 'editing' && blocks.length) {
          editor.insertBlocks(blocks, editor.document.at(-1), 'after');
        }
      } catch (error) { showStatus(error.message, true); }
    };
    input.click();
  };
  actions.querySelector('[data-block-image]').onclick = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/gif,image/webp,image/avif';
    const anchor = api.getCurrentBlock()?.id;
    input.onchange = async () => {
      if (!input.files[0]) return;
      try {
        const url = await importImage(input.files[0]);
        if (!disposed && mode.mode === 'editing') api.insertBlocks([{ type: 'image', props: { url, name: input.files[0].name } }], anchor);
      } catch (error) { showStatus(error.message, true); }
    };
    input.click();
  };
  const filename = doc.title.replace(/[<>:"/\\|?*]/g, '-');
  bar.querySelector('[data-block-export]').onclick = () => download(filename + '.md', editor.blocksToMarkdownLossy(), 'text/markdown;charset=utf-8');
  bar.querySelector('[data-block-backup]').onclick = () => download(filename + '-backup.json',
    JSON.stringify({ ...state.record, blocks: editor.document }, null, 2), 'application/json');
  window.addEventListener('pagehide', flush, { signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); }, { signal });
  showStatus(state.error || '已保存', Boolean(state.error));
  renderNotes();
  onReading(api, true, false);
  return api;
}
