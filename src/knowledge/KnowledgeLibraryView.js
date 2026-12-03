import { icon } from '../ui/icons.js';
import { escapeText } from '../ui/WorkspacePanel.js';
import { convertPresentation } from './OriginalDocumentStore.js';

const files = {
  docx: { label: 'Word', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  pdf: { label: 'PDF', mime: 'application/pdf' },
  pptx: { label: 'PowerPoint', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' },
};

export function libraryHome(query, agents) {
  return `<header class="zhihu-web-header library-header">
    <h1 class="article-reader-title">写作台</h1>
    <div class="library-header-actions">
      <div class="writing-actions">
        <button type="button" class="writing-action" data-writing-action="new">新建资料</button>
        <button type="button" class="writing-action" data-writing-action="categories">管理分区</button>
      </div>
      <button type="button" data-close aria-label="关闭写作台">×</button>
    </div>
  </header>
  <dialog class="knowledge-detail writing-dialog" aria-labelledby="writing-dialog-title"></dialog>
  <section class="mini-me-page" hidden></section>
  <div class="article-reader-layout">
    <section class="article-index" aria-label="资料标签">
      <div class="article-tab-strip">
        <div class="article-index-list" data-library-list role="tablist" aria-label="阅读器标签"></div>
        <button type="button" class="article-tab-action" data-library-settings aria-label="添加知识内容" title="添加知识内容">＋</button>
        <button type="button" class="article-tab-action article-search-toggle" data-library-search-toggle aria-label="搜索资料" title="搜索资料" aria-expanded="${Boolean(query)}" aria-controls="article-tab-search">${icon('search')}</button>
      </div>
      <label class="zhihu-search-bar library-search" id="article-tab-search" ${query ? '' : 'hidden'}>${icon('search')}<input type="search" aria-label="搜索资料" placeholder="搜索标题或正文" value="${escapeText(query || '')}"></label>
      <div class="article-tab-search-results" data-reader-search-results hidden></div>
      <p class="library-list-empty" data-library-empty role="status" hidden></p>
    </section>
    <div class="zhihu-web-content">
      <section class="library-imports" id="library-imports" role="tabpanel" aria-labelledby="reader-import-tab" hidden>
      <h2>添加知识内容</h2>
      <div class="library-import-grid">
        <section class="library-import-card">
          <div class="library-import-heading"><span class="library-type-icon">${icon('web')}</span><h3>网页导入</h3></div>
          <p>粘贴知乎或其他网页文章链接，可保存链接或手动粘贴正文。</p>
          <button class="workspace-primary" type="button" data-web-import aria-expanded="false" aria-controls="library-web-form">添加网页</button>
        </section>
        <section class="library-import-card">
          <div class="library-import-heading"><span class="library-type-icon">${icon('doc')}</span><h3>本地文件导入</h3></div>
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
        <button type="button" class="workspace-primary" data-save-document>保存到写作台</button>
      </section>
      <form class="workspace-form library-web-form" id="library-web-form" hidden>
        <label>网页链接<input name="url" type="url" required placeholder="https://www.zhihu.com/question/…"></label>
        <label>网页标题<input name="title" required maxlength="120" placeholder="输入文章或回答标题"></label>
        <label>作者（可选）<input name="author" maxlength="120"></label>
        <label>网页正文（可选）<textarea name="text" rows="5" maxlength="100000" placeholder="粘贴正文后，可在写作台阅读"></textarea></label>
        <button class="workspace-primary" type="submit">保存到写作台</button>
      </form>
    </section>
    <div class="article-reading-split" data-reader-split>
      <div class="zhihu-reading-content" id="article-reader-panel" role="tabpanel" aria-label="文章正文"></div>
      <aside class="article-reading-sidebar" aria-label="阅读侧栏">
        <section class="reading-resume-panel" data-reading-resume-panel aria-label="上次阅读" hidden></section>
        <section class="reading-highlights" aria-label="刘看山的阅读重点" hidden>
        <details class="reading-highlights-fold" open>
          <summary><strong>阅读重点</strong><span data-reading-highlights-count></span></summary>
          <header><p class="reading-highlights-caption">刘看山 · 本地自动选摘</p><button type="button" data-pause-highlights aria-pressed="false">暂停记录</button></header>
          <p data-reading-highlights-empty>读到值得回看的段落时，刘看山会记在这里。</p>
          <ol data-reading-highlights-list aria-label="重点时间线"></ol>
        </details>
        </section>
      </aside>
    </div>
    <div class="knowledge-results" aria-live="polite"></div>
    </div>
    <section class="mini-reading-tools" aria-label="阅读桌宠">
      <div class="mini-reading-target" id="reading-pet-actions" aria-label="刘看山任务" hidden>
        <p data-pet-quote hidden></p>
        <div class="reading-pet-agent-list">${agents.map(agent => `<button type="button" data-pet-agent="${escapeText(agent.id)}">
          <strong>${escapeText(agent.name)}</strong><small>${escapeText(agent.role)}</small>
        </button>`).join('')}</div>
      </div>
      <button type="button" class="mini-reading-avatar" aria-label="刘看山，选择分身工作流" aria-controls="reading-pet-actions" aria-expanded="false" title="拖动刘看山，或点击选择分身工作流">
        <span class="mini-reading-pet-fallback" aria-hidden="true">${icon('user')}</span><canvas aria-hidden="true"></canvas>
        <span class="mini-reading-pet-name">刘看山</span>
      </button>
    </section>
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

export function libraryRows(entries, selectedId, importOpen, importActive) {
  const tabs = entries.map(({ doc }) => ({
    id: 'article-tab-' + doc.id,
    attribute: `data-read="${escapeText(doc.id)}"`,
    title: doc.title,
    glyph: doc.sourceUrl ? 'web' : 'doc',
    panel: 'article-reader-panel',
    selected: !importActive && doc.id === selectedId,
  }));
  if (importOpen) tabs.push({
    id: 'reader-import-tab',
    attribute: 'data-reader-import',
    title: '添加知识内容',
    glyph: 'doc',
    panel: 'library-imports',
    selected: importActive,
  });
  const focused = tabs.find(tab => tab.selected) ?? tabs[0];
  return tabs.map(tab => {
    const title = escapeText(tab.title);
    return `<div class="article-tab">
      <button type="button" class="article-index-entry" id="${escapeText(tab.id)}" ${tab.attribute} role="tab"
        aria-controls="${tab.panel}" aria-selected="${tab.selected}" tabindex="${tab === focused ? 0 : -1}" title="${title}">
        ${icon(tab.glyph)}<span>${title}</span>
      </button>
      <button type="button" class="article-tab-close" data-close-reader-tab aria-label="关闭标签：${title}" title="关闭标签">×</button>
    </div>`;
  }).join('');
}
