import { escapeText as e } from '../ui/WorkspacePanel.js';
import { KnowledgeGraphView } from './KnowledgeGraphView.js';
import { WorldNewsView } from './WorldNewsView.js';
import { loadSearchCenters, removeSearchCenter, saveSearchCenter, searchKey, validPlanetItems } from './ZhihuSearchCenters.js';
import { domeSearchLayout, searchClusterLayout } from './ZhihuSearchLayout.js';

const hotLabel = '知乎热榜';
const searchId = entry => 'history-' + entry.slot;
const itemId = (group, index) => group.id + '-' + index;

export class ZhihuPlanetView {
  constructor(knowledge) {
    this.knowledge = knowledge;
    this.query = '';
    this.history = loadSearchCenters();
    this.itemGroups = new Map();
    this.errors = new Map();
    this.dome = false;
    this.view = 'orbit';
  }

  mount(root, { onClose, onImport, openSaved, filterTag }) {
    this.openSaved = openSaved;
    this.filterTag = filterTag;
    this.onImport = onImport;
    this.root = root;
    root.innerHTML = `
      <div class="zhihu-planet-workspace" data-planet-dome="${this.dome}">
      <header class="knowledge-header atlas-header">
        <div class="atlas-title"><h1>知识星球 <span data-planet-source>知乎开放平台</span></h1></div>
        <div class="atlas-actions zhihu-planet-actions">
          <div class="zhihu-planet-views" role="group" aria-label="切换知识星球视图">
            <button type="button" data-planet-view="orbit" aria-pressed="false" aria-controls="zhihu-planet-graph">环绕视图</button>
            <button type="button" data-planet-view="dome" aria-pressed="false" aria-controls="zhihu-planet-graph">星空视图</button>
            <button type="button" data-planet-view="connections" aria-pressed="false" aria-controls="library-graph">书墙连线</button>
            <button type="button" data-planet-view="world" aria-pressed="false" aria-controls="world-news-layout">世界地图</button>
          </div>
          <button type="button" data-planet-list aria-expanded="false" aria-controls="zhihu-planet-feed">
            <span class="planet-list-wide">内容列表</span><span class="planet-list-narrow">列表</span><span class="planet-map-narrow" data-planet-map-label>星图</span>
          </button>
          <button type="button" class="atlas-icon atlas-exit" data-close aria-label="返回办公室">×</button>
        </div>
      </header>
      <div class="zhihu-planet-layout" data-zhihu-layout>
      <div class="zhihu-planet-graph" id="zhihu-planet-graph" data-planet-graph></div>
      <section class="zhihu-planet-feed" id="zhihu-planet-feed" aria-label="知乎内容">
        <form data-planet-search role="search"><input name="query" type="search" maxlength="120" aria-label="搜索知乎" placeholder="搜索知乎站内内容" value="${e(this.query)}" required><button type="submit">搜索</button></form>
        <div class="zhihu-planet-feed-heading"><h2></h2><div class="zhihu-planet-feed-actions">
          <button type="button" data-planet-hot hidden>返回知乎热榜</button><button type="button" data-planet-reload>刷新</button>
        </div></div>
        <p role="status" data-planet-status></p>
        <ol data-planet-items></ol>
      </section>
      </div>
      <div class="zhihu-planet-layout" data-library-layout hidden><div class="zhihu-planet-graph" id="library-graph"></div></div>
      <div class="zhihu-planet-layout" id="world-news-layout" data-news-layout hidden></div>
      </div>`;
    root.querySelector('[data-close]').onclick = onClose;
    root.querySelector('[data-planet-items]').onclick = event => {
      const button = event.target.closest('[data-planet-import]');
      if (button) this.importItem(button.dataset.planetImport);
    };
    root.querySelector('[data-planet-hot]').onclick = () => {
      this.selectCenter('hot');
    };
    root.querySelectorAll('[data-planet-view]').forEach(button => {
      button.onclick = () => this.showView(button.dataset.planetView);
    });
    root.querySelector('[data-planet-reload]').onclick = () => this.load(this.query);
    root.querySelector('[data-planet-list]').onclick = () => this.setFeedOpen(this.activeLayout().querySelector('.zhihu-planet-feed').hidden);
    root.querySelector('[data-planet-search]').onsubmit = event => {
      event.preventDefault();
      const query = new FormData(event.target).get('query').trim();
      if (query) this.load(query);
    };
    this.renderFeed();
    this.renderGraph();
    this.showView(this.view);
  }

  activeLayout() {
    return this.root.querySelector(this.view === 'world' ? '[data-news-layout]' : '[data-zhihu-layout]');
  }

