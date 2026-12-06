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
        <button type="button" class="writing-action" data-recent-extension-import>最近导入</button>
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
          <h3>浏览器导入（Chrome 插件）</h3>
          <p>安装「Hackson · 网页阅读助手」扩展，在文章页点击图标读取正文，即可一键导入写作台或对话。</p>
          <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
            <button type="button" class="workspace-primary" data-import-to-chat>从 Chrome 导入</button>
            <a class="workspace-secondary" href="/reading-extension.zip" download="reading-extension.zip" style="text-decoration:none;">下载 Chrome 扩展 (.zip)</a>
          </div>
        </section>
        <section class="library-import-card">
          <h3>知识星球</h3>
          <p>浏览知乎热榜或搜索资料，选中后导入写作台。</p>
          <button type="button" class="workspace-secondary" data-import-planet>打开知识星球 ↗</button>
        </section>
        <section class="library-import-card">
          <h3>从书墙导入</h3>
          <p>从知识书墙已收藏的资料中选择一篇，直接在写作台打开阅读与编辑。</p>
          <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
            <select data-import-wall-select aria-label="选择知识书墙资料" style="max-width:220px;padding:6px 8px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--ink);"></select>
            <button type="button" class="workspace-primary" data-import-from-wall>导入写作台</button>
            <button type="button" class="workspace-secondary" data-open-wall>打开书墙 ↗</button>
          </div>
        </section>
        <section class="library-import-card">
          <h3>新建空白文档</h3>
          <p>直接创建一篇空白 BlockNote 文档，立即开始写作或粘贴整理内容。</p>
          <button type="button" class="workspace-primary" data-new-blank-doc>＋ 新建空白文档</button>
        </section>
      </div>
    </section>
    <div class="article-reading-split" data-reader-split>
      <aside class="reading-memory-map" data-memory-map aria-label="阅读记忆地图" hidden></aside>
      <div class="zhihu-reading-content" id="article-reader-panel" role="tabpanel" aria-label="文章正文"></div>
      <aside class="article-reading-sidebar" aria-label="阅读侧栏">
        <section class="reading-resume-panel hackson-block-notes" data-block-notes hidden><h3>批注和高亮</h3><ol></ol></section>
      </aside>
    </div>
    <div class="knowledge-results" aria-live="polite"></div>
    </div>
    <div data-desk-chat-host></div>
  </div>
  <section class="mini-reading-tools" aria-label="阅读桌宠">
    <div class="kanshan-memory-bubble" data-kanshan-bubble hidden aria-live="polite"></div>
    <div class="kanshan-memory-tray" data-kanshan-tray hidden aria-label="看山存放的记忆地图">
      <div class="kanshan-tray-head">
        <strong>看山记忆口袋</strong>
        <button type="button" class="kanshan-tray-close" data-kanshan-tray-close aria-label="收起记忆口袋">×</button>
      </div>
      <div class="kanshan-tray-list" data-kanshan-tray-list></div>
    </div>
    <div class="mini-reading-target" id="reading-pet-actions" aria-label="看山快捷操作" hidden></div>
    <button type="button" class="kanshan-pocket-badge" data-kanshan-pocket-toggle hidden title="查看或拖出看山存放的记忆地图"></button>
    <button type="button" class="mini-reading-avatar" aria-label="刘看山，打开共享对话或拖入记忆地图" title="点击打开共享对话 · 拖入阅读记忆地图可存放">
      <span class="mini-reading-pet-fallback" aria-hidden="true">${icon('user')}</span><canvas aria-hidden="true"></canvas>
      <span class="kanshan-absorb-fx" aria-hidden="true"></span>
      <span class="mini-reading-pet-name" data-pet-label>刘看山</span>
    </button>
  </section>`;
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
