import { escapeText as e } from '../ui/WorkspacePanel.js';
import { mountNewsGlobe } from './WorldNewsGlobe.js';
import { worldNewsRegions } from './worldNewsRegions.js';

const dateFormat = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export class WorldNewsView {
  constructor(root, onRegionSelect) {
    this.root = root;
    this.region = worldNewsRegions[0];
    this.selectedUrl = null;
    root.innerHTML = `
      <div class="zhihu-planet-graph world-news-globe">
        <canvas tabindex="0" aria-label="世界地图，拖动或用方向键旋转"></canvas>
        ${worldNewsRegions.map(region => `<button type="button" class="world-news-marker" data-news-marker="${region.id}" hidden><span>${region.name}</span></button>`).join('')}
        <div class="world-news-marker-layer" data-news-marker-layer></div>
        <div class="world-news-tooltip" data-news-tooltip aria-hidden="true" hidden></div>
        <div class="knowledge-graph-controls" role="group" aria-label="地图缩放">
          <button type="button" data-news-zoom=".8" aria-label="缩小地图">−</button><button type="button" data-news-reset>总览</button>
          <button type="button" data-news-zoom="1.25" aria-label="放大地图">＋</button>
        </div>
        <small class="world-news-attribution">海岸线来自 Natural Earth</small>
      </div>
      <section id="world-news-feed" class="zhihu-planet-feed world-news-feed" aria-label="地区新闻" hidden>
        <div class="zhihu-planet-feed-heading"><h2></h2><button type="button" data-news-reload>刷新</button></div>
        <nav class="world-news-regions" aria-label="选择新闻地区">
          ${worldNewsRegions.map(region => `<button type="button" data-news-region="${region.id}">${region.name}</button>`).join('')}
        </nav>
        <p data-news-status role="status"></p>
        <ol data-news-items></ol>
      </section>`;
    this.globe = mountNewsGlobe(root.querySelector('.world-news-globe'), {
      selectRegion: id => {
        this.selectRegion(id);
        onRegionSelect();
      },
      selectArticle: (id, url) => {
        this.selectArticle(id, url);
        onRegionSelect();
        this.revealArticle();
      },
    });
    root.querySelectorAll('[data-news-region]').forEach(button => {
      button.onclick = () => this.selectRegion(button.dataset.newsRegion);
    });
    root.querySelector('[data-news-reload]').onclick = () => this.load();
    this.load();
  }

  selectRegion(id) {
    this.region = worldNewsRegions.find(region => region.id === id);
    this.selectedUrl = null;
    this.globe.focus(this.region);
    this.render();
  }

  selectArticle(id, url) {
    this.region = worldNewsRegions.find(region => region.id === id);
    this.selectedUrl = url;
    this.render();
  }

  revealArticle() {
    const list = this.root.querySelector('[data-news-items]');
    const row = list.querySelector('[aria-current="true"]');
    if (!row) return;
    const bounds = list.getBoundingClientRect();
    const article = row.getBoundingClientRect();
    if (article.bottom > bounds.bottom) list.scrollTop += article.bottom - bounds.bottom;
    if (!this.root.querySelector('.world-news-globe').getClientRects().length) {
      row.querySelector('a').focus({ preventScroll: true });
    }
  }

  async load() {
    this.request?.abort();
    const request = this.request = new AbortController();
    this.loading = true;
    this.error = '';
    this.render();
    try {
      const response = await fetch('/api/news/world', { signal: request.signal });
      const data = await response.json();
      if (request.signal.aborted) return;
      if (!response.ok || !data.regions) throw new Error(data.error?.message || '新闻暂时无法载入。');
      this.data = data;
      if (!data.regions[this.region.id]?.some(article => article.url === this.selectedUrl)) this.selectedUrl = null;
      this.globe.setArticles(data.regions);
    } catch (error) {
      if (!request.signal.aborted) this.error = error.message;
    } finally {
      if (!request.signal.aborted) {
        this.loading = false;
        this.render();
      }
    }
  }

  render() {
    const { id, name } = this.region;
    const articles = this.data?.regions[id];
    this.globe.setSelection(id, this.selectedUrl);
    const status = this.root.querySelector('[data-news-status]');
    const list = this.root.querySelector('[data-news-items]');
    this.root.querySelector('.zhihu-planet-feed-heading h2').textContent = name + '新闻';
    this.root.querySelectorAll('[data-news-region],[data-news-marker]').forEach(button => {
      const region = button.dataset.newsRegion ?? button.dataset.newsMarker;
      button.setAttribute('aria-pressed', String(region === id));
    });
    status.textContent = this.loading ? '正在读取 BBC News…' : this.error ||
      (articles === null ? '这个地区的新闻暂时不可用。' :
        articles?.length ? `BBC News · ${articles.length} 条 · ${this.data.stale ? '上次更新' : '更新于'} ${dateFormat.format(this.data.updatedAt)}` :
          '这个地区暂无报道。');
    list.innerHTML = (articles ?? []).map(article => `
      <li ${article.url === this.selectedUrl ? 'aria-current="true"' : ''}><a class="world-news-article" href="${e(article.url)}" target="_blank" rel="noopener noreferrer">${e(article.title)} <span aria-hidden="true">↗</span></a>
      ${article.publishedAt ? `<time datetime="${e(article.publishedAt)}">${dateFormat.format(new Date(article.publishedAt))}</time>` : ''}</li>`).join('');
    list.scrollTop = 0;
  }

  dispose() {
    this.request?.abort();
    this.globe.dispose();
  }
}
