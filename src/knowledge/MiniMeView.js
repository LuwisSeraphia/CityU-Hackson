import { escapeText as e } from '../ui/WorkspacePanel.js';
import { cardRelations, cardTypes } from './MiniMeCards.js';
import { MiniMeReuseView } from './MiniMeReuseView.js';

const dragType = 'application/x-mini-me-card';
const badge = card => card.demo ? '<span class="mini-demo">模拟卡片</span>' : '';
const actions = (name, id, label) =>
  `<button type="button" class="knowledge-secondary" data-mini-action="${name}" data-card="${e(id)}">${label}</button>`;

function evidence(card) {
  return `<div class="mini-evidence"><strong>${e(card.source)}</strong> · ${e(card.location)} ${badge(card)}
    <blockquote>${e(card.quote)}</blockquote></div>`;
}

export class MiniMeView {
  constructor({ cards, onTab, onSource, notify }) {
    Object.assign(this, { cards, onTab, notify, demo: true, selected: [], filter: '', query: '' });
    this.reuseView = new MiniMeReuseView({ cards, onTab, onSource, notify });
  }

  mount(root) {
    this.root = root;
    root.onclick = event => {
      const target = event.target.closest('[data-mini-action]');
      if (target) this.act(target.dataset.miniAction, target.dataset.card);
    };
    root.ondragstart = event => {
      const id = event.target.closest('[data-drag-card]')?.dataset.dragCard;
      if (!id) return;
      event.dataTransfer.setData(dragType, id);
      event.dataTransfer.effectAllowed = 'copyMove';
    };
    root.ondragover = event => {
      const drop = event.target.closest('[data-mini-slot]');
      if (!drop || !event.dataTransfer.types.includes(dragType)) return;
      event.preventDefault();
      drop.classList.add('is-target');
    };
    root.ondragleave = event => {
      const drop = event.target.closest('[data-mini-slot]');
      if (drop && !drop.contains(event.relatedTarget)) drop.classList.remove('is-target');
    };
    root.ondrop = event => {
      const drop = event.target.closest('[data-mini-slot]');
      if (!drop) return;
      event.preventDefault();
      drop.classList.remove('is-target');
      const card = this.find(event.dataTransfer.getData(dragType));
      if (card) this.place(card.id, Number(drop.dataset.miniSlot));
    };
    root.onchange = event => {
      if (event.target.matches('[data-card-filter]')) {
        this.filter = event.target.value;
        this.render();
      }
    };
    root.onsubmit = event => {
      if (!event.target.matches('[data-card-search]')) return;
      event.preventDefault();
      this.query = new FormData(event.target).get('query').trim().toLowerCase();
      this.render();
    };
  }

  selectContext(doc, quote, block, trigger) {
    const mark = this.cards.mark(doc, quote, block);
    if (this.demo) {
      this.selected = [];
      this.reaction = null;
      this.replaceSlot = null;
    }
    this.demo = false;
    this.reuseView.selectContext(doc, mark, trigger);
    this.onTab('reuse');
  }

  open(tab) {
    this.tab = tab;
    if (this.root && tab !== 'library') this.render();
  }

  find(id) { return this.cards.list(this.demo).find(card => card.id === id); }

  place(id, slot = this.selected.length) {
    if (slot >= 6 && !this.selected.includes(id)) {
      this.notify('前端预览最多支持 6 张卡片');
      return;
    }
    const previous = this.selected.indexOf(id);
    if (previous === slot) return;
    if (previous >= 0) {
      this.selected.splice(previous, 1);
      this.selected.splice(slot, 0, id);
    } else if (slot < this.selected.length) this.selected[slot] = id;
    else this.selected.push(id);
    this.reaction = null;
    this.activeEdge = 0;
    this.render();
  }

  act(action, id) {
    const card = this.find(id);
    if (action === 'back') { this.onTab('library'); return; }
    if (action === 'add' && card) {
      const slot = this.replaceSlot ?? this.selected.length;
      this.replaceSlot = null;
      this.place(id, slot);
      return;
    }
    if (action === 'replace') this.replaceSlot = Number(id);
    if (action === 'mode') {
      this.demo = !this.demo;
      this.selected = []; this.reaction = null; this.replaceSlot = null;
      this.query = ''; this.filter = '';
    }
    if (action === 'remove') {
      this.selected = this.selected.filter(selected => selected !== id);
      this.reaction = null;
    }
    if (action === 'clear') { this.selected = []; this.reaction = null; }
    if (action === 'sample') { this.selected = this.cards.list(true).slice(0, 2).map(item => item.id); this.reaction = null; }
    if (action === 'explore') {
      const selected = this.selected.map(key => this.find(key)).filter(Boolean);
      if (selected.length < 2) return;
      this.reaction = cardRelations(selected);
      this.activeEdge = 0;
    }
    if (action === 'edge') this.activeEdge = Number(id);
    this.render();
  }

  render() {
    if (this.tab === 'reuse') {
      this.root.innerHTML = '<div data-mini-reuse></div>';
      this.reuseView.mount(this.root.firstElementChild);
      return;
    }
    this.root.innerHTML = `<div class="mini-top"><button type="button" class="mini-back" data-mini-action="back">← 返回阅读角 / 当前阅读</button>
      <div class="mini-mode"><span class="mini-mode-label">${this.demo ? '模拟数据' : '本地资料'}</span>
      <button type="button" class="knowledge-secondary" data-mini-action="mode">${this.demo ? '查看我的资料' : '体验模拟数据'}</button></div></div>
      ${this.alchemy()}`;
  }

