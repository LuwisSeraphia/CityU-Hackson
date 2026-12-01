import { mountWritingDesk, mountCrystalCabinet } from './AtlasModels.js';
import { icon } from '../ui/icons.js';
import { documentReadingBlocks } from './readingAnchors.js';
import { renderDocumentReading } from './DocumentReadingView.js';
import { removeOriginal, saveOriginal } from './OriginalDocumentStore.js';
import { mountPdfReader } from './PdfReadingView.js';
import { mountWordReader } from './WordReadingView.js';
import { bindLibraryFile, libraryDocumentType, libraryEntries, libraryHome, libraryRows } from './KnowledgeLibraryView.js';
import { trackReading } from './ReadingProgress.js';
import { MiniMeCardStore } from './MiniMeCards.js';
import { MiniMeView } from './MiniMeView.js';
import { bindMiniMeSelection } from './MiniMeSelection.js';
import { ZhihuReadingLauncher } from './ZhihuReadingLauncher.js';
import { paintOctahedron } from './octahedron.js';
import { KnowledgeGraphView } from './KnowledgeGraphView.js';
import { graphPageSize, graphTagKey, requestKnowledge } from './knowledgeGraphData.js';
import { escapeText } from '../ui/WorkspacePanel.js';
import { categoryColor, suggestCategory } from './KnowledgeStore.js';

const symbols = {
  filter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 6h16M7 12h10m-7 6h4"/><circle cx="8" cy="6" r="1.4" fill="currentColor"/><circle cx="15" cy="12" r="1.4" fill="currentColor"/></svg>',
  import: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 15V3m-4 4 4-4 4 4M4 14v6h16v-6"/></svg>',
  pen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m4 20 4.5-1 11-11a2.1 2.1 0 0 0-3-3l-11 11L4 20ZM14.5 7l3 3M12 20h8"/></svg>',
  graph: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m8 10 8-4M8 14l8 4"/><circle cx="5" cy="12" r="3"/><circle cx="18" cy="5" r="3"/><circle cx="18" cy="19" r="3"/></svg>',
  library: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 4h4v15H4zM10 4h4v15h-4zM16 5l3-1 4 14-3 1zM2 21h21"/></svg>',
};
export const knowledgeReuseRoute = '#knowledge-reuse';

