import { getOriginal, matchesOriginal, saveOriginal } from './OriginalDocumentStore.js';
import { documentReadingBlocks, fingerprint, restoreAnchor } from './readingAnchors.js';
import { showReadingContext } from './ReadingContextCard.js';

const normalized = value => value.replace(/[\s|]+/g, '');

function mappedNodes(content, blocks) {
  const candidates = Array.from(content.querySelectorAll('article p, article table, article h1, article h2, article h3, article h4, article h5, article h6'))
    .filter(node => !node.parentElement.closest('table'));
  let cursor = 0;
  return blocks.flatMap((block, index) => {
    const text = normalized(block.text);
    const match = candidates.findIndex((node, i) =>
      i >= cursor && (node.tagName === 'TABLE') === (block.type === 'table') &&
      normalized(node.textContent) === text);
    if (match < 0) return [];
    cursor = match + 1;
    return [{ block, index, node: candidates[match] }];
  });
}

export function mountWordReader({ doc, body, store, autoResume, onRecovery, onStorageError }) {
  body.replaceChildren();
  const control = new AbortController();
  const { signal } = control;
  const blocks = documentReadingBlocks(doc);
  const version = fingerprint(doc.text);
  const checkpoint = store.get(doc.id);
  const resume = restoreAnchor(blocks, checkpoint, version, doc.text.length);
  let restorePosition, flush = () => {};
  let shouldResume = autoResume;

  body.classList.add('original-document-reading');
  body.innerHTML = `<p class="pdf-reader-status" role="status">正在打开 Word 原件…</p>
    <label class="word-restore-original" hidden>重新选择同一个 Word 文件<input type="file" accept=".docx"></label>
    <div class="word-reader-viewport" tabindex="0" aria-label="Word 阅读区" hidden><div></div></div>`;
  const status = body.querySelector('[role=status]');
  const reattach = body.querySelector('.word-restore-original');
  const viewport = body.querySelector('.word-reader-viewport');
  showReadingContext({
    body, checkpoint, resume, doc, store, signal, compact: true,
    onResume: () => {
      shouldResume = true;
      restorePosition?.();
    },
    onRecovery: onRecovery && (trigger => onRecovery({ doc, checkpoint, anchor: resume, paragraphs: blocks, trigger })),
  });

  async function open(file) {
    if (!file) {
      reattach.hidden = false;
      status.textContent = '此记录缺少原始 Word。重新选择同一个文件可恢复原版阅读。';
      return;
    }
    const { drawWord } = await import('./WordRenderer.js');
    if (signal.aborted) return;
    viewport.hidden = false;
    const content = await drawWord(file, viewport.firstElementChild);
    if (signal.aborted) return;
    reattach.hidden = true;
    const entries = mappedNodes(content, blocks);
    status.textContent = entries.length ? '' : '原件已打开，当前版式未匹配到可恢复的段落。';
    if (!entries.length) return;
    for (const { block, node } of entries) node.dataset.miniBlockId = block.id;
    const measure = () => {
      const top = viewport.getBoundingClientRect().top + viewport.clientTop;
      const entry = entries.find(item => item.node.getBoundingClientRect().bottom > top) ?? entries.at(-1);
      const rect = entry.node.getBoundingClientRect();
      return { ...entry, offset: Math.max(0, top - rect.top), height: Math.max(1, rect.height) };
    };
    restorePosition = () => {
      if (!resume) return;
      const item = entries.find(entry => entry.index === resume.index) ??
        entries.reduce((nearest, entry) => Math.abs(entry.index - resume.index) < Math.abs(nearest.index - resume.index) ? entry : nearest);
      const rect = item.node.getBoundingClientRect();
      const scaledOffset = rect.height * resume.fraction;
      viewport.scrollTop += rect.top - viewport.getBoundingClientRect().top - viewport.clientTop + scaledOffset;
    };
    if (resume && shouldResume) restorePosition();
    const start = measure();
    let baseline = `${start.index}:${Math.round(start.offset)}`;
    let timer, warned = false;
    flush = () => {
      clearTimeout(timer);
      const { block, offset, height, index } = measure();
      const signature = `${index}:${Math.round(offset)}`;
      if (signature === baseline) return;
      baseline = signature;
      const fraction = Math.min(1, offset / height);
      const progress = (block.offset + block.text.length * fraction) / doc.text.length;
      const saved = store.saveCheckpoint(doc.id, {
        documentId: doc.id, paragraphId: block.id, sectionId: block.sectionId,
        scrollOffset: offset, contentHash: doc.fileHash, documentProgress: progress,
        blockId: block.id, version, offset: block.offset, fraction, progress,
        quote: block.text.slice(0, 80), excerpt: block.text.slice(0, 160), readEnd: block.offset,
        finished: viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - 2,
        savedAt: Date.now(),
      });
      if (!saved && !warned) { warned = true; onStorageError(); }
    };
    viewport.addEventListener('scroll', () => { clearTimeout(timer); timer = setTimeout(flush, 180); }, { signal });
    viewport.dispatchEvent(new Event('word-reading-ready'));
  }
  function failed() {
    if (signal.aborted) return;
    viewport.hidden = true;
    reattach.hidden = false;
    status.textContent = '无法打开 Word 原件，请重新选择原文件。';
  }
  reattach.querySelector('input').addEventListener('change', async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      if (!await matchesOriginal(file, doc.fileHash)) {
        status.textContent = '文件与原记录不一致，请选择原来导入的 Word。';
        return;
      }
      await saveOriginal(doc.fileHash, file);
      if (!signal.aborted) await open(file);
    } catch { failed(); }
  }, { signal });
  getOriginal(doc.fileHash).then(file => { if (!signal.aborted) return open(file); }).catch(failed);
  window.addEventListener('pagehide', () => flush(), { signal });
  return () => { flush(); control.abort(); };
}