  showView(view) {
    this.libraryGraph?.dispose();
    this.libraryGraph = null;
    this.view = view;
    const connections = view === 'connections';
    this.root.querySelector('[data-library-layout]').hidden = !connections;
    this.root.querySelector('[data-planet-list]').hidden = connections;
    const world = view === 'world';
    this.root.querySelector('[data-news-layout]').hidden = !world;
    this.root.querySelector('[data-zhihu-layout]').hidden = world || connections;
    if (connections) {
      this.showConnections();
      this.updateViewControls();
      return;
    }
    const layout = this.activeLayout();
    const previousFeed = layout.querySelector('.zhihu-planet-feed');
    if (world) {
      this.worldNews ??= new WorldNewsView(layout, () => this.setFeedOpen(true));
    } else {
      this.dome = view === 'dome';
      this.graph?.setDome(this.dome);
      if (!this.hot && !this.hotRequest) this.load('', { select: false });
    }
    this.updateViewControls();
    this.setFeedOpen(!this.isNarrow() && !previousFeed?.hidden);
  }

  showConnections(page = 0, selected) {
    this.libraryGraph?.dispose();
    const target = this.root.querySelector('#library-graph');
    const store = this.knowledge;
    if (!store.documents.length) {
      target.textContent = '先保存一篇文章到书墙，再连接你想一起回看的资料。';
      return;
    }
    this.libraryGraph = new KnowledgeGraphView(target, store.documents, page, {
      localOnly: true, categories: new Map(store.categories.map(name => [name, name])),
      overrides: store.graphOverrides,
      setRelation: (a, b, linked) => store.setGraphRelation(a, b, linked),
      openDocument: this.openSaved, filterTag: this.filterTag,
      turnPage: (next, id) => this.showConnections(next, id),
    });
    if (selected) this.libraryGraph.select(selected);
  }

