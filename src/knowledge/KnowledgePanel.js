import { mountCrystalCabinet } from './AtlasModels.js';
import { icon } from '../ui/icons.js';
import { documentReadingBlocks } from './readingAnchors.js';
import { renderDocumentReading } from './DocumentReadingView.js';
import { mountArticleAnnotations } from './ArticleAnnotations.js';
import { WritingDrafts } from './WritingDrafts.js';
import { removeOriginal, saveOriginal } from './OriginalDocumentStore.js';
import { mountPdfReader } from './PdfReadingView.js';
import { mountWordReader } from './WordReadingView.js';
import { bindLibraryFile, libraryDocumentType, libraryEntries, libraryHome, libraryRows } from './KnowledgeLibraryView.js';
import { trackReading } from './ReadingProgress.js';
import { MiniMeCardStore } from './MiniMeCards.js';
import { MiniMeView } from './MiniMeView.js';
import { bindMiniMeSelection, bindReadingPetDrag } from './MiniMeSelection.js';
import { ZhihuReadingLauncher } from './ZhihuReadingLauncher.js';
import { paintOctahedron } from './octahedron.js';
import { ReadingHighlights } from './ReadingHighlights.js';
import { ZhihuPlanetView } from './ZhihuPlanetView.js';
import { graphTagKey, requestKnowledge } from './knowledgeGraphData.js';
import { escapeText } from '../ui/WorkspacePanel.js';
import { categoryColor, suggestCategory } from './KnowledgeStore.js';

const symbols = {
  filter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 6h16M7 12h10m-7 6h4"/><circle cx="8" cy="6" r="1.4" fill="currentColor"/><circle cx="15" cy="12" r="1.4" fill="currentColor"/></svg>',
  import: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 15V3m-4 4 4-4 4 4M4 14v6h16v-6"/></svg>',
  pen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m4 20 4.5-1 11-11a2.1 2.1 0 0 0-3-3l-11 11L4 20ZM14.5 7l3 3M12 20h8"/></svg>',
  graph: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m8 10 8-4M8 14l8 4"/><circle cx="5" cy="12" r="3"/><circle cx="18" cy="5" r="3"/><circle cx="18" cy="19" r="3"/></svg>',
  library: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 4h4v15H4zM10 4h4v15h-4zM16 5l3-1 4 14-3 1zM2 21h21"/></svg>',
};
const localizedErrorMessage = (error, fallback) => /\p{Script=Han}/u.test(error?.message) ? error.message : fallback;

export const knowledgeReuseRoute = '#knowledge-reuse';