  alchemy() {
    const all = this.cards.list(this.demo);
    const available = all.filter(card => (!this.filter || card.type === this.filter) &&
      [card.title, card.domain, card.quote].some(value => String(value ?? '').toLowerCase().includes(this.query)));
    const selected = this.selected.map(id => this.find(id)).filter(Boolean);
    const slots = Array.from({ length: Math.min(6, Math.max(2, selected.length + 1)) }, (_, index) => selected[index]);
    return `<div class="mini-alchemy-grid"><section class="mini-surface mini-stack"><div class="mini-section-head"><h3>共享知识卡库</h3><span>${all.length} 张</span></div>
      <form data-card-search class="mini-search"><input type="search" name="query" value="${e(this.query)}" aria-label="搜索知识卡" placeholder="搜索知识卡"><button type="submit">搜索</button></form>
      <label class="mini-filter">类型 <select data-card-filter><option value="">全部</option>${Object.entries(cardTypes).map(([key, label]) => `<option value="${key}" ${key === this.filter ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
      ${available.length ? available.map(card => `<article class="mini-library-card" data-card-type="${card.type}" draggable="true" data-drag-card="${e(card.id)}">
        <div class="mini-section-head"><span>${cardTypes[card.type]}</span>${badge(card)}</div><h4>${e(card.title)}</h4>
        <p>${e(card.domain || '未分类')}</p><details><summary>查看原文</summary>${evidence(card)}</details>
        ${actions('add', card.id, this.selected.includes(card.id) ? '移动到末尾' : this.replaceSlot == null ? '加入组合' : '放入所选卡槽')}
      </article>`).join('') : '<p class="mini-empty">暂无符合条件的卡片。</p>'}</section>
      <div class="mini-stack"><section class="mini-surface"><div class="mini-section-head"><h3>组合工作台</h3><span>${selected.length} 张已选</span></div>
        <p>将卡片拖入卡槽，或点击「加入组合」。至少选两张即可探索。</p>
        <div class="mini-slots">${slots.map((card, index) => `<div class="mini-slot ${this.replaceSlot === index ? 'is-target' : ''}" data-mini-slot="${index}">
          ${card ? `<article draggable="true" data-drag-card="${e(card.id)}"><div class="mini-section-head"><span>${cardTypes[card.type]}</span>${badge(card)}</div><strong>${e(card.title)}</strong><div class="mini-actions">${actions('replace', index, '替换')}${actions('remove', card.id, '移除')}</div></article>`
    : `<button type="button" data-mini-action="replace" data-card="${index}">＋ 选择卡片</button>`}</div>`).join('')}</div>
        <div class="mini-actions"><button type="button" class="knowledge-primary" data-mini-action="explore" ${selected.length < 2 ? 'disabled' : ''}>探索知识反应</button>
          ${this.demo && !selected.length ? '<button type="button" class="knowledge-secondary" data-mini-action="sample">试用两张示例卡</button>' : ''}
          ${selected.length ? '<button type="button" class="knowledge-secondary" data-mini-action="clear">清空</button>' : ''}</div></section>
        ${this.reaction ? this.graph(selected) : ''}</div></div>`;
  }

  graph(cards) {
    const edges = this.reaction;
    const positions = cards.map((_, index) => {
      const angle = Math.PI * 2 * index / cards.length - (cards.length === 2 ? 0 : Math.PI / 2);
      return [50 + Math.cos(angle) * 32, 50 + Math.sin(angle) * 31];
    });
    const selected = edges[this.activeEdge];
    const lines = edges.map((edge, index) => {
      const a = positions[cards.findIndex(card => card.id === edge.a.id)];
      const b = positions[cards.findIndex(card => card.id === edge.b.id)];
      return `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" data-mini-action="edge" data-card="${index}" class="${index === this.activeEdge ? 'is-active' : ''}"/>`;
    }).join('');
    return `<section class="mini-surface mini-graph-panel"><div class="mini-section-head"><h3>知识关系图</h3><span>${this.demo ? '模拟分析' : '本地词语对照'}</span></div>
      ${edges.length ? `<div class="mini-graph"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${lines}</svg>
        ${cards.map((card, index) => `<div class="mini-graph-node" style="--x:${positions[index][0]}%;--y:${positions[index][1]}%"><strong>${e(card.title)}</strong></div>`).join('')}
      </div><div class="mini-edge-list" aria-label="关系列表">
        ${edges.map((edge, index) => `<button type="button" data-mini-action="edge" data-card="${index}" aria-pressed="${index === this.activeEdge}">${e(edge.a.title)} · ${e(edge.label)} · ${e(edge.b.title)}</button>`).join('')}</div>
      ${selected ? `<div class="mini-edge-detail"><h4>${e(selected.label)}</h4><p>${e(selected.reason)}</p>
        ${evidence(selected.a)}${evidence(selected.b)}</div>` : ''}` : '<p class="mini-empty">这组卡片暂未发现有足够原文依据的关系。</p>'}</section>`;
  }
}