  updateViewControls() {
    const world = this.view === 'world';
    this.root.querySelector('[data-planet-source]').textContent = world ? 'BBC News · 热点新闻' : this.view === 'connections' ? '选择节点，编辑关联' : '知乎开放平台';
    this.root.querySelector('[data-planet-map-label]').textContent = world ? '地图' : '星图';
    this.root.querySelector('.zhihu-planet-workspace').dataset.planetDome = String(!world && this.dome);
    this.root.querySelectorAll('[data-planet-view]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.planetView === this.view));
    });
  }

  isNarrow() {
    return getComputedStyle(this.root.querySelector('.planet-list-wide')).display === 'none';
  }

  setFeedOpen(open) {
    const layout = this.activeLayout();
    const feed = layout.querySelector('.zhihu-planet-feed');
    feed.hidden = !open;
    layout.classList.toggle('has-feed', open);
    const toggle = this.root.querySelector('[data-planet-list]');
    toggle.setAttribute('aria-controls', feed.id);
    toggle.setAttribute('aria-expanded', String(open));
    if (open && this.view !== 'world') this.syncFeedSelection();
  }

  selectItem(id) {
    const group = this.itemGroups.get(id)?.group;
    if (group && group.query !== this.query) this.showGroup(group.query);
    this.selectedItem = id;
    if (id !== null && this.view !== 'world' && !this.isNarrow()) this.setFeedOpen(true);
    else this.syncFeedSelection();
  }

  syncFeedSelection() {
    const list = this.root.querySelector('[data-planet-items]');
    let current;
    for (const row of list.children) {
      const selected = row.dataset.planetItem === this.selectedItem;
      row.classList.toggle('is-selected', selected);
      if (selected) {
        row.setAttribute('aria-current', 'true');
        current = row;
      } else row.removeAttribute('aria-current');
    }
    if (!current || !list.clientHeight) return;
    const bounds = list.getBoundingClientRect();
    const row = current.getBoundingClientRect();
    if (row.top < bounds.top || row.height > bounds.height) list.scrollTop += row.top - bounds.top;
    else if (row.bottom > bounds.bottom) list.scrollTop += row.bottom - bounds.bottom;
  }

  groups() {
    return [
      { id: 'hot', label: hotLabel, query: '', items: [], ...this.hot },
      ...this.history.map(entry => ({ ...entry, id: searchId(entry), label: entry.query })),
    ];
  }

  selectCenter(id) {
    const group = this.groups().find(entry => entry.id === id);
    if (!group) return false;
    this.showGroup(group.query);
    if (id === 'hot' && !this.hot && !this.hotRequest) this.load('');
    return true;
  }

  removeCenter(id) {
    const group = this.history.find(entry => searchId(entry) === id);
    if (!group?.query) return;
    if (this.searchRequest && searchKey(this.searchRequest.query) === searchKey(group.query)) {
      this.searchRequest.controller.abort();
      this.searchRequest = null;
    }
    this.history = removeSearchCenter(this.history, group.query);
    this.showGroup('');
    this.renderGraph();
    if (!this.hot && !this.hotRequest) this.load('');
    this.graph?.buttons.get('category:hot')?.focus({ preventScroll: true });
  }

  showGroup(query) {
    this.query = query;
    this.selectedItem = null;
    this.root.querySelector('[data-planet-search] input').value = query;
    this.renderFeed();
    this.graph?.setActiveCategory(this.activeGroup()?.id);
  }

  activeGroup() {
    return this.groups().find(group => searchKey(group.query) === searchKey(this.query));
  }

  async load(query, { select = true } = {}) {
    const field = query ? 'searchRequest' : 'hotRequest';
    this[field]?.controller.abort();
    const controller = new AbortController();
    this[field] = { controller, query };
    const key = searchKey(query);
    this.errors.delete(key);
    if (select) this.showGroup(query);
    else this.renderFeed();
    try {
      const url = query ? '/api/zhihu/search?' + new URLSearchParams({ q: query }) : '/api/zhihu/hot';
      const response = await fetch(url, { signal: controller.signal });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || '知乎内容暂时无法加载。');
      if (!Array.isArray(body.items)) throw new Error('知乎内容响应格式不正确。');
      if (controller.signal.aborted) return;
      const result = { query, items: validPlanetItems(body.items, query ? 10 : 20), updatedAt: body.updatedAt };
      if (query) this.history = saveSearchCenter(this.history, result);
      else this.hot = result;
      if (searchKey(this.query) !== key && !this.activeGroup() &&
          this.query !== this.searchRequest?.query && !this.errors.has(searchKey(this.query))) {
        this.showGroup('');
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      this.errors.set(key, error.message);
    }
    this[field] = null;
    this.renderFeed();
    this.renderGraph();
  }

  renderFeed() {
    const root = this.root;
    const group = this.activeGroup();
    const key = searchKey(this.query);
    const items = group?.items ?? [];
    const loading = this.query ? searchKey(this.searchRequest?.query ?? '') === key : Boolean(this.hotRequest);
    root.querySelector('#zhihu-planet-feed h2').textContent = this.query || hotLabel;
    root.querySelector('[data-planet-hot]').hidden = !this.query;
    const time = group?.updatedAt ? new Date(group.updatedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : '';
    root.querySelector('[data-planet-status]').textContent = loading ? '正在读取知乎内容…' : this.errors.get(key) ||
      (items.length ? `共 ${items.length} 条${time ? ' · ' + time + ' 更新' : ''}` : '没有找到相关内容。');
    root.querySelector('[data-planet-items]').innerHTML = items.map((item, index) => `
      <li data-planet-item="${itemId(group, index)}">
        <button type="button" class="zhihu-planet-item-title" data-planet-import="${itemId(group, index)}" title="导入写作台">${item.rank ? `<span aria-hidden="true">${item.rank}</span>` : ''}${e(item.title)}</button>
        <a href="${e(item.url)}" class="zhihu-planet-original" target="_blank" rel="noopener noreferrer">打开原文 ↗</a>
        ${item.author ? `<small>${e(item.author)}</small>` : ''}${item.summary ? `<p>${e(item.summary)}</p>` : ''}
      </li>`).join('');
    this.syncFeedSelection();
  }

  importItem(id) {
    const entry = this.itemGroups.get(id);
    if (entry) this.onImport(entry.item);
  }

  renderGraph() {
    this.graph?.dispose();
    const target = this.root.querySelector('[data-planet-graph]');
    const focused = target.contains(document.activeElement) ? document.activeElement.dataset.node : null;
    const groups = this.groups();
    this.itemGroups = new Map(groups.flatMap(group => group.items.map((item, index) => [itemId(group, index), { group, item }])));
    const docs = [...this.itemGroups].map(([id, { group, item }], index) => ({
      id, title: item.title, text: item.summary, sourceUrl: item.url, category: group.id, tags: [], createdAt: index,
    }));
    const groupIds = ['hot', ...groups.slice(1).sort((a, b) => a.slot - b.slot).map(group => group.id)];
    this.graph = new KnowledgeGraphView(target, docs, 0, {
      dome: this.dome,
      localOnly: true,
      pageSize: Math.max(1, docs.length),
      categories: new Map(groups.map(group => [group.id, group.label])),
      layoutNodes: (nodes, _documents, orientation) => searchClusterLayout(nodes, groupIds, orientation),
      domeLayoutNodes: this.history.length ? (nodes, documents, orientation) => domeSearchLayout(nodes, documents, groupIds, orientation) : undefined,
      activeCategory: this.activeGroup()?.id,
      onCategorySelect: id => this.selectCenter(id),
      categoryAction: id => id === 'hot' ? null : { label: '删除搜索中心', run: () => this.removeCenter(id) },
      onModeChange: value => {
        this.dome = value;
        this.view = value ? 'dome' : 'orbit';
        this.updateViewControls();
      },
      documentActionLabel: '导入写作台',
      onDocumentSelect: id => this.selectItem(id),
      openDocument: id => this.importItem(id),
    });
    if (focused) this.graph.buttons.get(focused)?.focus({ preventScroll: true });
  }

  dispose() {
    this.libraryGraph?.dispose();
    this.libraryGraph = null;
    this.hotRequest?.controller.abort();
    this.searchRequest?.controller.abort();
    this.hotRequest = this.searchRequest = null;
    this.worldNews?.dispose();
    this.worldNews = null;
    this.graph?.dispose();
    this.graph = null;
  }
}
