import { convertPresentation, getOriginal, matchesOriginal, presentationPdfKey, saveOriginal } from './OriginalDocumentStore.js';
import { documentReadingBlocks, fingerprint, restoreAnchor } from './readingAnchors.js';
import { showReadingContext } from './ReadingContextCard.js';

const clamp = (value, max) => Math.min(max, Math.max(0, value));

export function pdfReadingPage(doc, checkpoint, blocks = documentReadingBlocks(doc)) {
  if (!checkpoint) return null;
  const savedPage = checkpoint.pageNumber ?? checkpoint.slideNumber;
  if (checkpoint.contentHash === doc.fileHash && Number.isInteger(savedPage) && savedPage > 0) {
    return { page: savedPage, ratio: clamp(checkpoint.pageOffsetRatio || 0, 1), approximate: false };
  }
  const previous = restoreAnchor(blocks, checkpoint, fingerprint(doc.text), doc.text.length);
  const page = previous && (blocks[previous.index].page ?? blocks[previous.index].slide);
  return page ? { page, ratio: 0, approximate: true } : null;
}

export function mountPdfReader({ doc, body, store, autoResume, onRecovery, onStorageError }) {
  body.replaceChildren();
  const control = new AbortController();
  const { signal } = control;
  const blocks = documentReadingBlocks(doc);
  const checkpoint = store.get(doc.id);
  const resume = pdfReadingPage(doc, checkpoint, blocks);
  const version = fingerprint(doc.text);
  const presentation = doc.documentType === 'pptx';
  const type = presentation ? 'PowerPoint' : 'PDF';
  const unit = presentation ? '张幻灯片' : '页';
  let renderer, flush = () => {}, goTo;
  let shouldResume = autoResume;
  let warned = false;

  body.innerHTML = `<p class="pdf-reader-status" role="status">正在打开 ${type}…</p>
    <div class="pdf-restore-original" hidden><label>重新选择同一个 ${type}<input type="file" accept="${presentation ? '.pptx' : '.pdf,application/pdf'}"></label></div>
    <div class="pdf-reader-shell" hidden>
      <div class="pdf-reader-toolbar">
        <button type="button" data-prev aria-label="上一页">‹</button>
        <label>${presentation ? '幻灯片' : '页码'} <input type="number" min="1" value="1"></label><span data-page-count></span>
        <button type="button" data-next aria-label="下一页">›</button>
        <button type="button" data-zoom-out aria-label="缩小">−</button>
        <output data-zoom>100%</output>
        <button type="button" data-zoom-in aria-label="放大">＋</button>
        <button type="button" data-fit>适合宽度</button>
      </div>
      <div class="pdf-reader-viewport-frame"><div class="pdf-reader-viewport" tabindex="0" aria-label="${type} 阅读区"><div class="pdfViewer"></div></div></div>
    </div>`;
  body.classList.add('original-document-reading');
  const status = body.querySelector('[role=status]');
  const restore = body.querySelector('.pdf-restore-original');
  const shell = body.querySelector('.pdf-reader-shell');
  const viewport = body.querySelector('.pdf-reader-viewport');
  const field = body.querySelector('input[type=number]');
  const indexForPage = page => blocks.findIndex(block => (block.page ?? block.slide) === page);
  const savedIndex = resume ? indexForPage(resume.page) : -1;
  showReadingContext({
    body, checkpoint, resume, doc, store, signal, compact: true,
    excerpt: checkpoint?.excerpt,
    onResume: () => {
      shouldResume = true;
      goTo?.(resume.page, resume.ratio);
    },
    onRecovery: savedIndex < 0 || !onRecovery ? null : trigger => onRecovery({
      doc, checkpoint, paragraphs: blocks, trigger,
      anchor: { index: savedIndex, fraction: 0, approximate: resume.approximate },
    }),
  });

  async function open(file) {
    try {
      if (!file) {
        restore.hidden = false;
        status.textContent = `此记录缺少 ${type} 原件。请重新选择同一个文件。`;
        return;
      }
      const [module, buffer] = await Promise.all([import('./PdfRenderer.js'), file.arrayBuffer()]);
      if (signal.aborted) return;
      restore.hidden = true;
      shell.hidden = false;
      renderer = module.createPdfRenderer(viewport, body.querySelector('.pdfViewer'), new Uint8Array(buffer));
      const { events, viewer } = renderer;
      let count = 0, timer, baseline;
      let readThroughPage = checkpoint?.contentHash === doc.fileHash ? checkpoint.readThroughPage || 0 : 0;
      let topSeen = false;
      const pageView = page => viewer.getPageView(page - 1)?.div;
      const position = () => {
        const page = viewer.currentPageNumber;
        const rect = pageView(page)?.getBoundingClientRect();
        const top = viewport.getBoundingClientRect().top + viewport.clientTop;
        const offset = rect ? clamp(top - rect.top, rect.height) : 0;
        return { page, offset, ratio: rect?.height ? offset / rect.height : 0 };
      };
      goTo = (page, ratio = 0) => {
        const number = Math.min(count, Math.max(1, page));
        if (!number) return;
        viewer.scrollPageIntoView({ pageNumber: number });
        const rect = pageView(number)?.getBoundingClientRect();
        if (rect && ratio) viewport.scrollTop += rect.height * ratio;
        field.value = String(number);
      };
      flush = () => {
        clearTimeout(timer);
        if (!count || !baseline) return;
        const { page, offset, ratio } = position();
        const next = pageView(readThroughPage + 1)?.getBoundingClientRect();
        const area = viewport.getBoundingClientRect();
        const visibleTop = Math.max(0, area.top);
        const visibleBottom = Math.min(window.innerHeight, area.bottom);
        if (visibleBottom <= visibleTop) return;
        if (next && next.top < visibleBottom && next.bottom > visibleTop) {
          if (next.top >= visibleTop - 2) topSeen = true;
          if (topSeen && next.bottom <= visibleBottom + 2) {
            readThroughPage++;
            topSeen = false;
          }
        }
        const signature = `${page}:${Math.round(offset)}:${readThroughPage}`;
        if (signature === baseline) return;
        baseline = signature;
        const index = indexForPage(page);
        const block = blocks[index];
        const text = block?.text || `第 ${page} ${unit}`;
        const documentProgress = (page - 1 + ratio) / count;
        const saved = store.saveCheckpoint(doc.id, {
          documentId: doc.id, pageOffsetRatio: ratio,
          ...(presentation ? { slideNumber: page, slideScrollOffset: offset } : { pageNumber: page, pageScrollOffset: offset }),
          contentHash: doc.fileHash, documentProgress, readThroughPage,
          version, offset: block?.offset || 0, blockId: block?.id, fraction: 0,
          quote: text.slice(0, 80), excerpt: text.slice(0, 160), progress: documentProgress,
          readEnd: block?.offset || 0, finished: readThroughPage === count, savedAt: Date.now(),
        });
        if (!saved && !warned) { warned = true; onStorageError(); }
      };
      events.on('pagesinit', () => {
        if (signal.aborted) return;
        count = viewer.pagesCount;
        viewer.currentScaleValue = 'page-width';
        if (resume && shouldResume) goTo(resume.page, resume.ratio);
        status.textContent = '';
        const start = position();
        baseline = `${start.page}:${Math.round(start.offset)}:${readThroughPage}`;
        const first = pageView(readThroughPage + 1)?.getBoundingClientRect();
        if (first) {
          const area = viewport.getBoundingClientRect();
          topSeen = first.top >= Math.max(0, area.top) - 2 && first.top < Math.min(window.innerHeight, area.bottom);
        }
      });
      events.on('updateviewarea', () => {
        if (signal.aborted) return;
        field.value = String(viewer.currentPageNumber);
        body.querySelector('[data-zoom]').textContent = `${Math.round(viewer.currentScale * 100)}%`;
        clearTimeout(timer);
        timer = setTimeout(flush, 180);
      });
      window.addEventListener('scroll', () => {
        clearTimeout(timer);
        timer = setTimeout(flush, 180);
      }, { signal });
      body.querySelector('[data-prev]').onclick = () => goTo(viewer.currentPageNumber - 1);
      body.querySelector('[data-next]').onclick = () => goTo(viewer.currentPageNumber + 1);
      body.querySelector('[data-fit]').onclick = () => { viewer.currentScaleValue = 'page-width'; };
      body.querySelector('[data-zoom-in]').onclick = () => { viewer.currentScale = Math.min(4, viewer.currentScale * 1.2); };
      body.querySelector('[data-zoom-out]').onclick = () => { viewer.currentScale = Math.max(0.25, viewer.currentScale / 1.2); };
      field.onchange = () => goTo(Number(field.value) || viewer.currentPageNumber);
      count = await renderer.ready;
      if (signal.aborted) return;
      field.max = String(count);
      body.querySelector('[data-page-count]').textContent = `/ ${count}`;
    } catch {
      if (signal.aborted) return;
      shell.hidden = true;
      restore.hidden = false;
      status.textContent = `无法打开 ${type}，请重新选择原文件。`;
    }
  }
  restore.querySelector('input').addEventListener('change', async event => {
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = '';
    try {
      if (!await matchesOriginal(file, doc.fileHash)) {
        status.textContent = `文件与原记录不一致，请选择原来导入的 ${type}。`;
        return;
      }
      if (presentation) status.textContent = '正在转换原始 PowerPoint…';
      const rendered = presentation ? await convertPresentation(file, signal) : null;
      await saveOriginal(doc.fileHash, file, rendered);
      if (signal.aborted) return;
      await renderer?.destroy();
      await open(rendered || file);
    } catch (error) { if (!signal.aborted) status.textContent = error.message || '无法保存原文件。'; }
  }, { signal });
  getOriginal(presentation ? presentationPdfKey(doc.fileHash) : doc.fileHash).then(async file => {
    if (signal.aborted) return;
    if (presentation && !file) {
      const original = await getOriginal(doc.fileHash);
      if (signal.aborted) return;
      if (original) {
        status.textContent = '正在转换原始 PowerPoint…';
        file = await convertPresentation(original, signal);
        if (signal.aborted) return;
        await saveOriginal(doc.fileHash, original, file);
      }
    }
    if (!signal.aborted) return open(file);
  }).catch(error => {
    if (!signal.aborted) {
      restore.hidden = false;
      status.textContent = error.message || '无法访问浏览器保存的原文件。';
    }
  });
  window.addEventListener('pagehide', () => flush(), { signal });
  return () => {
    flush();
    control.abort();
    renderer?.destroy();
  };
}
