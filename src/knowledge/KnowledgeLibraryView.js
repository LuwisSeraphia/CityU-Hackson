import { icon } from '../ui/icons.js';
import { escapeText } from '../ui/WorkspacePanel.js';
import { documentReadingBlocks, fingerprint, readingPositionLabel, restoreAnchor } from './readingAnchors.js';
import { pdfReadingPage } from './PdfReadingView.js';
import { convertPresentation } from './OriginalDocumentStore.js';

const files = {
  docx: { label: 'Word', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  pdf: { label: 'PDF', mime: 'application/pdf' },
  pptx: { label: 'PowerPoint', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' },
};

export function libraryHome(query) {
  return `<header class="zhihu-web-header library-header">
    <span class="zhihu-web-logo">知乎</span>
    <nav class="mini-tabs" aria-label="阅读角功能">
      <button type="button" data-library-tab="library" aria-pressed="true">阅读角</button>
      <button type="button" data-library-tab="reuse" aria-pressed="false">知识复用</button>
      <button type="button" data-library-tab="alchemy" aria-pressed="false">知识化学反应</button>
    </nav>
    <div class="library-header-actions">
      <button type="button" data-library-settings aria-label="网页导入设置" aria-expanded="false" aria-controls="library-web-form">${icon('settings')}</button>
      <button type="button" data-close aria-label="关闭阅读角">×</button>
    </div>
  </header>
  <section class="mini-me-page" hidden></section>
  <label class="zhihu-search-bar library-search">${icon('search')}<input type="search" aria-label="搜索阅读角" placeholder="搜索文章、文档和知识..." value="${escapeText(query || '')}"></label>
  <div class="zhihu-web-content">
    <section class="library-imports" aria-labelledby="library-import-title">
      <h2 id="library-import-title">添加知识内容</h2>
      <div class="library-import-grid">
        <section class="library-import-card">
          <div class="library-import-heading"><span class="library-type-icon">${icon('web')}</span><h3>网页导入</h3><span class="library-badge">URL Import</span></div>
          <p>粘贴知乎或其他网页文章链接，可保存链接或手动粘贴正文。</p>
          <button class="workspace-primary" type="button" data-web-import aria-expanded="false" aria-controls="library-web-form">添加网页</button>
        </section>
        <section class="library-import-card">
          <div class="library-import-heading"><span class="library-type-icon">${icon('doc')}</span><h3>本地文件导入</h3><span class="library-badge">New</span></div>
          <p>选择 Word、PDF、PowerPoint 文件。</p>
          <div class="library-file-types" aria-label="支持的文件类型">${Object.keys(files).map(type => `<span class="library-badge">${type.toUpperCase()}</span>`).join('')}</div>
          <input type="file" accept=".docx,.pdf,.pptx" data-library-file hidden>
          <button type="button" class="library-file-drop">
            ${icon('doc')}<strong>拖拽文件到这里，或者点击选择文件</strong><small>支持 Word、PDF、PowerPoint</small>
          </button>
          <div class="library-file-selection">
            <p role="status" data-file-status></p>
            <progress data-file-progress aria-label="文件上传进度" max="100" hidden></progress>
            <button type="button" class="knowledge-secondary" data-remove-file hidden>取消选择</button>
          </div>
        </section>
      </div>
      <section class="library-document-preview" aria-labelledby="library-preview-title" hidden>
        <h3 id="library-preview-title">文档预览</h3>
        <div data-document-preview></div>
        <button type="button" class="workspace-primary" data-save-document>保存到阅读角</button>
      </section>
      <form class="workspace-form library-web-form" id="library-web-form" hidden>
        <label>网页链接<input name="url" type="url" required placeholder="https://www.zhihu.com/question/…"></label>
        <label>网页标题<input name="title" required maxlength="120" placeholder="输入文章或回答标题"></label>
        <label>作者（可选）<input name="author" maxlength="120"></label>
        <label>网页正文（可选）<textarea name="text" rows="5" maxlength="100000" placeholder="粘贴正文后，可在阅读角阅读"></textarea></label>
        <button class="workspace-primary" type="submit">保存到阅读角</button>
      </form>
    </section>
    <div class="zhihu-reading-content"></div>
    <div class="knowledge-results" aria-live="polite"></div>
  </div>`;
}

export function selectLibraryFile(file) {
  const extension = file.name.match(/\.([^.]+)$/)?.[1].toLowerCase();
  const type = Object.hasOwn(files, extension) ? files[extension] : null;
  const mime = file.type?.toLowerCase();
  if (!type || (mime && mime !== type.mime && mime !== 'application/octet-stream')) {
    return { error: '请选择扩展名和文件类型匹配的 DOCX、PDF 或 PPTX。' };
  }
  if (!file.size || file.size > 20 * 1024 * 1024) return { error: '请选择大于 0 字节且不超过 20 MB 的文件。' };
  return { extension, label: type.label };
}

export function bindLibraryFile(root, onSave) {
  const input = root.querySelector('[data-library-file]');
  const drop = root.querySelector('.library-file-drop');
  const status = root.querySelector('[data-file-status]');
  const cancel = root.querySelector('[data-remove-file]');
  const progress = root.querySelector('[data-file-progress]');
  const preview = root.querySelector('.library-document-preview');
  const save = root.querySelector('[data-save-document]');
  let request;
  let parsed;
  let selectedFile;
  let visualPreview;
  let renderedFile;

  function clear() {
    const previous = request;
    request = null;
    previous?.abort();
    visualPreview?.abort();
    renderedFile = null;
    parsed = null;
    selectedFile = null;
    save.disabled = false;
    progress.hidden = true;
    preview.hidden = true;
    cancel.hidden = true;
  }

  function select(selected) {
    if (!selected.length) return;
    clear();
    if (selected.length > 1) {
      status.textContent = '每次请选择一个文件。';
      return;
    }
    const file = selected[0];
    const result = selectLibraryFile(file);
    if (result.error) {
      status.textContent = result.error;
      return;
    }
    const size = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(
      file.size < 1024 ? file.size : file.size / (file.size < 1048576 ? 1024 : 1048576),
    );
    const unit = file.size < 1024 ? 'B' : file.size < 1048576 ? 'KB' : 'MB';
    const label = `${file.name} · ${result.extension.toUpperCase()} · ${size} ${unit}`;
    status.textContent = `${label} · 正在上传`;
    cancel.hidden = false;
    cancel.textContent = '取消上传';
    progress.hidden = false;
    progress.removeAttribute('value');
    const xhr = new XMLHttpRequest();
    request = xhr;
    xhr.open('POST', '/api/knowledge/import-document');
    xhr.responseType = 'json';
    xhr.timeout = 120000;
    xhr.upload.onprogress = event => {
      if (request === xhr && event.lengthComputable) progress.value = event.loaded / event.total * 100;
    };
    xhr.upload.onload = () => {
      if (request !== xhr) return;
      status.textContent = `${label} · 正在解析`;
      progress.removeAttribute('value');
      progress.setAttribute('aria-label', '文件解析中');
      cancel.textContent = '取消解析';
    };
    function finish(error) {
      if (request !== xhr) return;
      request = null;
      progress.hidden = true;
      progress.setAttribute('aria-label', '文件上传进度');
      cancel.textContent = '取消选择';
      status.textContent = `${label} · ${error || '解析完成'}`;
    }
    xhr.onload = () => {
      if (request !== xhr) return;
      const data = xhr.response;
      if (xhr.status !== 200 || data?.documentType !== result.extension || !Array.isArray(data.structuredBlocks)) {
        finish(data?.error?.message || '文件解析失败，请稍后重试。');
        return;
      }
      const target = preview.querySelector('[data-document-preview]');
      target.replaceChildren();
      for (const value of [data.title, data.author, ...(data.warnings || [])]) {
        if (!value) continue;
        const paragraph = document.createElement('p');
        paragraph.textContent = value;
        target.append(paragraph);
      }
      parsed = data;
      selectedFile = file;
      preview.hidden = false;
      finish();
      const controller = new AbortController();
      visualPreview = controller;
      save.disabled = true;
      status.textContent = `${label} · 正在生成原版预览`;
      drawPreview(file, data.documentType, target, controller.signal).then(rendered => {
        if (!controller.signal.aborted) {
          renderedFile = rendered;
          status.textContent = `${label} · 原版预览已就绪`;
        }
      }).catch(error => {
        if (!controller.signal.aborted) status.textContent = error.message || '原件预览未能显示。';
      }).finally(() => {
        if (!controller.signal.aborted) save.disabled = false;
      });
    };
    xhr.onerror = () => finish('无法连接解析服务。');
    xhr.ontimeout = () => finish('解析超时，请重试。');
    const body = new FormData();
    body.append('file', file);
    xhr.send(body);
  }
  drop.onclick = () => input.click();
  input.onchange = () => { select(input.files); input.value = ''; };
  drop.ondragover = event => { event.preventDefault(); drop.classList.add('is-dragging'); };
  drop.ondragleave = () => drop.classList.remove('is-dragging');
  drop.ondrop = event => {
    event.preventDefault();
    drop.classList.remove('is-dragging');
    select(event.dataTransfer.files);
  };
  cancel.onclick = () => {
    clear();
    status.textContent = '已取消选择。';
    drop.focus();
  };
  save.onclick = async () => {
    if (!parsed) return;
    const current = parsed;
    save.disabled = true;
    try { await onSave(current, selectedFile, () => parsed === current, renderedFile); }
    catch (error) { if (parsed === current) status.textContent = error.message; }
    finally { if (parsed === current) save.disabled = false; }
  };
  return clear;
}

async function drawPreview(file, type, target, signal) {
  if (type === 'docx') {
    const { drawWord } = await import('./WordRenderer.js');
    if (signal.aborted) return;
    const preview = document.createElement('div');
    target.append(preview);
    await drawWord(file, preview);
    return;
  }
  const rendered = type === 'pptx' ? await convertPresentation(file, signal) : null;
  const { drawPdfPreview } = await import('./PdfRenderer.js');
  if (signal.aborted) return;
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-label', type === 'pptx' ? '预览第一张幻灯片' : 'PDF 原件第一页');
  target.append(canvas);
  await drawPdfPreview(rendered || file, canvas, signal);
  return rendered;
}

export function libraryDocumentType(doc) {
  if (Object.hasOwn(files, doc.documentType)) return files[doc.documentType].label;
  return doc.sourceUrl || doc.documentType === 'web' ? '网页' : '笔记';
}

export function libraryEntries(documents, memory, query) {
  return documents
    .map(doc => {
      const checkpoint = memory?.get(doc.id);
      const type = libraryDocumentType(doc);
      const lastReadAt = Math.max(doc.lastViewedAt || 0, checkpoint?.savedAt || 0);
      return { doc, checkpoint, type, lastReadAt };
    })
    .filter(({ doc, type, lastReadAt }) => (!doc.isExample || lastReadAt) &&
      [doc.title, doc.author, doc.text, type, doc.documentType, doc.kind === 'zhihu' ? '知乎 web' : '', doc.sourceUrl ? 'web' : '']
        .some(value => String(value ?? '').toLowerCase().includes(query)))
    .sort((a, b) => b.lastReadAt - a.lastReadAt || b.doc.createdAt - a.doc.createdAt);
}

export function libraryRows(entries, sourceLink) {
  return entries.map(({ doc, checkpoint, type }) => {
    const blocks = checkpoint && documentReadingBlocks(doc);
    const anchor = blocks && restoreAnchor(blocks, checkpoint, fingerprint(doc.text), doc.text.length);
    const visual = ['pdf', 'pptx'].includes(doc.documentType) && checkpoint && pdfReadingPage(doc, checkpoint, blocks);
    const position = visual ? ` · 上次阅读第 ${visual.page} ${doc.documentType === 'pptx' ? '张幻灯片' : '页'}`
      : anchor ? ` · 上次阅读${readingPositionLabel(blocks[anchor.index], anchor.index)}${anchor.approximate ? '（近似）' : ''}` : '';
    const progress = anchor || visual ? ` · 约 ${Math.floor(checkpoint.progress * 100)}%` : '';
    return `<article class="library-recent-row">
      <span class="library-type-icon" data-type="${escapeText(type)}">${icon(doc.sourceUrl ? 'web' : 'doc')}</span>
      <div class="library-row-main"><button type="button" class="zhihu-read-title" data-read="${escapeText(doc.id)}">${escapeText(doc.title)}</button>
        <p>${escapeText(type)}${doc.author ? ' · ' + escapeText(doc.author) : ''}${position}${progress}</p>
      </div>
      <span class="library-row-status">${doc.text || doc.documentType === 'pdf' ? checkpoint?.finished ? '已读完' : '已保存' : '仅链接'}</span>
      <div class="library-row-actions">${sourceLink(doc.sourceUrl)}<button type="button" data-remove="${escapeText(doc.id)}">移除</button></div>
    </article>`;
  }).join('');
}