export class KnowledgePanel {
  constructor(knowledge, agents, onRetrieve, notify, readingMemory) {
    Object.assign(this, { knowledge, agents, onRetrieve, notify, readingMemory, view: 'library' });
    this.closedReaderTabs = new Set();
    this.writingDrafts = new WritingDrafts(knowledge.storage);
    this.planet = new ZhihuPlanetView(knowledge);
    this.readingHighlights = readingMemory && new ReadingHighlights(readingMemory);
    this.shelfFilters = { query: '', category: '' };
    this.miniMe = new MiniMeView({
      agents,
      cards: new MiniMeCardStore(knowledge, readingMemory, id => this.readerDocument(id)),
      onTab: tab => this.showLibraryTab(tab),
      onSource: card => this.openMiniMeSource(card),
    });
    this.root = document.createElement('section');
    this.root.className = 'knowledge-page'; this.root.hidden = true;
    this.root.setAttribute('aria-label', '知识书墙');
    Object.defineProperty(this.root, 'open', { get: () => !this.root.hidden });
    this.root.close = () => this.close();
    document.querySelector('.app-shell').append(this.root);
  }
  open(mode = 'all', readingId, view = 'library') {
    this.stopReading();
    this.previousFocus = document.activeElement;
    this.mode = mode; this.editor = null; this.selectedId = null;
    this.root.setAttribute('aria-label', this.atlasTitle(mode, view));
    if (mode === 'zhihu') {
      if (readingId) this.selectReaderArticle(readingId);
      this.deferOriginalResume = Boolean(readingId);
    } else {
      this.view = view;
    }
    this.root.hidden = false;
    document.body.classList.add('knowledge-mode');
    this.render();
    this.root.querySelector('[data-close]')?.focus();
  }
  atlasTitle(mode = this.mode, view = this.view) {
    if (mode === 'zhihu') return '写作台';
    if (view === 'graph') return '知识星球';
    return '知识书墙';
  }
  openCategory(category = '') {
    if (category && !this.knowledge.categories.includes(category)) return false;
    Object.assign(this.shelfFilters, { category, query: '' });
    this.open('all', undefined, 'library');
    this.onWallOpen?.();
    return true;
  }
  openSavedOnWall(doc) {
    if (!this.openCategory(doc.category)) return;
    this.root.querySelector(`[data-doc="${CSS.escape(doc.id)}"]`)?.focus();
  }
  close() {
    if (!this.root.open) return;
    this.updateReuseRoute(false);
    this.stopReading();
    cancelAnimationFrame(this.crystalFrame);
    this.cancelLibraryImport?.();
    this.planet.dispose();
    this.stopReadingPet?.();
    this.stopReadingPet = null;
    this.root.querySelector('.writing-dialog[open]')?.close();
    this.root.hidden = true; document.body.classList.remove('knowledge-mode');
    this.onClose?.();
    if (this.previousFocus?.isConnected) this.previousFocus.focus();
  }
  color(category) { return categoryColor(category, Math.max(0, this.knowledge.categories.indexOf(category))); }
  options(value) { return this.knowledge.categories.map(c => `<option ${c === value ? 'selected' : ''}>${escapeText(c)}</option>`).join(''); }
  persistNotice() { if (!this.knowledge.persisted) this.notify('存储不可用，修改仅在本次会话中有效。'); }
  render() {
    cancelAnimationFrame(this.crystalFrame);
    this.cancelLibraryImport?.();
    this.cancelLibraryImport = null;
    this.stopReadingPet?.();
    this.stopReadingPet = null;
    this.stopReading();
    this.planet.dispose();
    this.root.classList.toggle('zhihu-web-window', this.mode === 'zhihu');
    this.root.classList.toggle('knowledge-atlas', this.mode !== 'zhihu');
    if (this.mode === 'zhihu') { this.renderZhihu(); return; }
    this.root.onkeydown = null;
    this.root.dataset.atlasMode = this.view;
    if (this.view === 'graph') {
      this.root.classList.remove('has-detail', 'is-library-reading');
      this.planet.mount(this.root, { onClose: () => this.close(), onImport: item => this.importPlanetArticle(item),
        openSaved: id => this.open('zhihu', id), filterTag: tag => { this.shelfFilters = { category: '', query: tag }; this.open(); } });
      return;
    }
    const searchLabel = '搜索知识书墙';
    this.root.innerHTML = `
      <header class="knowledge-header atlas-header">
        <div class="atlas-title"><h1>${this.atlasTitle()} <span>${this.knowledge.documents.length} 份资料</span></h1></div>
        <div class="atlas-actions">
          <details class="atlas-categories">
            <summary class="atlas-icon" aria-label="知识分区" title="知识分区">${symbols.filter}</summary>
            <div class="knowledge-categories atlas-menu" aria-label="知识分区"></div>
          </details>
          <button data-import class="atlas-icon" aria-label="导入纯文本或 Markdown 文件" title="导入资料">${symbols.import}</button>
          <button data-desk type="button" class="atlas-icon" aria-label="写作台" title="写作台">${symbols.pen}</button>
          <button data-close class="atlas-icon atlas-exit" aria-label="返回办公室" title="返回办公室">×</button>
        </div>
      </header>
      <div class="knowledge-body">
        <div class="knowledge-main"><div class="knowledge-view"></div></div>
        <div class="atlas-reader-veil" aria-hidden="true"></div>
        <aside class="knowledge-detail" hidden aria-label="资料详情"></aside>
      </div>
      <button type="button" class="atlas-crystal" data-open-crystal aria-expanded="false" aria-controls="atlas-search-tray" aria-label="打开搜索" title="${searchLabel}"><canvas width="144" height="144" aria-hidden="true"></canvas></button>
      <section class="atlas-search-tray" id="atlas-search-tray" aria-labelledby="atlas-search-title" hidden>
        <header><h2 id="atlas-search-title">${searchLabel}</h2><button type="button" class="atlas-icon" data-close-crystal aria-label="关闭搜索">×</button></header>
        <form class="atlas-search-form" role="search">
          <label class="knowledge-searchbox">${icon('search')}<input type="search" aria-label="${searchLabel}" placeholder="标题、正文或标签" value="${escapeText(this.shelfFilters.query)}"></label>
          <button type="submit" class="knowledge-primary">查看结果</button>
        </form>
        <details class="atlas-partner-search"><summary>请伙伴检索</summary>
          <form class="workspace-form" id="knowledge-search"><label>伙伴<select name="agent">${this.agents.map(a => `<option value="${a.id}">${escapeText(a.name)}</option>`).join('')}</select></label><label>检索问题<input name="query" required maxlength="240" placeholder="请输入想查找的内容"></label><button class="knowledge-primary">检索资料</button></form>
        </details>
        <div class="knowledge-results" aria-live="polite"></div>
      </section>`;
    const crystal = this.root.querySelector('[data-open-crystal]');
    const tray = this.root.querySelector('.atlas-search-tray');
    const search = tray.querySelector('input[type="search"]');
    const partnerSearch = tray.querySelector('.atlas-partner-search');
    const setSearchOpen = open => {
      tray.hidden = !open;
      crystal.setAttribute('aria-expanded', String(open));
      crystal.setAttribute('aria-label', open ? '关闭搜索' : '打开搜索');
      if (open) {
        if (partnerSearch) partnerSearch.open = false;
        search.focus({ preventScroll: true });
      } else crystal.focus({ preventScroll: true });
    };
    crystal.onclick = () => setSearchOpen(tray.hidden);
    tray.querySelector('[data-close-crystal]').onclick = () => setSearchOpen(false);
    tray.querySelector('.atlas-search-form').onsubmit = event => {
      event.preventDefault();
      setSearchOpen(false);
    };
    this.root.onkeydown = event => {
      if (event.key === 'Escape' && this.root.classList.contains('has-detail')) {
        event.preventDefault();
        event.stopPropagation();
        this.root.querySelector('[data-detail-close]')?.click();
      } else if (event.key === 'Escape' && !tray.hidden) {
        event.stopPropagation();
        setSearchOpen(false);
      }
    };
    const context = crystal.querySelector('canvas').getContext('2d');
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    paintOctahedron(context, 0);
    const drawCrystal = time => {
      if (!motion.matches && !document.hidden) paintOctahedron(context, time / 1000);
      this.crystalFrame = requestAnimationFrame(drawCrystal);
    };
    if (!motion.matches) this.crystalFrame = requestAnimationFrame(drawCrystal);
    this.root.querySelector('[data-desk]').onclick = () => {
      this.open('zhihu');
      this.onLibraryTabChange?.('library');
    };
    this.root.querySelector('[data-close]').onclick = () => this.close();
    search.oninput = () => {
      this.shelfFilters.query = search.value;
      this.renderView();
      this.renderDetail();
    };
    const importButton = this.root.querySelector('[data-import]');
    if (importButton) importButton.onclick = () => this.importFiles();
    if (partnerSearch) partnerSearch.querySelector('form').onsubmit = e => {
      e.preventDefault(); const data = new FormData(e.target);
      const result = this.onRetrieve(data.get('agent'), data.get('query'));
      if (result?.hits?.length) { this.close(); this.showResults(result.hits); }
    };
    this.renderCategories(); this.renderView(); this.renderDetail();
    if (this.lastHits) this.showResults(this.lastHits);
  }
  renderCategories() {
    const target = this.root.querySelector('.knowledge-categories');
    if (this.shelfFilters.category && !this.knowledge.categories.includes(this.shelfFilters.category)) this.shelfFilters.category = '';
    this.onCategoryChange?.(this.shelfFilters.category);
    target.innerHTML = `<button data-category="" aria-pressed="${!this.shelfFilters.category}">全部分区 <small>${this.knowledge.documents.length}</small></button>${this.knowledge.categories.map(c => `<button data-category="${escapeText(c)}" aria-pressed="${this.shelfFilters.category === c}" style="--category-color:${this.color(c)}"><i></i>${escapeText(c)} <small>${this.knowledge.documents.filter(d => d.category === c).length}</small></button>`).join('')}`;
    const menu = target.closest('details');
    target.querySelectorAll('[data-category]').forEach(button => button.onclick = () => {
      this.shelfFilters.category = button.dataset.category;
      menu.open = false;
      this.renderCategories();
      this.renderView();
      menu.querySelector('summary').focus();
    });
  }
  filtered() {
    const q = this.shelfFilters.query.trim().toLowerCase();
    return this.knowledge.recent(Infinity).filter(d => {
      if (this.shelfFilters.category && d.category !== this.shelfFilters.category) return false;
      return `${d.title} ${d.text} ${d.tags.join(' ')} ${d.category}`.toLowerCase().includes(q);
    });
  }
  renderView(selectedNode) {
    const target = this.root.querySelector('.knowledge-view'); if (!target) return;
    const docs = this.filtered();
    const categoryControl = this.root.querySelector('.atlas-categories summary');
    const categoryLabel = this.shelfFilters.category ? `分区 · ${this.shelfFilters.category}` : '知识分区';
    categoryControl.setAttribute('aria-label', categoryLabel);
    categoryControl.title = categoryLabel;
    categoryControl.closest('details').classList.toggle('is-filtered', Boolean(this.shelfFilters.category));
    if (!docs.length) {
      target.innerHTML = `<div class="knowledge-empty"><span>${symbols[this.view]}</span><h2>${this.shelfFilters.query ? '未找到匹配的资料' : '这里还没有资料'}</h2><p>${this.shelfFilters.query || this.shelfFilters.category ? '试试其他关键词或分区。' : '添加第一份资料。'}</p><button class="knowledge-primary" data-empty-add>添加资料</button>${!this.knowledge.documents.length ? '<button class="knowledge-secondary" data-examples>加载示例资料</button>' : ''}</div>`;
      const add = target.querySelector('[data-empty-add]');
      if (add) add.onclick = () => { this.editor = 'new'; this.selectedId = null; this.renderDetail(); };
      const examples = target.querySelector('[data-examples]');
      if (examples) examples.onclick = () => { const count = this.knowledge.addExamples(); this.shelfFilters.query = ''; this.shelfFilters.category = ''; this.render(); this.persistNotice(); this.notify(`已添加 ${count} 份示例资料。`); };
      return;
    }
    const categories = this.shelfFilters.category ? [this.shelfFilters.category] : this.knowledge.categories;
    target.innerHTML = `<div class="atlas-library"><header class="atlas-library-header"><h2>书架</h2><span>${docs.length} 份资料</span></header>
      <div class="library-shelves atlas-shelves">${categories.map((category, index) => {
        const items = docs.filter(doc => doc.category === category);
        if (this.shelfFilters.query && !items.length) return '';
        return `<section class="library-section atlas-shelf" style="--shelf-index:${Math.min(index, 7)}">
          <h3>${escapeText(category)}<small>${items.length}</small></h3>
          <div class="atlas-bookcase">
            <div class="atlas-books">${items.map((doc, bookIndex) => `<button type="button" class="atlas-book" data-doc="${escapeText(doc.id)}" aria-label="${escapeText(doc.title)}" style="--book-style:${bookIndex % 4}">
              <span class="atlas-book-model" aria-hidden="true"><span class="atlas-book-spine">${escapeText(doc.title)}</span><i class="atlas-book-cover"></i><i class="atlas-book-pages"></i></span>
            </button>`).join('') || '<p class="category-empty">这个分区还没有资料。</p>'}</div>
          </div>
        </section>`;
      }).join('')}</div></div>`;
    target.querySelectorAll('.atlas-bookcase').forEach(mountCrystalCabinet);
    target.querySelectorAll('[data-doc]').forEach(book => {
      book.onclick = () => this.openKnowledgeDetail(book.dataset.doc);
    });
  }
  openKnowledgeDetail(id) {
    this.selectedId = id;
    this.editor = null;
    this.knowledge.touch(id);
    this.persistNotice();
    this.renderDetail();
  }
  renderDetail() {
    const writing = this.mode === 'zhihu';
    if (!writing) this.stopReading();
    const target = this.root.querySelector('.knowledge-detail'); if (!target) return;
    const doc = this.knowledge.documents.find(d => d.id === this.selectedId);
    const reading = this.view === 'library' && Boolean(doc) && !this.editor;
    this.root.classList.toggle('is-library-reading', reading);
    for (const element of this.root.querySelectorAll('.knowledge-main, .atlas-header, .atlas-crystal, .atlas-search-tray')) element.inert = reading;
    const hasDetail = Boolean(doc || this.editor);
    if (writing) {
      if (!hasDetail) { target.close(); return; }
    } else {
      target.hidden = !hasDetail;
      this.root.classList.toggle('has-detail', hasDetail);
      target.classList.toggle('atlas-paper-form', Boolean(this.editor));
      if (!hasDetail) return;
    }
    const close = '<button type="button" data-detail-close class="detail-close" aria-label="关闭详情">×</button>';
    target.scrollTop = 0;
    if (this.editor === 'categories') {
      target.innerHTML = `${close}<h2 id="writing-dialog-title">管理分区</h2><p class="detail-muted">重命名分区会同步更新资料的分区。移除分区后，其中的资料将移至「待整理」。</p><div class="category-edit-list">${this.knowledge.categories.map((c, i) => `<form data-rename="${i}"><input aria-label="分区名称" value="${escapeText(c)}" maxlength="30" required ${c === '待整理' ? 'disabled' : ''}><button ${c === '待整理' ? 'disabled' : ''}>保存</button><button type="button" data-delete-category="${i}" aria-label="移除分区「${escapeText(c)}」" ${c === '待整理' ? 'disabled' : ''}>×</button></form>`).join('')}</div><form data-new-category class="workspace-form"><label>新分区<input name="name" maxlength="30" placeholder="例如：实地笔记" required></label><button class="knowledge-primary">添加分区</button></form>`;
      target.querySelectorAll('[data-rename]').forEach(f => f.onsubmit = e => { e.preventDefault(); this.tryAction(() => { const old = this.knowledge.categories[Number(f.dataset.rename)]; const next = f.querySelector('input').value; this.knowledge.renameCategory(old, next); if (this.shelfFilters.category === old) this.shelfFilters.category = next.trim(); this.refresh(); }); });
      target.querySelectorAll('[data-delete-category]').forEach(b => b.onclick = () => this.tryAction(() => { const c = this.knowledge.categories[Number(b.dataset.deleteCategory)]; this.knowledge.removeCategory(c); if (this.shelfFilters.category === c) this.shelfFilters.category = ''; this.refresh(); }));
      target.querySelector('[data-new-category]').onsubmit = e => { e.preventDefault(); this.tryAction(() => { this.knowledge.addCategory(new FormData(e.target).get('name')); this.refresh(); }); };
    } else if (this.editor) {
      target.innerHTML = `${close}<h2 id="writing-dialog-title">${doc ? '编辑知识' : '新建资料'}</h2><form class="workspace-form" id="knowledge-add"><label>标题<input name="title" value="${escapeText(doc?.title || '')}" maxlength="120" required></label><label>正文<textarea name="text" rows="9" maxlength="100000" ${doc?.sourceUrl ? '' : 'required'}>${escapeText(doc?.text || '')}</textarea></label><label>分区<select name="category">${this.options(doc?.category || this.shelfFilters.category || '待整理')}</select></label><div class="classification-actions"><button type="button" data-suggest>推荐分区</button><button type="button" data-ai>请模型推荐</button></div><p class="classification-status" role="status">此操作会将标题和正文的前 6000 个字符发送给你配置的模型。请确认推荐分区后再保存。</p><label>标签（用逗号分隔）<input name="tags" maxlength="200" value="${escapeText(doc?.tags.join(', ') || '')}" placeholder="例如：灵感，阅读"></label><div class="classification-actions"><button type="button" data-suggest-tags>推荐标签</button></div><div data-tag-suggestions class="knowledge-tag-suggestions"></div><p class="classification-status" role="status" data-tag-status>在标题和正文的前 6000 个字符中匹配已有标签。点击推荐标签即可添加。</p><button class="knowledge-primary" type="submit">${writing ? '保存到写作台' : doc ? '保存修改' : '保存资料'} ↗</button></form>`;
      const form = target.querySelector('form');
      if (doc?.structuredBlocks) form.elements.text.readOnly = true;
      form.querySelector('[data-suggest-tags]').onclick = () => this.suggestTags(form);
      form.onsubmit = event => {
        event.preventDefault();
        this.tryAction(() => {
          const data = Object.fromEntries(new FormData(form));
          if (writing) {
            this.saveWritingDraft(data, doc, target);
            return;
          }
          const saved = doc ? this.knowledge.update(doc.id, data) : this.knowledge.add(data.title, data.text, data.category, data.tags);
          this.editor = null;
          this.selectedId = saved.id;
          this.shelfFilters.category = saved.category;
          this.shelfFilters.query = '';
          this.render();
          if (this.knowledge.persisted) this.notify('资料已保存。');
        });
      };
      target.querySelector('[data-suggest]').onclick = () => { const data = new FormData(form); this.setSuggestion(form, suggestCategory(data.get('title'), data.get('text')), '已根据关键词推荐分区，你可以手动修改。'); };
      target.querySelector('[data-ai]').onclick = async e => {
        const button = e.currentTarget; const data = new FormData(form);
        if (!String(data.get('title')).trim() && !String(data.get('text')).trim()) { target.querySelector('.classification-status').textContent = '请先填写标题或正文。'; return; }
        button.disabled = true; target.querySelector('.classification-status').textContent = '正在推荐分区…';
        try {
          const response = await fetch('/api/knowledge/classify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: data.get('title'), text: String(data.get('text')).slice(0, 6000), categories: this.knowledge.categories }), signal: AbortSignal.timeout(55000) });
          const result = await response.json().catch(() => null);
          if (!response.ok) throw new Error(result?.error?.message || '模型暂时不可用，请试试本地分区推荐。');
          if (typeof result?.category !== 'string' || !result.category.trim()) throw new Error('模型未返回分区建议，请重试。');
          if (form.isConnected) this.setSuggestion(form, result.category.trim().slice(0, 30), '请确认推荐分区后再保存。');
        } catch (error) { if (form.isConnected) target.querySelector('.classification-status').textContent = error.name === 'TimeoutError' ? '模型响应超时，请重试或使用本地推荐。' : localizedErrorMessage(error, '分区推荐失败，请重试或使用本地推荐。'); }
        finally { button.disabled = false; }
      };
    } else if (doc) {
      target.innerHTML = `${close}<small class="detail-category" style="color:${this.color(doc.category)}">${escapeText(doc.category)} / ${doc.kind === 'zhihu' ? '知乎收藏' : '笔记'}</small><h2>${escapeText(doc.title)}</h2><div class="detail-tags">${doc.tags.map(t => `<span># ${escapeText(t)}</span>`).join('')}</div><small class="detail-muted">${doc.isExample ? '示例 · ' : ''}${doc.text.length} 字符 · 已保存在本地</small><div class="knowledge-reading">${escapeText(doc.text || '请打开原文阅读。')}</div>${this.sourceLink(doc.sourceUrl)}${this.view === 'graph' ? '' : '<div class="detail-actions"><button data-edit class="knowledge-secondary">编辑知识</button><button data-remove class="knowledge-danger">移除资料</button></div><div class="delete-confirm" hidden><p>永久移除这份资料？</p><button data-confirm-remove class="knowledge-danger">移除</button><button data-cancel-remove>保留</button></div>'}`;
      const linked = this.knowledge.relationIndex().get('document:' + doc.id)?.links || [];
      if (linked.length) {
        const related = document.createElement('p');
        related.className = 'detail-muted';
        related.textContent = '星球连线 · ' + linked.map(node => node.type + '「' + node.label + '」').join('、');
        target.querySelector('.detail-tags').after(related);
      }
      if (reading) {
        const titlePage = document.createElement('section');
        titlePage.className = 'atlas-title-leaf';
        titlePage.append(...target.querySelectorAll('.detail-category, h2, .detail-tags, .detail-muted'));
        const textPage = document.createElement('section');
        textPage.className = 'atlas-text-leaf';
        const closeButton = target.querySelector('[data-detail-close]');
        textPage.append(...[...target.children].filter(child => child !== closeButton));
        target.append(titlePage, textPage);
      }
      this.startReading(doc, target.querySelector('.knowledge-reading'), target);
      if (this.view !== 'graph') {
        target.querySelector('[data-edit]').onclick = () => { this.editor = 'edit'; this.renderDetail(); };
        target.querySelector('[data-remove]').onclick = () => { target.querySelector('.delete-confirm').hidden = false; };
        target.querySelector('[data-cancel-remove]').onclick = () => { target.querySelector('.delete-confirm').hidden = true; };
        target.querySelector('[data-confirm-remove]').onclick = () => { this.removeDocument(doc.id); this.selectedId = null; this.persistNotice(); this.refresh(); };
      }
    }
    const closeDetail = () => {
      this.editor = null;
      this.selectedId = null;
      this.renderDetail();
      if (reading) this.root.querySelector('[data-doc="' + CSS.escape(doc.id) + '"]')?.focus({ preventScroll: true });
    };
    target.querySelector('[data-detail-close]').onclick = closeDetail;
    if (writing) {
      if (!target.open) target.showModal();
      target.oncancel = event => { event.preventDefault(); closeDetail(); };
      target.onkeydown = event => { if (event.key === 'Escape') event.stopPropagation(); };
    } else this.root.querySelector('.atlas-reader-veil').onclick = closeDetail;
    target.querySelector('input, textarea, [data-detail-close]')?.focus();
  }
  async suggestTags(form) {
    const status = form.querySelector('[data-tag-status]');
    const target = form.querySelector('[data-tag-suggestions]');
    const button = form.querySelector('[data-suggest-tags]');
    const input = form.elements.tags;
    const readTags = () => input.value.split(/[,，]/).map(tag => tag.trim().slice(0, 24)).filter(Boolean);
    const vocabulary = new Map();
    for (const doc of this.knowledge.recent(Infinity)) {
      for (const tag of doc.tags) {
        const label = tag.trim().slice(0, 24);
        const key = graphTagKey(label);
        if (key && key !== '示例' && !vocabulary.has(key)) vocabulary.set(key, label);
      }
      if (vocabulary.size >= 160) break;
    }
    target.replaceChildren();
    if (!vocabulary.size) { status.textContent = '请先给已有资料添加标签。'; return; }
    button.disabled = true;
    status.textContent = '正在匹配标签…';
    const title = form.elements.title.value;
    const text = form.elements.text.value.slice(0, 6000);
    try {
      const { suggestions } = await requestKnowledge('suggest-tags', {
        title, text,
        vocabulary: [...vocabulary.values()].slice(0, 160), existing_tags: readTags().slice(0, 8),
      }, AbortSignal.timeout(6000));
      if (!form.isConnected) return;
      if (title !== form.elements.title.value || text !== form.elements.text.value.slice(0, 6000)) {
        status.textContent = '资料内容已更改，请重新获取推荐。';
        return;
      }
      status.textContent = suggestions.length ? '请选择标签，再保存资料。' : '没有可添加的匹配标签。';
      for (const { label, matched_in } of suggestions) {
        const option = document.createElement('button');
        option.type = 'button';
        option.textContent = `＋ ${label} · ${matched_in}`;
        option.onclick = () => {
          const tags = readTags();
          if (tags.length >= 8) { status.textContent = '最多可添加八个标签。'; return; }
          if (!tags.some(tag => graphTagKey(tag) === graphTagKey(label))) {
            const next = [...tags, label].join(', ');
            if (next.length > input.maxLength) { status.textContent = '标签总长度已达上限。'; return; }
            input.value = next;
          }
          option.remove();
          status.textContent = '标签已添加，保存资料后生效。';
          input.focus();
        };
        target.append(option);
      }
    } catch {
      if (form.isConnected) status.textContent = '暂时无法推荐标签，可以手动填写。';
    } finally { button.disabled = false; }
  }
  setSuggestion(form, category, message) {
    const select = form.elements.category;
    if (![...select.options].some(o => o.value === category)) select.add(new Option(category, category));
    select.value = category;
    form.querySelector('.classification-status').textContent = message;
  }
  refresh() { this.persistNotice(); if (this.mode === 'zhihu') { this.renderDetail(); return; } const total = this.root.querySelector('.knowledge-header h1 span'); if (total) total.textContent = `${this.knowledge.documents.length} 份资料`; this.renderCategories(); this.renderView(); this.renderDetail(); }
  tryAction(action) { try { action(); this.persistNotice(); } catch (error) { this.notify(localizedErrorMessage(error, '操作失败，请重试。')); } }
  importFiles() {
    const input = document.createElement('input'); input.type = 'file'; input.multiple = true; input.accept = '.txt,.md,text/plain,text/markdown';
    input.onchange = async () => {
      for (const file of input.files) {
        try {
          if (file.size > 400000) throw new Error(`${file.name} 超过 400 KB 的大小限制。`);
          const text = await file.text(); this.knowledge.add(file.name, text, this.shelfFilters.category || suggestCategory(file.name, text));
        } catch (error) { this.notify(localizedErrorMessage(error, '操作失败，请重试。')); }
      }
      this.persistNotice(); this.render();
    }; input.click();
  }
  importPlanetArticle(item) {
    try {
      const { doc, duplicate } = this.knowledge.addZhihuResult(item);
      this.persistNotice();
      this.open('zhihu', doc.id);
      this.onLibraryTabChange?.('library');
      if (this.knowledge.persisted) this.notify(duplicate ? '已打开写作台中的资料' : '已导入写作台');
    } catch (error) {
      this.notify(localizedErrorMessage(error, '无法导入这条知乎内容。'));
    }
  }
  renderZhihu() {
    this.root.innerHTML = libraryHome(this.zhihuQuery, this.agents);
    this.libraryTab = 'library';
    this.miniMe.mount(this.root.querySelector('.mini-me-page'));
    this.mountReadingPet();
    this.root.querySelectorAll('[data-writing-action]').forEach(button => {
      button.onclick = () => {
        this.editor = button.dataset.writingAction;
        this.selectedId = null;
        this.renderDetail();
      };
    });
    const form = this.root.querySelector('#library-web-form');
    const importToggle = this.root.querySelector('[data-library-settings]');
    importToggle.onclick = () => this.openReaderImport();
    const webImport = this.root.querySelector('[data-web-import]');
    webImport.onclick = () => {
      form.hidden = !form.hidden;
      webImport.setAttribute('aria-expanded', String(!form.hidden));
      if (!form.hidden) form.elements.url.focus();
    };
    this.cancelLibraryImport = bindLibraryFile(this.root, async (preview, file, isCurrent, rendered) => {
      try { await saveOriginal(preview.fileHash, file, rendered); }
      catch { throw new Error('无法保存原始文件，请检查浏览器存储权限和剩余空间。'); }
      if (!isCurrent()) return;
      const { doc, duplicate } = this.knowledge.addImportedDocument(preview);
      if (duplicate) this.notify('该文件已在写作台中，已打开原记录');
      this.zhihuQuery = '';
      this.deferOriginalResume = false;
      this.selectReaderArticle(doc.id);
      this.render();
    });
    this.root.querySelector('[data-close]').onclick = () => this.root.close();
    const search = this.root.querySelector('.library-search');
    const searchInput = search.querySelector('input');
    const searchToggle = this.root.querySelector('[data-library-search-toggle]');
    searchToggle.onclick = () => {
      search.hidden = !search.hidden;
      searchToggle.setAttribute('aria-expanded', String(!search.hidden));
      if (!search.hidden) searchInput.focus();
      else if (searchInput.value) {
        searchInput.value = '';
        this.zhihuQuery = '';
        this.renderLibraryList();
      }
    };
    searchInput.oninput = () => {
      this.zhihuQuery = searchInput.value;
      this.renderLibraryList();
    };
    this.root.querySelector('[data-library-list]').onkeydown = event => {
      const tabs = [...event.currentTarget.querySelectorAll('[role=tab]')];
      const index = tabs.indexOf(event.target);
      if (index < 0) return;
      let next;
      switch (event.key) {
        case 'ArrowLeft': next = (index - 1 + tabs.length) % tabs.length; break;
        case 'ArrowRight': next = (index + 1) % tabs.length; break;
        case 'Home': next = 0; break;
        case 'End': next = tabs.length - 1; break;
        case 'Delete':
          event.preventDefault();
          this.closeReaderTab(event.target);
          return;
        default: return;
      }
      event.preventDefault();
      tabs[next].click();
    };
    this.root.onkeydown = event => { if (event.key === 'Escape') this.root.close(); };
    form.onsubmit = event => {
      event.preventDefault(); const data = new FormData(event.target);
      try {
        const doc = this.knowledge.addWebLink(data.get('title'), data.get('url'), data.get('text'), data.get('author'));
        if (!this.knowledge.persisted) this.notify('存储已满，链接仅保留在本次会话');
        this.zhihuQuery = ''; this.selectReaderArticle(doc.id); this.render();
      } catch (error) { this.notify(error.message); }
    };
    this.readingLauncher ??= new ZhihuReadingLauncher({ notify: this.notify, onSave: article => {
      const text = article.blocks.map(block => block.text).filter(Boolean).join('\n\n');
      if (!text.trim()) throw new Error('还没有读到可保存的正文，请在知乎打开完整内容后重试。');
      const existing = this.knowledge.findZhihuSource(article.key);
      const saved = existing ? this.knowledge.update(existing.id, { title: article.title || '知乎阅读', text, sourceExcerpt: false }) : this.knowledge.addZhihuLink(article.title || '知乎阅读', article.key, text);
      this.selectReaderArticle(saved.id);
      this.zhihuQuery = '';
      this.root.querySelector('.library-search input').value = '';
      this.persistNotice();
      this.renderZhihuContent();
      this.notify('已保存到本地知识区');
    } });
    this.root.querySelector('.library-imports').append(this.readingLauncher.root);
    if (!this.readerDocument(this.readingId)) this.readingId = this.readerEntries({ recent: true })[0]?.doc.id ?? null;
    this.renderZhihuContent();
    if (this.lastHits) this.showResults(this.lastHits);
  }
  showLibraryTab(tab) {
    if (this.mode !== 'zhihu') return;
    if (tab !== this.libraryTab && this.libraryTab === 'library') this.libraryScroll = window.scrollY;
    const reading = tab === 'library';
    this.libraryTab = tab;
    this.updateReuseRoute(tab === 'reuse');
    this.root.querySelector('.article-reader-layout').hidden = !reading;
    const title = reading ? '写作台' : '看山分身';
    this.root.setAttribute('aria-label', title);
    this.root.querySelector('.article-reader-title').textContent = title;
    this.root.querySelector('.writing-actions').hidden = !reading;
    this.root.querySelector('[data-close]').setAttribute('aria-label', '关闭' + title);
    this.root.querySelector('.mini-me-page').hidden = reading;
    this.onLibraryTabChange?.(tab);
    this.miniMe.open(tab);
    window.scrollTo({ top: reading ? this.libraryScroll || 0 : 0, behavior: 'instant' });
  }
  updateReuseRoute(active) {
    if (active) history.replaceState(history.state, '', knowledgeReuseRoute);
    else if (location.hash === knowledgeReuseRoute) history.replaceState(history.state, '', location.pathname + location.search);
  }
  openMiniMeSource(card) {
    const doc = this.readerDocument(card.documentId);
    if (!doc) { this.notify('原文已移除，仍可查看历史摘录'); return; }
    const tab = this.libraryTab;
    this.showLibraryTab('library');
    if (this.readingId !== doc.id || this.readerImportActive) {
      this.selectReaderArticle(doc.id);
      this.deferOriginalResume = true;
      this.renderZhihuContent();
    }
    const article = this.root.querySelector('.zhihu-reader');
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'knowledge-secondary';
    back.textContent = '返回看山分身';
    back.onclick = () => { back.remove(); this.showLibraryTab(tab); };
    article.querySelector('.mini-source-return')?.remove();
    back.classList.add('mini-source-return');
    article.prepend(back);
    this.scrollToReadingAnchor(doc, card);
  }
  scrollToReadingAnchor(doc, card) {
    const article = this.root.querySelector('.zhihu-reader');
    const page = card.page ?? card.slide;
    if (page) {
      const input = article.querySelector('.pdf-reader-toolbar input');
      const jump = () => {
        if (!input?.max) return false;
        input.value = page;
        input.dispatchEvent(new Event('change'));
        input.scrollIntoView({ block: 'nearest' });
        return true;
      };
      if (input && !jump()) {
        const observer = new MutationObserver(() => { if (jump()) observer.disconnect(); });
        observer.observe(input, { attributes: true, attributeFilter: ['max'] });
        setTimeout(() => observer.disconnect(), 5000);
      }
    } else if (doc.documentType === 'docx' && card.blockId) {
      const viewport = article.querySelector('.word-reader-viewport');
      const jump = () => {
        const scope = viewport?.firstElementChild.shadowRoot;
        const node = scope?.querySelector(`[data-mini-block-id="${CSS.escape(card.blockId)}"]`);
        node?.scrollIntoView({ block: 'center' });
        return Boolean(node);
      };
      if (!jump()) viewport?.addEventListener('word-reading-ready', jump, { once: true });
    } else {
      const nodes = article.querySelectorAll('.zhihu-article-body > p');
      const blocks = documentReadingBlocks(doc);
      let index = blocks.findIndex(block => block.id === card.blockId);
      if (index < 0) index = blocks.findIndex(block => block.offset === card.offset || block.text.includes(card.quote));
      if (nodes[index]) {
        const node = nodes[index];
        node.scrollIntoView({ block: 'center' });
        node.classList.add('reading-highlight-flash');
        setTimeout(() => node.classList.remove('reading-highlight-flash'), 1600);
      }
      else article.scrollIntoView({ block: 'start' });
    }
  }
  mountReadingPet() {
    const avatar = this.root.querySelector('.mini-reading-avatar');
    const position = this.readingPetPosition ??= {};
    let model;
    const stopDrag = bindReadingPetDrag(avatar.parentElement, position, heading => model?.turn(heading));
    let cancelled = false;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      import('./ReadingPetModel.js').then(({ mountReadingPet }) => {
        if (!cancelled) model = mountReadingPet(avatar.querySelector('canvas'), () => avatar.classList.add('has-model'), position.heading);
      }).catch(() => { /* The fallback icon remains actionable. */ });
    });
    observer.observe(avatar);
    this.stopReadingPet = () => { cancelled = true; observer.disconnect(); stopDrag(); model?.dispose(); };
  }
  bindReadingPet(doc, body) {
    const bar = this.root.querySelector('.mini-reading-tools');
    this.stopMiniMeSelection = bindMiniMeSelection(bar, body, doc,
      (...args) => this.miniMe.openAgent(...args));
  }
  selectReaderArticle(id) {
    this.closedReaderTabs.delete(id);
    this.readingId = id;
    this.readerImportActive = false;
  }
  readerDocument(id) {
    return this.writingDrafts.entries.get(id) ?? this.knowledge.documents.find(doc => doc.id === id);
  }
  readerDocuments() {
    const documents = new Map(this.knowledge.documents.map(doc => [doc.id, doc]));
    for (const [id, doc] of this.writingDrafts.entries) documents.set(id, doc);
    return [...documents.values()];
  }
  saveWritingDraft(values, original, dialog) {
    const { doc, persisted } = this.writingDrafts.save(values, original);
    dialog?.close();
    this.editor = null;
    this.selectReaderArticle(doc.id);
    this.deferOriginalResume = false;
    this.renderZhihuContent();
    this.focusReaderTab();
    this.notify(persisted ? '草稿已保存到写作台。' : '浏览器无法保存，草稿暂留在本次会话。');
  }
  publishWritingDraft(draft) {
    const existing = this.knowledge.documents.find(doc => doc.id === draft.id);
    const category = this.knowledge.categories.includes(draft.category) ? draft.category : '待整理';
    const tags = draft.tags.join(', ');
    const saved = existing
      ? this.knowledge.update(draft.id, { title: draft.title, text: existing.structuredBlocks ? undefined : draft.text, category, tags })
      : this.knowledge.add(draft.title, draft.text, category, tags, { id: draft.id, source: draft });
    if (!this.knowledge.persisted) return;
    const cleared = this.writingDrafts.remove(draft.id);
    this.openSavedOnWall(saved);
    this.notify(cleared ? '已存入知识库。' : '已存入知识库，写作台草稿缓存暂时无法清除。');
  }
  removeWritingDraft(doc) {
    this.stopReading();
    if (!this.writingDrafts.remove(doc.id)) this.notify('浏览器无法同步移除草稿。');
    if (this.knowledge.documents.some(item => item.id === doc.id)) return;
    this.readingMemory?.remove(doc.id);
    this.readingHighlights?.remove(doc.id);
    if (doc.fileHash && !this.readerDocuments().some(item => item.fileHash === doc.fileHash)) {
      removeOriginal(doc.fileHash).catch(() => this.notify('文档已移除，原件缓存未能清除。'));
    }
  }
  readerEntries({ recent = false } = {}) {
    const entries = libraryEntries(this.readerDocuments(), this.readingMemory, '')
      .filter(({ doc }) => !this.closedReaderTabs.has(doc.id));
    return recent ? entries : entries.sort((a, b) => b.doc.createdAt - a.doc.createdAt || a.doc.id.localeCompare(b.doc.id));
  }
  syncReaderTabPanels() {
    const imports = this.root.querySelector('.library-imports');
    imports.hidden = !this.readerImportActive;
    this.root.querySelector('[data-reader-split]').hidden = Boolean(this.readerImportActive);
    this.root.querySelector('.knowledge-results').hidden = Boolean(this.readerImportActive);
    if (this.readerImportActive && this.readingLauncher.root.parentElement !== imports) {
      imports.append(this.readingLauncher.root);
    }
  }
  focusReaderTab() {
    const tab = this.root.querySelector('[data-library-list] [role=tab][tabindex="0"]')
      ?? this.root.querySelector('[data-library-settings]');
    tab.focus({ preventScroll: true });
    tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  openReaderImport() {
    this.readerImportOpen = true;
    this.readerImportActive = true;
    this.syncReaderTabPanels();
    this.renderLibraryList();
    this.focusReaderTab();
  }
  openReaderArticle(id) {
    const changed = this.readingId !== id;
    this.selectReaderArticle(id);
    if (changed) {
      this.deferOriginalResume = false;
      this.renderZhihuContent();
    } else {
      this.syncReaderTabPanels();
      this.renderLibraryList();
    }
    this.focusReaderTab();
  }
  closeReaderTab(tab) {
    if (tab.hasAttribute('data-reader-import')) {
      this.readerImportOpen = false;
      this.readerImportActive = false;
      this.cancelLibraryImport?.();
      this.syncReaderTabPanels();
      this.renderLibraryList();
    } else {
      const id = tab.dataset.read;
      const openIds = this.readerEntries().map(({ doc }) => doc.id);
      const index = openIds.indexOf(id);
      this.closedReaderTabs.add(id);
      if (this.readingId === id) {
        this.readingId = openIds[index + 1] ?? openIds[index - 1] ?? null;
        this.deferOriginalResume = false;
        if (!this.readingId && this.readerImportOpen) this.readerImportActive = true;
        this.renderZhihuContent();
      } else this.renderLibraryList();
    }
    this.focusReaderTab();
  }
  renderLibraryList() {
    const list = this.root.querySelector('[data-library-list]');
    const query = (this.zhihuQuery || '').trim().toLowerCase();
    const matches = query ? libraryEntries(this.readerDocuments(), this.readingMemory, query) : [];
    const empty = this.root.querySelector('[data-library-empty]');
    const results = this.root.querySelector('[data-reader-search-results]');
    // Search can also reopen documents whose tabs were closed.
    const entries = this.readerEntries();
    results.replaceChildren(...matches.map(({ doc }) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = doc.title;
      button.onclick = () => this.openReaderArticle(doc.id);
      return button;
    }));
    results.hidden = !matches.length;
    empty.textContent = '没有匹配的资料。';
    empty.hidden = !query || matches.length > 0;
    const scrollLeft = list.scrollLeft;
    list.innerHTML = libraryRows(entries, this.readingId, this.readerImportOpen, this.readerImportActive);
    list.scrollLeft = scrollLeft;
    const panel = this.root.querySelector('#article-reader-panel');
    const active = list.querySelector('[data-read][aria-selected=true]');
    if (active) panel.setAttribute('aria-labelledby', active.id);
    else panel.removeAttribute('aria-labelledby');
    list.querySelector('[data-reader-import]')?.addEventListener('click', () => this.openReaderImport());
    list.querySelectorAll('[data-read]').forEach(button => button.onclick = () => this.openReaderArticle(button.dataset.read));
    list.querySelectorAll('[data-close-reader-tab]').forEach(button => {
      button.onclick = () => this.closeReaderTab(button.previousElementSibling);
    });
  }
  renderZhihuContent() {
    this.stopReading();
    const target = this.root.querySelector('.zhihu-reading-content');
    const selected = this.readerDocument(this.readingId);
    const draft = this.writingDrafts.entries.has(this.readingId);
    this.root.querySelector('.library-imports').append(this.readingLauncher.root);
    this.syncReaderTabPanels();
    if (selected) {
      if (!draft) this.knowledge.touch(selected.id);
      const attribution = selected.author ? ' · ' + escapeText(selected.author) : '';
      target.innerHTML = `<article class="zhihu-reader">
        <div class="article-document-bar">${this.sourceLink(selected.sourceUrl)}${selected.kind === 'zhihu' && (selected.sourceExcerpt || !selected.text) ? '<button type="button" data-reader-fulltext>获取正文</button>' : ''}${draft ? '<button type="button" class="knowledge-primary" data-reader-publish>存入知识库</button>' : ''}<button type="button" data-reader-edit>编辑</button><button type="button" data-reader-remove aria-expanded="false" aria-controls="reader-remove-confirm">移除</button></div><div class="reader-remove-confirm" id="reader-remove-confirm" hidden><p>${draft ? '确定移除写作台草稿？' : '确定移除这份资料？'}</p><button type="button" class="knowledge-danger" data-remove>确认移除</button><button type="button" class="knowledge-secondary" data-reader-cancel>取消</button></div>
        <div class="article-document-content"><h1 tabindex="-1">${escapeText(selected.title)}</h1>
        <div class="zhihu-reader-meta">${escapeText(libraryDocumentType(selected))}${attribution} · ${selected.text.length} 字符${draft ? ' · 写作台草稿' : ''}</div>
        ${selected.sourceExcerpt ? '<p class="zhihu-reader-meta">知乎开放平台摘要 · 完整内容请打开原文</p>' : ''}
        <div class="zhihu-article-body">${selected.text ? escapeText(selected.text) : '<p>此资料仅保存了链接，可打开原文阅读。</p>'}</div>
        <div data-reader-fulltext-tools hidden></div></div>
      </article>`;
      const body = target.querySelector('.zhihu-article-body');
      this.startReading(selected, body, this.root.querySelector('.zhihu-web-content'));
      if (selected.text) {
        this.stopReadingHighlights = this.readingHighlights?.mount(this.root.querySelector('.reading-highlights'), selected, body);
      }
      const fulltext = target.querySelector('[data-reader-fulltext]');
      if (fulltext) fulltext.onclick = () => {
        const tools = target.querySelector('[data-reader-fulltext-tools]');
        tools.hidden = false;
        tools.append(this.readingLauncher.root);
        tools.scrollIntoView({ block: 'nearest' });
        this.readingLauncher.open(selected.sourceUrl);
      };
      const publish = target.querySelector('[data-reader-publish]');
      if (publish) publish.onclick = () => this.tryAction(() => this.publishWritingDraft(selected));
      target.querySelector('[data-reader-edit]').onclick = () => this.editLibraryArticle(selected, target);
      const confirmation = target.querySelector('#reader-remove-confirm');
      const remove = target.querySelector('[data-reader-remove]');
      const cancel = target.querySelector('[data-reader-cancel]');
      remove.onclick = () => {
        confirmation.hidden = !confirmation.hidden;
        remove.setAttribute('aria-expanded', String(!confirmation.hidden));
        if (!confirmation.hidden) cancel.focus();
      };
      cancel.onclick = () => {
        confirmation.hidden = true;
        remove.setAttribute('aria-expanded', 'false');
        remove.focus();
      };
      target.querySelector('[data-remove]').onclick = () => {
        if (draft) this.removeWritingDraft(selected);
        else this.removeDocument(selected.id);
        if (!this.readerDocument(selected.id)) this.readingId = this.readerEntries({ recent: true })[0]?.doc.id ?? null;
        this.renderZhihuContent();
      };
    } else {
      target.innerHTML = `<section class="article-reader-empty">
        ${icon('doc')}<h2>打开一篇文章</h2><p>从资料列表选择，或导入网页和本地文档。</p>
        <button type="button" class="knowledge-primary" data-empty-import>导入资料</button>
      </section>`;
      this.bindReadingPet();
      target.querySelector('[data-empty-import]').onclick = () => this.openReaderImport();
    }
    this.renderLibraryList();
  }
  editLibraryArticle(doc, target) {
    this.stopReading();
    this.bindReadingPet();
    const content = target.querySelector('.article-document-content');
    const canEditBody = !doc.structuredBlocks && !doc.fileHash;
    content.innerHTML = `<form class="workspace-form article-editor">
      <h2>编辑资料</h2>
      <label>标题<input name="title" required maxlength="120" value="${escapeText(doc.title)}"></label>
      ${canEditBody ? `<label>正文<textarea name="text" rows="12" maxlength="100000">${escapeText(doc.text)}</textarea></label>` : ''}
      <p role="status"></p>
      <div class="article-editor-actions"><button type="submit" class="knowledge-primary">保存到写作台</button><button type="button" class="knowledge-secondary" data-reader-edit-cancel>取消</button></div>
    </form>`;
    const form = content.querySelector('form');
    target.querySelector('.article-document-bar').hidden = true;
    target.querySelector('#reader-remove-confirm').hidden = true;
    form.elements.title.focus();
    form.querySelector('[data-reader-edit-cancel]').onclick = () => this.renderZhihuContent();
    form.onsubmit = event => {
      event.preventDefault();
      try {
        this.saveWritingDraft(Object.fromEntries(new FormData(form)), doc);
      } catch (error) { form.querySelector('[role=status]').textContent = localizedErrorMessage(error, '保存失败。'); }
    };
  }
  startReading(doc, body, container) {
    const inReader = this.mode === 'zhihu';
    if (inReader) this.bindReadingPet(doc, body);
    const resumeHost = inReader ? this.root.querySelector('[data-reading-resume-panel]') : null;
    const originalReader = doc.documentType === 'docx' ? mountWordReader
      : ['pdf', 'pptx'].includes(doc.documentType) ? mountPdfReader : null;
    if (originalReader && this.readingMemory) {
      this.stopReadingProgress = originalReader({
        doc, body, store: this.readingMemory, autoResume: !this.deferOriginalResume, resumeHost,
        onStorageError: () => this.notify('无法保存阅读位置'),
      });
      this.deferOriginalResume = false;
      return;
    }
    if (!doc.text || !this.readingMemory) return;
    const paragraphs = documentReadingBlocks(doc);
    if (!paragraphs.length) return;
    const nodes = renderDocumentReading(body, doc, paragraphs);
    if (inReader && !doc.structuredBlocks) {
      this.stopArticleAnnotations = mountArticleAnnotations(body, doc, paragraphs, nodes, this.readingMemory,
        () => this.notify('存储不可用，批注仅保留在本次会话'));
    }
    this.stopReadingProgress = trackReading({
      body, container, doc, paragraphs, nodes, store: this.readingMemory, resumeHost,
      onStorageError: () => this.notify('浏览器存储不可用，续读位置仅保留在本次会话'),
    });
  }
  stopReading() {
    this.stopArticleAnnotations?.();
    this.stopArticleAnnotations = null;
    this.stopMiniMeSelection?.();
    this.stopMiniMeSelection = null;
    this.stopReadingHighlights?.();
    this.stopReadingHighlights = null;
    this.stopReadingProgress?.();
    this.stopReadingProgress = null;
  }
  removeDocument(id) {
    this.stopReading();
    const hash = this.knowledge.documents.find(doc => doc.id === id)?.fileHash;
    this.knowledge.remove(id);
    if (this.writingDrafts.entries.has(id)) return;
    this.readingMemory?.remove(id);
    this.readingHighlights?.remove(id);
    if (hash && this.knowledge.persisted && !this.readerDocuments().some(doc => doc.fileHash === hash)) {
      removeOriginal(hash).catch(() => this.notify('文档已移除，原件缓存未能清除。'));
    }
  }
  sourceLink(url) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return '';
      return `<a href="${escapeText(parsed.href)}" target="_blank" rel="noopener noreferrer">打开原文 ↗</a>`;
    } catch { return ''; }
  }
  showResults(hits) {
    this.lastHits = hits;
    if (this.mode !== 'zhihu' && this.view === 'graph') return;
    const results = this.root.querySelector('.knowledge-results');
    if (!results) return;
    results.innerHTML = `<h3>最近检索来源</h3>` + hits.map((h, i) => `<article><strong>[${i + 1}] ${escapeText(h.title)} · 第 ${h.offset + 1} 个字符起</strong><p>${escapeText(h.excerpt)}</p>${this.sourceLink(h.sourceUrl)}</article>`).join('');
  }
  dispose() { this.readingLauncher?.dispose(); this.close(); this.root.remove(); }
}
