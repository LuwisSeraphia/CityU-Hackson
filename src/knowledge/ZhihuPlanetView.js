import { escapeText as e } from '../ui/WorkspacePanel.js';
import { KnowledgeGraphView } from './KnowledgeGraphView.js';
import { graphPageSize } from './knowledgeGraphData.js';

export class ZhihuPlanetView {
  constructor() {
    this.query = '';
    this.items = [];
    this.page = 0;
    this.dome = false;
    this.loaded = false;
  }

  mount(root, { onClose, onImport }) {
    this.onImport = onImport;
    this.root = root;
    root.innerHTML = `
      <header class="knowledge-header atlas-header">
        <div class="atlas-title"><h1>知识星球 <span>知乎开放平台</span></h1></div>
        <div class="atlas-actions zhihu-planet-actions">
          <button type="button" data-planet-hot>知乎热榜</button>
          <button type="button" data-planet-list aria-expanded="true" aria-controls="zhihu-planet-feed">内容列表</button>
          <button type="button" class="atlas-icon atlas-exit" data-close aria-label="返回办公室">×</button>
        </div>
      </header>
      <div class="knowledge-body"><div class="knowledge-main"><div class="knowledge-view" data-planet-graph></div></div></div>
      <section class="zhihu-planet-feed" id="zhihu-planet-feed" aria-label="知乎内容">
        <form data-planet-search role="search"><input name="query" type="search" maxlength="120" aria-label="搜索知乎" placeholder="搜索知乎站内内容" value="${e(this.query)}" required><button type="submit">搜索</button></form>
        <div class="zhihu-planet-feed-heading"><h2></h2><button type="button" data-planet-reload>刷新</button></div>
        <p role="status" data-planet-status></p>
        <ol data-planet-items></ol>
      </section>`;
    root.querySelector('[data-close]').onclick = onClose;
    root.querySelector('[data-planet-items]').onclick = event => {
      const button = event.target.closest('[data-planet-import]');
      if (button) this.importItem(button.dataset.planetImport);
    };
    root.querySelector('[data-planet-hot]').onclick = () => {
      root.querySelector('[name=query]').value = '';
      this.setFeedOpen(true);
      this.load('');
    };
    root.querySelector('[data-planet-reload]').onclick = () => this.load(this.query);
    root.querySelector('[data-planet-list]').onclick = () => this.setFeedOpen(root.querySelector('#zhihu-planet-feed').hidden);
    root.querySelector('[data-planet-search]').onsubmit = event => {
      event.preventDefault();
      const query = new FormData(event.target).get('query').trim();
      if (query) this.load(query);
    };
    this.renderFeed();
    this.renderGraph();
    if (!this.loaded) this.load(this.query);
  }

  setFeedOpen(open) {
    this.root.querySelector('#zhihu-planet-feed').hidden = !open;
    this.root.querySelector('[data-planet-list]').setAttribute('aria-expanded', String(open));
  }

  async load(query) {
    this.request?.abort();
    const request = this.request = new AbortController();
    this.query = query;
    const root = this.root;
    root.querySelector('.zhihu-planet-feed-heading h2').textContent = query ? '站内搜索' : '知乎热榜';
    root.querySelector('[data-planet-status]').textContent = '正在读取知乎内容…';
    try {
      const url = query ? '/api/zhihu/search?' + new URLSearchParams({ q: query }) : '/api/zhihu/hot';
      const response = await fetch(url, { signal: request.signal });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || '知乎内容暂时无法加载。');
      if (!Array.isArray(body.items)) throw new Error('知乎内容响应格式不正确。');
      if (request.signal.aborted) return;
      this.items = body.items;
      this.updatedAt = body.updatedAt;
      this.loaded = true;
      this.error = '';
    } catch (error) {
      if (request.signal.aborted) return;
      this.items = [];
      this.updatedAt = null;
      this.loaded = false;
      this.error = error.message;
    }
    this.page = 0;
    this.renderFeed();
    this.renderGraph();
  }

  renderFeed() {
    const root = this.root;
    root.querySelector('.zhihu-planet-feed-heading h2').textContent = this.query ? '站内搜索' : '知乎热榜';
    const time = this.updatedAt ? new Date(this.updatedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : '';
    root.querySelector('[data-planet-status]').textContent = this.error || (this.loaded
      ? this.items.length ? `共 ${this.items.length} 条 · ${time} 更新` : '没有找到相关内容。'
      : '');
    root.querySelector('[data-planet-items]').innerHTML = this.items.map((item, index) => `
      <li data-planet-item="${index}">
        <button type="button" class="zhihu-planet-item-title" data-planet-import="${index}" title="导入写作台">${item.rank ? `<span aria-hidden="true">${item.rank}</span>` : ''}${e(item.title)}</button>
        <a href="${e(item.url)}" class="zhihu-planet-original" target="_blank" rel="noopener noreferrer">打开原文 ↗</a>
        ${item.author ? `<small>${e(item.author)}</small>` : ''}${item.summary ? `<p>${e(item.summary)}</p>` : ''}
      </li>`).join('');
  }

  importItem(id) {
    const item = this.items[Number(id)];
    if (item) this.onImport(item);
  }

  renderGraph() {
    this.graph?.dispose();
    this.graph = null;
    const target = this.root.querySelector('[data-planet-graph]');
    if (!this.items.length) {
      target.replaceChildren();
      return;
    }
    const docs = this.items.map((item, index) => ({
      id: String(index), title: item.title, text: item.summary, sourceUrl: item.url,
      category: this.query ? '知乎搜索' : '知乎热榜', tags: [], createdAt: index,
    }));
    this.graph = new KnowledgeGraphView(target, docs, Math.min(this.page, Math.ceil(docs.length / graphPageSize) - 1), {
      dome: this.dome,
      localOnly: true,
      onModeChange: value => { this.dome = value; },
      turnPage: (page, id) => {
        this.page = page;
        this.renderGraph();
        if (id) this.graph.select(id);
      },
      documentActionLabel: '导入写作台',
      openDocument: id => this.importItem(id),
    });
  }

  dispose() {
    this.request?.abort();
    this.graph?.dispose();
    this.graph = null;
  }
}