export class KnowledgePanel {
  constructor(knowledge, agents, onRetrieve, notify, readingMemory) {
    Object.assign(this, { knowledge, agents, onRetrieve, notify, readingMemory, view: 'graph', query: '', category: '', graphPage: 0 });
    this.miniMe = new MiniMeView({
      cards: new MiniMeCardStore(knowledge, readingMemory), notify,
      onTab: tab => this.showLibraryTab(tab),
      onSource: card => this.openMiniMeSource(card),
    });
    this.root = document.createElement('section');
    this.root.className = 'knowledge-page'; this.root.hidden = true;
    this.root.setAttribute('aria-label', 'Knowledge Atlas');
    Object.defineProperty(this.root, 'open', { get: () => !this.root.hidden });
    this.root.close = () => this.close();
    document.querySelector('.app-shell').append(this.root);
  }
  open(mode = 'all', readingId, view = 'graph') {
    this.stopReading();
    this.previousFocus = document.activeElement;
    this.root.setAttribute('aria-label', mode === 'zhihu' ? '阅读角' : 'Knowledge Atlas');
    this.mode = mode; this.editor = null; this.selectedId = null;
    if (mode === 'zhihu') {
      this.readingId = readingId ?? null;
      this.deferOriginalResume = Boolean(readingId);
    } else {
      this.view = view;
      this.graphPage = 0;
    }
    this.root.hidden = false;
    document.body.classList.add('knowledge-mode');
    this.render();
    this.root.querySelector('[data-close]')?.focus();
  }
  openCategory(category) {
    if (!this.knowledge.categories.includes(category)) return false;
    this.category = category; this.query = ''; this.graphTag = null;
    this.open('all', undefined, 'library'); return true;
  }
  close() {
    if (!this.root.open) return;
    this.updateReuseRoute(false);
    this.stopReading();
    this.atlasTransition?.cancel();
    cancelAnimationFrame(this.crystalFrame);
    this.cancelLibraryImport?.();
    this.graph?.dispose();
    this.graph = null;
    this.root.hidden = true; document.body.classList.remove('knowledge-mode');
    this.onClose?.();
    if (this.previousFocus?.isConnected) this.previousFocus.focus();
  }
  color(category) { return categoryColor(category, Math.max(0, this.knowledge.categories.indexOf(category))); }
  options(value) { return this.knowledge.categories.map(c => `<option ${c === value ? 'selected' : ''}>${escapeText(c)}</option>`).join(''); }
  persistNotice() { if (!this.knowledge.persisted) this.notify('Storage is unavailable. Changes last for this session only.'); }
  render() {
    this.atlasTransition?.cancel();
    cancelAnimationFrame(this.crystalFrame);
    this.cancelLibraryImport?.();
    this.cancelLibraryImport = null;
    this.stopReading();
    this.graph?.dispose();
    this.graph = null;
    this.root.classList.toggle('zhihu-web-window', this.mode === 'zhihu');
    this.root.classList.toggle('knowledge-atlas', this.mode !== 'zhihu');
    if (this.mode === 'zhihu') { this.renderZhihu(); return; }
    this.root.onkeydown = null;
    this.root.dataset.atlasMode = this.view;
    this.root.innerHTML = `
      <header class="knowledge-header atlas-header">
        <div class="atlas-title"><h1 aria-label="Knowledge Atlas">Knowledge Atlas <span>${this.knowledge.documents.length} entries</span></h1></div>
        <div class="atlas-actions">
          <details class="atlas-categories">
            <summary class="atlas-icon" aria-label="Shelves" title="Shelves">${symbols.filter}</summary>
            <div class="knowledge-categories atlas-menu" aria-label="Shelves"></div>
          </details>
          <button data-import class="atlas-icon" aria-label="Import text or Markdown" title="Import">${symbols.import}</button>
          <button data-desk type="button" class="atlas-icon" aria-label="Writing desk" title="Writing desk" aria-pressed="false">${symbols.pen}</button>
          <div class="knowledge-modes" role="group" aria-label="Atlas views">
            ${['graph', 'library'].map(v => {
              const label = v === 'graph' ? 'Knowledge graph' : 'Library';
              return `<button type="button" data-view="${v}" aria-label="${label}" aria-pressed="${this.view === v}" title="${label}">${symbols[v]}</button>`;
            }).join('')}
          </div>
          <button data-close class="atlas-icon atlas-exit" aria-label="Return to office" title="Return to office">×</button>
        </div>
      </header>
      <div class="knowledge-body">
        <div class="knowledge-main"><div class="knowledge-view"></div></div>
        <div class="atlas-reader-veil" aria-hidden="true"></div>
        <aside class="knowledge-detail" hidden aria-label="Entry details"></aside>
      </div>
      <button type="button" class="atlas-crystal" data-open-crystal aria-expanded="false" aria-controls="atlas-search-tray" aria-label="Open search" title="Search the atlas"><canvas width="144" height="144" aria-hidden="true"></canvas></button>
      <section class="atlas-search-tray" id="atlas-search-tray" aria-labelledby="atlas-search-title" hidden>
        <header><h2 id="atlas-search-title">Search the atlas</h2><button type="button" class="atlas-icon" data-close-crystal aria-label="Close search">×</button></header>
        <form class="atlas-search-form" role="search">
          <label class="knowledge-searchbox">${icon('search')}<input type="search" aria-label="Search the atlas" placeholder="Title, text or tag" value="${escapeText(this.query)}"></label>
          <button type="submit" class="knowledge-primary">View results</button>
        </form>
        <details class="atlas-partner-search"><summary>Search with an agent</summary>
          <form class="workspace-form" id="knowledge-search"><label>Agent<select name="agent">${this.agents.map(a => `<option value="${a.id}">${escapeText(a.name)}</option>`).join('')}</select></label><label>Query<input name="query" required maxlength="240" placeholder="What would you like to find?"></label><button class="knowledge-primary">Find entries</button></form>
        </details>
        <div class="knowledge-results" aria-live="polite"></div>
      </section>
      <div class="atlas-sweep" aria-hidden="true"><i></i><b></b></div>`;
    const crystal = this.root.querySelector('[data-open-crystal]');
    const tray = this.root.querySelector('.atlas-search-tray');
    const search = tray.querySelector('input[type="search"]');
    const setSearchOpen = open => {
      tray.hidden = !open;
      crystal.setAttribute('aria-expanded', String(open));
      crystal.setAttribute('aria-label', open ? 'Close search' : 'Open search');
      if (open) {
        tray.querySelector('.atlas-partner-search').open = false;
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
      if (this.atlasTransition) return;
      if (this.view === 'desk') this.switchAtlasView(this.deskReturnView);
      else {
        this.deskReturnView = this.view;
        this.switchAtlasView('desk');
      }
    };
    this.root.querySelector('[data-close]').onclick = () => this.close();
    this.root.querySelectorAll('[data-view]').forEach(button => {
      button.onclick = () => this.switchAtlasView(button.dataset.view);
    });
    search.oninput = () => {
      this.query = search.value;
      this.graphTag = null;
      this.graphPage = 0;
      this.renderView();
      this.renderDetail();
    };
    this.root.querySelector('[data-import]').onclick = () => this.importFiles();
    this.root.querySelector('#knowledge-search').onsubmit = e => {
      e.preventDefault(); const data = new FormData(e.target);
      const result = this.onRetrieve(data.get('agent'), data.get('query'));
      if (result?.hits?.length) { this.close(); this.showResults(result.hits); }
    };
    this.renderCategories(); this.renderView(); this.renderDetail();
    if (this.lastHits) this.showResults(this.lastHits);
  }
  async switchAtlasView(view) {
    if (this.atlasTransition) {
      this.pendingView = view;
      return;
    }
    if (view === this.view) return;
    const deskChange = view === 'desk' || this.view === 'desk';
    const applyView = () => {
      this.editor = null;
      this.selectedId = null;
      this.view = view;
      this.graphPage = 0;
      this.root.dataset.atlasMode = view;
      this.root.querySelectorAll('[data-view]').forEach(button => {
        button.setAttribute('aria-pressed', String(button.dataset.view === view));
      });
      this.root.querySelector('[data-desk]').setAttribute('aria-pressed', String(view === 'desk'));
      if (view === 'desk') {
        this.root.querySelector('.atlas-search-tray').hidden = true;
        this.root.querySelector('[data-open-crystal]').setAttribute('aria-expanded', 'false');
      }
      this.renderView();
      this.renderDetail();
    };
    if (deskChange || matchMedia('(prefers-reduced-motion: reduce)').matches || !this.root.animate) {
      applyView();
      return;
    }
    const sweep = this.root.querySelector('.atlas-sweep');
    sweep.dataset.direction = view;
    sweep.classList.add('is-running');
    let animation = sweep.animate([
      { opacity: 0 },
      { opacity: 1 },
    ], { duration: 460, easing: 'ease-in', fill: 'forwards' });
    this.atlasTransition = animation;
    try {
      await animation.finished;
      applyView();
      animation.cancel();
      animation = sweep.animate([
        { opacity: 0.9, transform: 'scale(1)', filter: 'brightness(1.3)' },
        { opacity: 0, transform: 'scale(1.12)', filter: 'brightness(0.78)' },
      ], { duration: 560, easing: 'cubic-bezier(.2,.7,.25,1)' });
      this.atlasTransition = animation;
      await animation.finished;
    } catch {
      // Opening a different workspace cancels its in-flight visual transition.
    } finally {
      animation.cancel();
      sweep.classList.remove('is-running');
      if (this.atlasTransition === animation) {
        this.atlasTransition = null;
        const pending = this.pendingView;
        this.pendingView = null;
        if (pending && this.root.open && sweep.isConnected) this.switchAtlasView(pending);
      }
    }
  }
  renderCategories() {
    const target = this.root.querySelector('.knowledge-categories');
    if (this.category && !this.knowledge.categories.includes(this.category)) this.category = '';
    this.onCategoryChange?.(this.category);
    target.innerHTML = `<button data-category="" aria-pressed="${!this.category}">All shelves <small>${this.knowledge.documents.length}</small></button>${this.knowledge.categories.map(c => `<button data-category="${escapeText(c)}" aria-pressed="${this.category === c}" style="--category-color:${this.color(c)}"><i></i>${escapeText(c)} <small>${this.knowledge.documents.filter(d => d.category === c).length}</small></button>`).join('')}`;
    const menu = target.closest('details');
    target.querySelectorAll('[data-category]').forEach(button => button.onclick = () => {
      this.category = button.dataset.category;
      this.graphPage = 0;
      menu.open = false;
      this.renderCategories();
      this.renderView();
      menu.querySelector('summary').focus();
    });
  }
  filtered() {
    const q = this.query.trim().toLowerCase();
    return this.knowledge.recent(Infinity).filter(d => {
      if (this.category && d.category !== this.category) return false;
      if (this.graphTag) return d.tags.some(tag => graphTagKey(tag) === this.graphTag);
      return `${d.title} ${d.text} ${d.tags.join(' ')} ${d.category}`.toLowerCase().includes(q);
    });
  }
  renderView(selectedNode, dome = false) {
    const target = this.root.querySelector('.knowledge-view'); if (!target) return;
    this.graph?.dispose();
    this.graph = null;
    const docs = this.filtered();
    const categoryControl = this.root.querySelector('.atlas-categories summary');
    const categoryLabel = this.category ? `Shelf · ${this.category}` : 'Shelves';
    categoryControl.setAttribute('aria-label', categoryLabel);
    categoryControl.title = categoryLabel;
    categoryControl.closest('details').classList.toggle('is-filtered', Boolean(this.category));
    if (this.view === 'desk') {
      target.innerHTML = '<section class="atlas-writing-desk" aria-label="Writing desk"><h2>Writing desk</h2></section>';
      mountWritingDesk(target.firstElementChild, editor => {
        this.editor = editor;
        this.selectedId = null;
        this.renderDetail();
      });
      return;
    }
    if (!docs.length) {
      target.innerHTML = `<div class="knowledge-empty"><span>${symbols[this.view]}</span><h2>${this.query ? 'No matching entries' : 'Your collection starts here'}</h2><p>${this.query ? 'Try another keyword or shelf.' : 'Add your first entry.'}</p><button class="knowledge-primary" data-empty-add>Add entry</button>${!this.knowledge.documents.length ? '<button class="knowledge-secondary" data-examples>Load sample entries</button>' : ''}</div>`;
      target.querySelector('[data-empty-add]').onclick = () => { this.editor = 'new'; this.selectedId = null; this.renderDetail(); };
      const examples = target.querySelector('[data-examples]');
      if (examples) examples.onclick = () => { const count = this.knowledge.addExamples(); this.query = ''; this.graphTag = null; this.category = ''; this.render(); this.persistNotice(); this.notify(`Added ${count} sample entries.`); };
      return;
    }
    if (this.view === 'graph') {
      this.graphPage = Math.min(this.graphPage, Math.ceil(docs.length / graphPageSize) - 1);
      this.graph = new KnowledgeGraphView(target, docs, this.graphPage, {
        dome,
        overrides: this.knowledge.graphOverrides,
        setRelation: (a, b, linked) => {
          this.knowledge.setGraphRelation(a, b, linked);
          this.persistNotice();
        },
        openDocument: id => this.openKnowledgeDetail(id),
        turnPage: (page, id, mode = this.graph.dome) => { this.graphPage = page; this.renderView(id, mode); },
        filterTag: label => {
          this.query = label;
          this.graphTag = graphTagKey(label);
          this.graphPage = 0;
          this.root.querySelector('input[type="search"]').value = label;
          this.renderView();
          this.root.querySelector('[data-open-crystal]').focus();
        },
      });
      if (selectedNode && this.graph.nodes.has(selectedNode)) this.graph.select(selectedNode);
      return;
    }
    const categories = this.category ? [this.category] : this.knowledge.categories;
    target.innerHTML = `<div class="atlas-library"><header class="atlas-library-header"><h2>Library</h2><span>${docs.length} entries</span></header>
      <div class="library-shelves atlas-shelves">${categories.map((category, index) => {
        const items = docs.filter(doc => doc.category === category);
        if (this.query && !items.length) return '';
        return `<section class="library-section atlas-shelf" style="--shelf-index:${Math.min(index, 7)}">
          <h3>${escapeText(category)}<small>${items.length}</small></h3>
          <div class="atlas-bookcase">
            <div class="atlas-books">${items.map((doc, bookIndex) => `<button type="button" class="atlas-book" data-doc="${escapeText(doc.id)}" aria-label="${escapeText(doc.title)}" style="--book-style:${bookIndex % 4}">
              <span class="atlas-book-model" aria-hidden="true"><span class="atlas-book-spine">${escapeText(doc.title)}</span><i class="atlas-book-cover"></i><i class="atlas-book-pages"></i></span>
            </button>`).join('') || '<p class="category-empty">This shelf is empty.</p>'}</div>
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
    this.stopReading();
    const target = this.root.querySelector('.knowledge-detail'); if (!target) return;
    const doc = this.knowledge.documents.find(d => d.id === this.selectedId);
    const reading = this.view === 'library' && Boolean(doc) && !this.editor;
    this.root.classList.toggle('is-library-reading', reading);
    for (const element of this.root.querySelectorAll('.knowledge-main, .atlas-header, .atlas-crystal, .atlas-search-tray')) element.inert = reading;
    target.hidden = !doc && !this.editor;
    this.root.classList.toggle('has-detail', !target.hidden);
    target.classList.toggle('atlas-paper-form', Boolean(this.editor));
    if (target.hidden) return;
    const close = '<button data-detail-close class="detail-close" aria-label="Close details">×</button>';
    target.scrollTop = 0;
    if (this.editor === 'categories') {
      target.innerHTML = `${close}<small class="knowledge-eyebrow">ARCHIVE</small><h2>Manage shelves</h2><p class="detail-muted">Renaming a shelf updates its entries. Removing it moves them to 待整理.</p><div class="category-edit-list">${this.knowledge.categories.map((c, i) => `<form data-rename="${i}"><input aria-label="Shelf name" value="${escapeText(c)}" maxlength="30" required ${c === '待整理' ? 'disabled' : ''}><button ${c === '待整理' ? 'disabled' : ''}>Save</button><button type="button" data-delete-category="${i}" aria-label="Remove shelf ${escapeText(c)}" ${c === '待整理' ? 'disabled' : ''}>×</button></form>`).join('')}</div><form data-new-category class="workspace-form"><label>New shelf<input name="name" maxlength="30" placeholder="e.g. Field notes" required></label><button class="knowledge-primary">Add shelf</button></form>`;
      target.querySelectorAll('[data-rename]').forEach(f => f.onsubmit = e => { e.preventDefault(); this.tryAction(() => { const old = this.knowledge.categories[Number(f.dataset.rename)]; const next = f.querySelector('input').value; this.knowledge.renameCategory(old, next); if (this.category === old) this.category = next.trim(); this.refresh(); }); });
      target.querySelectorAll('[data-delete-category]').forEach(b => b.onclick = () => this.tryAction(() => { const c = this.knowledge.categories[Number(b.dataset.deleteCategory)]; this.knowledge.removeCategory(c); if (this.category === c) this.category = ''; this.refresh(); }));
      target.querySelector('[data-new-category]').onsubmit = e => { e.preventDefault(); this.tryAction(() => { this.knowledge.addCategory(new FormData(e.target).get('name')); this.refresh(); }); };
    } else if (this.editor) {
      target.innerHTML = `${close}<small class="knowledge-eyebrow">MANUSCRIPT</small><h2>${doc ? 'Edit entry' : 'New entry'}</h2><form class="workspace-form" id="knowledge-add"><label>Title<input name="title" value="${escapeText(doc?.title || '')}" maxlength="120" required></label><label>Contents<textarea name="text" rows="9" maxlength="100000" ${doc?.sourceUrl ? '' : 'required'}>${escapeText(doc?.text || '')}</textarea></label><label>Shelf<select name="category">${this.options(doc?.category || this.category || '待整理')}</select></label><div class="classification-actions"><button type="button" data-suggest>Suggest shelf</button><button type="button" data-ai>Ask AI</button></div><p class="classification-status" role="status">AI sends the title and first 6,000 characters to your configured model. Review its shelf suggestion before saving.</p><label>Tags, separated by commas<input name="tags" maxlength="200" value="${escapeText(doc?.tags.join(', ') || '')}" placeholder="e.g. ideas, reading"></label><div class="classification-actions"><button type="button" data-suggest-tags>Suggest tags</button></div><div data-tag-suggestions class="knowledge-tag-suggestions"></div><p class="classification-status" role="status" data-tag-status>Find existing tags in the title and first 6,000 characters. Select a suggestion to add it.</p><button class="knowledge-primary" type="submit">${doc ? 'Save changes' : 'Save entry'} ↗</button></form>`;
      const form = target.querySelector('form');
      if (doc?.structuredBlocks) form.elements.text.readOnly = true;
      form.querySelector('[data-suggest-tags]').onclick = () => this.suggestTags(form);
      form.onsubmit = e => { e.preventDefault(); this.tryAction(() => { const data = Object.fromEntries(new FormData(form)); const saved = doc ? this.knowledge.update(doc.id, data) : this.knowledge.add(data.title, data.text, data.category, data.tags); this.selectedId = saved.id; this.editor = null; this.category = saved.category; this.query = ''; this.graphTag = null; this.graphPage = 0; this.render(); this.notify('Entry saved.'); }); };
      target.querySelector('[data-suggest]').onclick = () => { const data = new FormData(form); this.setSuggestion(form, suggestCategory(data.get('title'), data.get('text')), 'Suggested from keywords. You can choose a different shelf.'); };
      target.querySelector('[data-ai]').onclick = async e => {
        const button = e.currentTarget; const data = new FormData(form);
        if (!String(data.get('title')).trim() && !String(data.get('text')).trim()) { target.querySelector('.classification-status').textContent = 'Enter a title or some text first.'; return; }
        button.disabled = true; target.querySelector('.classification-status').textContent = 'Finding a shelf…';
        try {
          const response = await fetch('/api/knowledge/classify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: data.get('title'), text: String(data.get('text')).slice(0, 6000), categories: this.knowledge.categories }), signal: AbortSignal.timeout(55000) });
          const result = await response.json().catch(() => null);
          if (!response.ok) throw new Error(result?.error?.message || 'AI is unavailable. Try the local shelf suggestion.');
          if (typeof result?.category !== 'string' || !result.category.trim()) throw new Error('No shelf suggestion was returned. Try again.');
          if (form.isConnected) this.setSuggestion(form, result.category.trim().slice(0, 30), 'Review the suggested shelf, then save the entry.');
        } catch (error) { if (form.isConnected) target.querySelector('.classification-status').textContent = error.name === 'TimeoutError' ? 'AI timed out. Retry or use the local suggestion.' : error.message; }
        finally { button.disabled = false; }
      };
    } else if (doc) {
      target.innerHTML = `${close}<small class="detail-category" style="color:${this.color(doc.category)}">${escapeText(doc.category)} / ${doc.kind === 'zhihu' ? 'Zhihu bookmark' : 'Note'}</small><h2>${escapeText(doc.title)}</h2><div class="detail-tags">${doc.tags.map(t => `<span># ${escapeText(t)}</span>`).join('')}</div><small class="detail-muted">${doc.isExample ? 'Sample · ' : ''}${doc.text.length} characters · Saved locally</small><div class="knowledge-reading">${escapeText(doc.text || 'Open the source to read this bookmark.')}</div>${this.sourceLink(doc.sourceUrl)}<div class="detail-actions"><button data-edit class="knowledge-secondary">Edit entry</button><button data-remove class="knowledge-danger">Remove entry</button></div><div class="delete-confirm" hidden><p>Permanently remove this entry?</p><button data-confirm-remove class="knowledge-danger">Remove</button><button data-cancel-remove>Keep</button></div>`;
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
      target.querySelector('[data-edit]').onclick = () => { this.editor = 'edit'; this.renderDetail(); };
      target.querySelector('[data-remove]').onclick = () => { target.querySelector('.delete-confirm').hidden = false; };
      target.querySelector('[data-cancel-remove]').onclick = () => { target.querySelector('.delete-confirm').hidden = true; };
      target.querySelector('[data-confirm-remove]').onclick = () => { this.removeDocument(doc.id); this.selectedId = null; this.persistNotice(); this.refresh(); };
    }
    const closeDetail = () => {
      this.editor = null;
      this.selectedId = null;
      this.renderDetail();
      if (reading) this.root.querySelector('[data-doc="' + CSS.escape(doc.id) + '"]')?.focus({ preventScroll: true });
    };
    target.querySelector('[data-detail-close]').onclick = closeDetail;
    this.root.querySelector('.atlas-reader-veil').onclick = closeDetail;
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
    if (!vocabulary.size) { status.textContent = 'Add tags to an entry first to build your vocabulary.'; return; }
    button.disabled = true;
    status.textContent = 'Finding matching tags…';
    const title = form.elements.title.value;
    const text = form.elements.text.value.slice(0, 6000);
    try {
      const { suggestions } = await requestKnowledge('suggest-tags', {
        title, text,
        vocabulary: [...vocabulary.values()].slice(0, 160), existing_tags: readTags().slice(0, 8),
      }, AbortSignal.timeout(6000));
      if (!form.isConnected) return;
      if (title !== form.elements.title.value || text !== form.elements.text.value.slice(0, 6000)) {
        status.textContent = 'The entry has changed. Request fresh suggestions.';
        return;
      }
      status.textContent = suggestions.length ? 'Select a tag, then save the entry.' : 'No matching tags to add.';
      for (const { label, matched_in } of suggestions) {
        const option = document.createElement('button');
        option.type = 'button';
        option.textContent = `＋ ${label} · ${matched_in}`;
        option.onclick = () => {
          const tags = readTags();
          if (tags.length >= 8) { status.textContent = 'Use up to eight tags.'; return; }
          if (!tags.some(tag => graphTagKey(tag) === graphTagKey(label))) {
            const next = [...tags, label].join(', ');
            if (next.length > input.maxLength) { status.textContent = 'Tag length limit reached.'; return; }
            input.value = next;
          }
          option.remove();
          status.textContent = 'Tag added. Save the entry to keep it.';
          input.focus();
        };
        target.append(option);
      }
    } catch {
      if (form.isConnected) status.textContent = 'Suggestions are unavailable. You can still enter tags.';
    } finally { button.disabled = false; }
  }
  setSuggestion(form, category, message) {
    const select = form.elements.category;
    if (![...select.options].some(o => o.value === category)) select.add(new Option(category, category));
    select.value = category;
    form.querySelector('.classification-status').textContent = message;
  }
  refresh() { this.persistNotice(); const total = this.root.querySelector('.knowledge-header h1 span'); if (total) total.textContent = `${this.knowledge.documents.length} entries`; this.renderCategories(); this.renderView(); this.renderDetail(); }
  tryAction(action) { try { action(); this.persistNotice(); } catch (error) { this.notify(error.message); } }
  importFiles() {
    const input = document.createElement('input'); input.type = 'file'; input.multiple = true; input.accept = '.txt,.md,text/plain,text/markdown';
    input.onchange = async () => {
      for (const file of input.files) {
        try {
          if (file.size > 400000) throw new Error(`${file.name} exceeds the 400 KB limit.`);
          const text = await file.text(); this.knowledge.add(file.name, text, this.category || suggestCategory(file.name, text));
        } catch (error) { this.notify(error.message); }
      }
      this.persistNotice(); this.render();
    }; input.click();
  }
  renderZhihu() {
    this.root.innerHTML = libraryHome(this.zhihuQuery);
    this.libraryTab = 'library';
    this.miniMe.mount(this.root.querySelector('.mini-me-page'));
    this.root.querySelectorAll('[data-library-tab]').forEach(button => {
      button.onclick = () => this.showLibraryTab(button.dataset.libraryTab);
    });
    const form = this.root.querySelector('#library-web-form');
    const toggles = this.root.querySelectorAll('[data-library-settings], [data-web-import]');
    toggles.forEach(button => button.onclick = () => {
      form.hidden = !form.hidden;
      toggles.forEach(toggle => toggle.setAttribute('aria-expanded', String(!form.hidden)));
      if (!form.hidden) form.elements.url.focus();
    });
    this.cancelLibraryImport = bindLibraryFile(this.root, async (preview, file, isCurrent, rendered) => {
      try { await saveOriginal(preview.fileHash, file, rendered); }
      catch { throw new Error('无法保存原始文件，请检查浏览器存储权限和剩余空间。'); }
      if (!isCurrent()) return;
      const { doc, duplicate } = this.knowledge.addImportedDocument(preview);
      if (duplicate) this.notify('该文件已在阅读角中，已打开原记录');
      this.zhihuQuery = '';
      this.deferOriginalResume = false;
      this.readingId = doc.id;
      this.render();
    });
    this.root.querySelector('[data-close]').onclick = () => this.root.close();
    this.root.querySelector('.zhihu-search-bar input').oninput = event => {
      this.zhihuQuery = event.target.value; this.readingId = null; this.renderZhihuContent();
    };
    this.root.onkeydown = event => { if (event.key === 'Escape') this.root.close(); };
    form.onsubmit = event => {
      event.preventDefault(); const data = new FormData(event.target);
      try {
        const doc = this.knowledge.addWebLink(data.get('title'), data.get('url'), data.get('text'), data.get('author'));
        if (!this.knowledge.persisted) this.notify('存储已满，链接仅保留在本次会话');
        this.zhihuQuery = ''; this.readingId = doc.id; this.render();
      } catch (error) { this.notify(error.message); }
    };
    this.readingLauncher ??= new ZhihuReadingLauncher({ notify: this.notify, onSave: article => {
      const text = article.blocks.map(block => block.text).filter(Boolean).join('\n\n');
      const existing = this.knowledge.documents.find(doc => doc.kind === 'zhihu' && doc.sourceUrl === article.key);
      const saved = existing ? this.knowledge.update(existing.id, { title: article.title || '知乎阅读', text }) : this.knowledge.addZhihuLink(article.title || '知乎阅读', article.key, text);
      this.readingId = saved.id; this.zhihuQuery = ''; this.persistNotice(); this.renderZhihuContent();
      this.notify('已保存到本地知识区');
    } });
    this.root.querySelector('.zhihu-web-content').prepend(this.readingLauncher.root);
    this.renderZhihuContent();
    if (this.lastHits) this.showResults(this.lastHits);
  }
  showLibraryTab(tab) {
    if (this.mode !== 'zhihu') return;
    if (tab !== this.libraryTab && this.libraryTab === 'library') this.libraryScroll = window.scrollY;
    const reading = tab === 'library';
    this.libraryTab = tab;
    this.updateReuseRoute(tab === 'reuse');
    this.root.querySelector('.library-search').hidden = !reading;
    this.root.querySelector('.zhihu-web-content').hidden = !reading;
    this.root.querySelector('.mini-me-page').hidden = reading;
    this.root.querySelector('[data-library-settings]').hidden = !reading || Boolean(this.readingId);
    this.root.querySelectorAll('[data-library-tab]').forEach(button =>
      button.setAttribute('aria-pressed', String(button.dataset.libraryTab === tab)));
    this.miniMe.open(tab);
    window.scrollTo({ top: reading ? this.libraryScroll || 0 : 0, behavior: 'instant' });
  }
  updateReuseRoute(active) {
    if (active) history.replaceState(history.state, '', knowledgeReuseRoute);
    else if (location.hash === knowledgeReuseRoute) history.replaceState(history.state, '', location.pathname + location.search);
  }
  openMiniMeSource(card) {
    const doc = this.knowledge.documents.find(item => item.id === card.documentId);
    if (!doc) { this.notify('原文已移除，仍可查看历史摘录'); return; }
    const tab = this.libraryTab;
    this.showLibraryTab('library');
    if (this.readingId !== doc.id) {
      this.readingId = doc.id;
      this.deferOriginalResume = true;
      this.renderZhihuContent();
    }
    const article = this.root.querySelector('.zhihu-reader');
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'knowledge-secondary';
    back.textContent = '返回知识复用';
    back.onclick = () => { back.remove(); this.showLibraryTab(tab); };
    article.querySelector('.mini-source-return')?.remove();
    back.classList.add('mini-source-return');
    article.prepend(back);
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
      const index = blocks.findIndex(block => block.offset === card.offset || block.text.includes(card.quote));
      if (nodes[index]) nodes[index].scrollIntoView({ block: 'center' });
      else article.scrollIntoView({ block: 'start' });
    }
  }
  renderZhihuContent() {
    this.stopReading();
    const target = this.root.querySelector('.zhihu-reading-content');
    const selected = this.knowledge.documents.find(doc => doc.id === this.readingId);
    this.root.querySelector('.library-imports').hidden = Boolean(selected);
    this.root.querySelector('[data-library-settings]').hidden = Boolean(selected);
    if (selected) {
      this.knowledge.touch(selected.id);
      const attribution = selected.author ? ' · ' + escapeText(selected.author) : '';
      target.innerHTML = `<article class="zhihu-reader"><button class="zhihu-back">← 返回阅读角</button><h1>${escapeText(selected.title)}</h1><div class="zhihu-reader-meta">${escapeText(libraryDocumentType(selected))}${attribution} · ${selected.text.length} 字符</div><div class="zhihu-article-body">${selected.text ? escapeText(selected.text) : '<p>此资料仅保存了链接，可打开原文阅读。</p>'}</div><footer>${this.sourceLink(selected.sourceUrl)}<button data-remove="${escapeText(selected.id)}">移除资料</button></footer></article>`;
      this.startReading(selected, target.querySelector('.zhihu-article-body'), this.root.querySelector('.zhihu-web-content'));
      target.querySelector('.zhihu-back').onclick = () => { this.readingId = null; this.renderZhihuContent(); };
    } else {
      const query = (this.zhihuQuery || '').trim().toLowerCase();
      const entries = libraryEntries(this.knowledge.documents, this.readingMemory, query);
      const recent = query ? entries : entries.filter(entry => entry.lastReadAt);
      const saved = query ? [] : entries.filter(entry => !entry.lastReadAt);
      const rows = items => libraryRows(items, url => this.sourceLink(url));
      target.innerHTML = `<section><h2 class="library-list-title">${query ? '搜索结果' : '最近阅读'}</h2><div class="library-recent-list">${rows(recent) || `<p class="library-list-empty">${query ? '没有找到匹配的资料。' : '打开一份资料开始阅读，最近阅读会出现在这里。'}</p>`}</div></section>${saved.length ? `<section><h2 class="library-list-title">已保存</h2><div class="library-recent-list">${rows(saved)}</div></section>` : ''}`;
      target.querySelectorAll('[data-read]').forEach(button => button.onclick = () => {
        this.stopReading();
        this.root.querySelector('.zhihu-web-content').scrollTop = 0;
        this.deferOriginalResume = false;
        this.readingId = button.dataset.read; this.renderZhihuContent();
        const doc = this.knowledge.documents.find(item => item.id === this.readingId);
        if (doc) this.onReadingReopened?.(this.readingMemory?.unfinished(doc), target.querySelector('.zhihu-reader'));
      });
    }
    target.querySelectorAll('[data-remove]').forEach(button => button.onclick = () => {
      this.removeDocument(button.dataset.remove); this.readingId = null; this.renderZhihuContent();
    });
  }
  startReading(doc, body, container) {
    if (this.mode === 'zhihu' && doc.text) {
      this.stopMiniMeSelection = bindMiniMeSelection(body, doc, (...args) => this.miniMe.selectContext(...args));
    }
    const originalReader = doc.documentType === 'docx' ? mountWordReader
      : ['pdf', 'pptx'].includes(doc.documentType) ? mountPdfReader : null;
    if (originalReader && this.readingMemory) {
      this.stopReadingProgress = originalReader({
        doc, body, store: this.readingMemory, autoResume: !this.deferOriginalResume,
        onRecovery: this.onReadingRecovery, onStorageError: () => this.notify('无法保存阅读位置'),
      });
      this.deferOriginalResume = false;
      return;
    }
    if (!doc.text || !this.readingMemory) return;
    const paragraphs = documentReadingBlocks(doc);
    if (!paragraphs.length) return;
    const nodes = renderDocumentReading(body, doc, paragraphs);
    this.stopReadingProgress = trackReading({
      body, container, doc, paragraphs, nodes, store: this.readingMemory,
      onRecovery: this.onReadingRecovery,
      onStorageError: () => this.notify('浏览器存储不可用，续读位置仅保留在本次会话'),
    });
  }
  stopReading() {
    this.stopMiniMeSelection?.();
    this.stopMiniMeSelection = null;
    if (this.stopReadingProgress) this.onReadingStopped?.();
    this.stopReadingProgress?.();
    this.stopReadingProgress = null;
  }
  removeDocument(id) {
    this.stopReading();
    const hash = this.knowledge.documents.find(doc => doc.id === id)?.fileHash;
    this.knowledge.remove(id);
    this.readingMemory?.remove(id);
    if (hash && this.knowledge.persisted && !this.knowledge.documents.some(doc => doc.fileHash === hash)) {
      removeOriginal(hash).catch(() => this.notify('文档已移除，原件缓存未能清除。'));
    }
  }
  sourceLink(url) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return '';
      return `<a href="${escapeText(parsed.href)}" target="_blank" rel="noopener noreferrer">${this.mode === 'zhihu' ? '打开原文' : 'Open source'} ↗</a>`;
    } catch { return ''; }
  }
  showResults(hits) {
    this.lastHits = hits;
    const results = this.root.querySelector('.knowledge-results');
    if (!results) return;
    const english = this.mode !== 'zhihu';
    results.innerHTML = `<h3>${english ? 'Recent sources' : '最近检索来源'}</h3>` + hits.map((h, i) => `<article><strong>[${i + 1}] ${escapeText(h.title)} · ${english ? `Character ${h.offset + 1}` : `第 ${h.offset + 1} 字起`}</strong><p>${escapeText(h.excerpt)}</p>${this.sourceLink(h.sourceUrl)}</article>`).join('');
  }
  dispose() { this.readingLauncher?.dispose(); this.close(); this.root.remove(); }
}
