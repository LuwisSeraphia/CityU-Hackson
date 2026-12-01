import { escapeText as e } from '../ui/WorkspacePanel.js';
import { focusLevels, matchCards } from './MiniMeCards.js';
import './miniMeReuse.css';

const question = '如何保护个人的时间自主权？';
const sampleParagraph = '如何在提升工作效率的同时，保护个人的时间自主权？';
const avatarType = 'application/x-mini-me-avatar';
const focusDescriptions = [
  '找回与你当前问题直接相关的历史知识。',
  '寻找解释同一问题的底层原理。',
  '探索其他领域知识的潜在应用价值。',
];
const avatar = '<svg viewBox="0 0 100 144" aria-hidden="true"><circle cx="50" cy="46" r="44" fill="#d1e1f2" stroke="#729bd0" stroke-width="2"/><rect x="14" y="86" width="72" height="55" rx="23" fill="#93b6d9"/><g fill="#34495c"><circle cx="33" cy="44" r="5"/><circle cx="67" cy="44" r="5"/></g><path d="M37 65q13 12 26 0" fill="none" stroke="#34495c" stroke-width="3" stroke-linecap="round"/></svg>';
const book = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M12 6c-2-2-6-2-8-2v13c3 0 6 0 8 2 2-2 5-2 8-2V4c-2 0-6 0-8 2Zm0 0v13" stroke-linejoin="round"/></svg>';
const marker = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="m15 3-8 8 6 6 8-8M7 11l-3 8 9-2m-9 2h7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const button = (action, label, style = '', id = '') =>
  `<button type="button" class="${style}" data-reuse-action="${action}" data-reuse-id="${e(id)}">${label}</button>`;
const title = card => card.reuse?.title || card.title;
const readDate = card => card.reuse?.read || (card.savedAt && new Date(card.savedAt).toLocaleDateString('zh-CN')) || '阅读时间未记录';

function sourceLink(url) {
  if (!url) return '';
  try {
    const source = new URL(url);
    return ['http:', 'https:'].includes(source.protocol)
      ? `<a href="${e(source.href)}" target="_blank" rel="noopener noreferrer">打开原文链接 ↗</a>` : '';
  } catch {
    return '';
  }
}

export class MiniMeReuseView {
  constructor({ cards, onTab, onSource, notify }) {
    Object.assign(this, { cards, onTab, onSource, notify, page: 'reading', demo: true, level: 0,
      marked: false, query: '', taken: new Map(), expanded: new Set() });
  }

  mount(root) {
    this.root = root;
    root.onclick = event => {
      const target = event.target.closest('[data-reuse-action]');
      if (!target) return;
      if (target.dataset.reuseAction === 'excerpt') event.preventDefault();
      this.act(target.dataset.reuseAction, target.dataset.reuseId);
    };
    root.oninput = event => {
      if (event.target.matches('[data-reuse-range]')) this.setLevel(Number(event.target.value));
    };
    root.onsubmit = event => {
      if (!event.target.matches('[data-reuse-search]')) return;
      event.preventDefault();
      const query = new FormData(event.target).get('question').trim();
      if (!query) return;
      this.query = query;
      this.enterFocus('主动标记');
    };
    root.ondragstart = event => {
      if (!event.target.closest('[data-reuse-avatar]')) return;
      event.dataTransfer.setData(avatarType, 'mini-me');
      event.dataTransfer.effectAllowed = 'move';
    };
    root.ondragover = event => {
      const target = event.target.closest('[data-reuse-drop]');
      if (!target || !event.dataTransfer.types.includes(avatarType)) return;
      event.preventDefault();
      target.classList.add('is-target');
    };
    root.ondragleave = event => {
      const target = event.target.closest('[data-reuse-drop]');
      if (target && !target.contains(event.relatedTarget)) target.classList.remove('is-target');
    };
    root.ondragend = () => root.querySelector('[data-reuse-drop]')?.classList.remove('is-target');
    root.ondrop = event => {
      if (!event.target.closest('[data-reuse-drop]') || !event.dataTransfer.types.includes(avatarType)) return;
      event.preventDefault();
      this.enterFocus('拖入认知分身');
    };
    this.render();
  }

  selectContext(doc, mark, trigger) {
    Object.assign(this, { demo: false, doc, contextCard: mark, query: mark.quote, fromLibrary: true,
      trigger, page: 'focus', level: 0, readingScroll: 0 });
    this.expanded.clear();
  }

  get currentQuestion() { return this.demo ? question : this.query; }

  results() {
    const cards = this.cards.list(this.demo);
    if (this.demo) {
      return cards.filter(card => card.reuse).slice(0, this.level + 1).map(card => ({ card, reason: card.reuse.reason }));
    }
    return matchCards(cards, this.query, 0, this.contextCard).slice(0, (this.level + 1) * 3);
  }

  enterFocus(trigger) {
    Object.assign(this, { trigger, readingScroll: window.scrollY, level: 0, fromLibrary: false });
    this.expanded.clear();
    this.show('focus');
  }

  show(page, scroll = 0, focusSelector = '[data-reuse-heading]') {
    this.page = page;
    this.render();
    this.root.querySelector(focusSelector)?.focus({ preventScroll: true });
    window.scrollTo({ top: scroll, behavior: 'instant' });
  }

  act(action, id) {
    if (action === 'library') { this.onTab('library'); return; }
    if (action === 'mode') {
      this.demo = !this.demo;
      this.show('reading');
      return;
    }
    if (action === 'mark') {
      this.marked = !this.marked;
      this.render();
      this.root.querySelector('[data-reuse-action="mark"]').focus({ preventScroll: true });
      return;
    }
    if (action === 'invoke') this.enterFocus('主动标记');
    if (action === 'avatar') this.enterFocus('拖入认知分身');
    if (action === 'read') {
      if (this.fromLibrary) {
        this.page = 'reading';
        this.onTab('library');
      } else {
        const selector = this.demo ? (this.trigger === '主动标记' ? '[data-reuse-action="invoke"]' : '[data-reuse-avatar]') : 'textarea';
        this.show('reading', this.readingScroll, selector);
      }
      return;
    }
    if (action === 'focus') this.setLevel(Number(id));
    if (action === 'focus-back') {
      this.show('focus', this.focusScroll);
      [...this.root.querySelectorAll('[data-reuse-action="review"]')].find(item => item.dataset.reuseId === this.review.card.id)?.focus({ preventScroll: true });
    }
    const result = this.results().find(item => item.card.id === id);
    if (action === 'review' && result) {
      this.rememberDetails();
      this.review = result;
      this.focusScroll = window.scrollY;
      this.show('review');
    }
    if (action === 'source' && this.review?.card.documentId) this.onSource(this.review.card);
    if (action === 'take' && result) {
      this.taken.set(id, result.card);
      this.refreshResults('untake', id);
    }
    if (action === 'untake') {
      this.taken.delete(id);
      this.refreshResults('take', id);
    }
    if (action === 'copy') {
      const cards = this.materials();
      const text = cards.map(card => `${title(card)}${card.demo ? '（模拟）' : ''}\n${card.quote}\n—— ${card.source}`).join('\n\n');
      if (text) this.copy(text);
    }
    if (action === 'excerpt') {
      const excerpt = this.root.querySelector('#mini-me-reuse-excerpt');
      excerpt.focus({ preventScroll: true });
      excerpt.scrollIntoView({ block: 'start' });
    }
  }

  async copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      this.notify('已复制本次知识素材');
    } catch {
      this.notify('无法访问剪贴板，可选中素材文字手动复制');
    }
  }

  materials() { return [...this.taken.values()].filter(card => Boolean(card.demo) === this.demo); }

  setLevel(level) {
    if (level === this.level) return;
    this.level = level;
    if (this.demo) this.root.querySelector('.reuse-map').dataset.level = level;
    const range = this.root.querySelector('[data-reuse-range]');
    range.value = level;
    range.setAttribute('aria-valuetext', focusLevels[level][0]);
    this.root.querySelectorAll('[data-reuse-action="focus"]').forEach((item, index) =>
      item.setAttribute('aria-pressed', String(index === level)));
    this.root.querySelector('.reuse-scope').textContent = this.demo ? focusDescriptions[level] : this.localScope();
    this.refreshResults();
  }

  localScope() { return `按本地关键词匹配，最多显示 ${(this.level + 1) * 3} 条摘录。`; }

  refreshResults(action, id) {
    this.rememberDetails();
    this.root.querySelector('[data-reuse-results]').innerHTML = this.resultsHtml();
    this.root.querySelector('[data-reuse-materials]').innerHTML = this.materialsHtml();
    if (action) {
      const control = [...this.root.querySelectorAll(`[data-reuse-action="${action}"]`)].find(item => item.dataset.reuseId === id);
      (control || this.root.querySelector('[data-reuse-materials] h3'))?.focus({ preventScroll: true });
    }
  }

  rememberDetails() {
    this.root.querySelectorAll('details[data-reuse-detail]').forEach(detail => {
      if (detail.open) this.expanded.add(detail.dataset.reuseDetail);
      else this.expanded.delete(detail.dataset.reuseDetail);
    });
  }

  render() {
    this.root.innerHTML = `<div class="reuse-page">${this.page === 'focus' ? this.focus() : this.page === 'review' ? this.reviewPage() : this.reading()}</div>`;
  }

  reading() {
    return `<div class="reuse-reading-top"><strong>知乎 · Mini Me</strong>${button('mode', this.demo ? '查看我的资料' : '体验模拟数据')}</div>
      <header class="reuse-article-title"><p>CORE 02 · 长期自主知识复用</p>
        <h2 tabindex="-1" data-reuse-heading>${this.demo ? '如何避免AI节省的时间被更多工作占据？' : e(this.doc?.title || '当前阅读情境')}</h2>
        <p>${this.demo ? '新的阅读情境 · 模拟文章' : '本地资料'}</p></header>
      ${this.demo ? `<div class="reuse-prose">
        <p>当员工能够更快完成某项任务时，组织可能进一步提高产出要求。因此，单项任务效率的改善未必意味着个人可支配时间的增加。</p>
        <button type="button" class="reuse-mark" aria-pressed="${this.marked}" data-reuse-action="mark">
          <span>${sampleParagraph}</span><small>${this.marked ? '已标记当前段落' : '点击标记感兴趣的内容'} ${marker}</small></button>
        ${this.marked ? `<section class="reuse-prompt"><h3><span aria-hidden="true">↶</span> Mini Me 找到了相关历史知识</h3>
          <p>示例历史记录里有关于技术效率与工作负担的内容。</p>${button('invoke', '调用历史知识', 'reuse-primary reuse-wide')}</section>` : ''}
        <p>评价技术带来的收益时，还需要考虑新增任务、时间分配与个人的专注体验。</p></div>
        <section class="reuse-invocation"><h3>情境记忆调用</h3>
          <button class="reuse-drop" type="button" data-reuse-drop data-reuse-action="avatar"><strong>${question}</strong><span>当前问题</span></button>
          <button class="reuse-avatar" type="button" data-reuse-action="avatar" data-reuse-avatar draggable="true">
            <span><strong>拖入认知分身</strong><small>调用个人过去阅读的知识</small></span>
            <span class="reuse-character"><svg viewBox="0 0 90 76" aria-hidden="true" class="reuse-arrow"><path d="M78 72Q60 30 12 10M18 33l-6-23 23 4" fill="none" stroke="#729bd0" stroke-width="4" stroke-dasharray="8 6"/></svg>${avatar}</span>
          </button>
        </section>` : `<form class="reuse-local-form" data-reuse-search>
          <label>检索情境<textarea name="question" rows="3" maxlength="1400" required placeholder="输入问题，或从阅读角选中正文">${e(this.query)}</textarea></label>
          <button type="submit" class="reuse-primary">调用历史知识</button></form>`}
      ${button('library', '返回阅读角', 'reuse-outline reuse-wide')}`;
  }

  focus() {
    return `<header class="reuse-subhead">${button('read', '<span aria-hidden="true">←</span><span class="reuse-sr">返回当前阅读</span>')}
      <div><h2 tabindex="-1" data-reuse-heading>情境记忆调用</h2><p>触发方式：${e(this.trigger)}${this.demo ? ' · 模拟数据' : ''}</p></div></header>
      <div class="reuse-question"><span>当前问题</span><strong>${e(this.currentQuestion)}</strong></div>
      <section class="reuse-focus"><h3>记忆对焦</h3>${this.demo ? this.graph() : ''}
        <input data-reuse-range type="range" min="0" max="2" step="1" value="${this.level}" aria-label="记忆对焦" aria-valuetext="${focusLevels[this.level][0]}">
        <div class="reuse-levels">${focusLevels.map(([label], index) => `<button type="button" data-reuse-action="focus" data-reuse-id="${index}" aria-pressed="${index === this.level}">${label}</button>`).join('')}</div>
        <p class="reuse-scope" aria-live="polite">${this.demo ? focusDescriptions[this.level] : this.localScope()}</p>
      </section>
      <section class="reuse-results" data-reuse-results>${this.resultsHtml()}</section>
      <section class="reuse-materials" data-reuse-materials>${this.materialsHtml()}</section>
      ${button('read', '返回当前阅读', 'reuse-outline reuse-wide')}`;
  }

  graph() {
    const nodes = this.cards.list(true).filter(card => card.reuse);
    const positions = [[302, 97], [110, 276], [480, 466]];
    return `<svg class="reuse-map" data-level="${this.level}" viewBox="0 0 606 550" aria-hidden="true">
      <circle class="reuse-map-ring" cx="302" cy="275" r="248"/><circle class="reuse-map-ring" cx="302" cy="275" r="170"/><circle class="reuse-map-ring" cx="302" cy="275" r="98"/>
      ${nodes.map((card, index) => {
        const [x, y] = positions[index];
        return `<g class="reuse-map-node reuse-tone-${index}"><line x1="302" y1="275" x2="${x}" y2="${y}"/>
          <rect x="${x - 102}" y="${y - 39}" width="204" height="78" rx="15"/>
          <text x="${x}" y="${y - 8}">文章 ${'ABC'[index]}</text><text class="reuse-map-label" x="${x}" y="${y + 20}">${e(card.reuse.node)}</text></g>`;
      }).join('')}
      <circle class="reuse-map-center" cx="302" cy="275" r="75"/>
      <text x="302" y="267">当前问题</text><text class="reuse-map-label" x="302" y="298">保护时间</text>
    </svg>`;
  }

  resultsHtml() {
    const results = this.results();
    return `<h3 aria-live="polite">找到 ${results.length} ${this.demo ? '篇历史文章' : '条历史摘录'}</h3>
      ${results.map(({ card, reason }, index) => `<details class="reuse-result reuse-tone-${index % 3}" data-reuse-detail="${e(card.id)}" ${this.expanded.has(card.id) ? 'open' : ''}>
        <summary><span class="reuse-book">${book}</span><span><strong>${e(title(card))}</strong>
          <small>${e(readDate(card))} · ${e(this.demo ? focusLevels[index][0] : card.domain || '未分类')}${this.taken.has(card.id) ? ' · 已取用' : ''}</small></span>
          <span class="reuse-result-reason">${e(reason)}</span></summary>
        <div class="reuse-result-expanded">${this.demo ? `<small>文章分类：${e(card.domain)}</small>` : ''}
          <h4>历史知识内容</h4><blockquote>${e(card.quote)}</blockquote>
          ${card.reuse?.thought ? `<h4>当时的个人疑问</h4><p>${e(card.reuse.thought)}</p>` : ''}
          <div class="reuse-actions">${button('review', '回顾文章', 'reuse-outline', card.id)}
          ${this.taken.has(card.id) ? button('untake', '取消取用', 'reuse-outline', card.id) : button('take', '取用知识', 'reuse-primary', card.id)}</div></div></details>`).join('')}
      ${results.length ? '' : '<p class="reuse-scope">暂未找到关联摘录，可以返回修改当前问题。</p>'}`;
  }

  materialsHtml() {
    const cards = this.materials();
    return `<div class="reuse-material-head"><h3 tabindex="-1">本次知识素材${cards.length ? ` · ${cards.length}` : ''}</h3>
      ${cards.length ? button('copy', '复制素材', 'reuse-outline') : ''}</div>
      ${cards.length ? cards.map(card => `<article><strong>${e(title(card))}</strong><p>${e(card.quote)}</p>
        <small>${e(card.source)}${card.demo ? ' · 模拟摘录' : ''}</small>${button('untake', '移除', 'reuse-remove', card.id)}</article>`).join('') :
        '<p>从历史文章取用的摘录会显示在这里。</p>'}`;
  }

  reviewPage() {
    const { card, reason } = this.review;
    return `<header class="reuse-subhead">${button('focus-back', '<span aria-hidden="true">←</span><span class="reuse-sr">返回记忆对焦</span>')}
      <div><h2 tabindex="-1" data-reuse-heading>${e(title(card))}</h2><p>${e(readDate(card))} · ${e(card.domain || '未分类')}${card.demo ? ' · 模拟文章' : ''}</p></div></header>
      <section class="reuse-review-section"><h3>原文定位</h3>
        <figure class="reuse-locator"><div aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
          <figcaption>${e(card.location || '历史摘录')}${card.demo ? ' · 原文位置示意' : ''}</figcaption></figure>
        ${card.demo ? `<a href="${e(card.sourceUrl)}" data-reuse-action="excerpt">查看模拟原文摘录</a>` : card.documentId ? button('source', '在阅读角定位原文', 'reuse-outline') : ''}
        ${sourceLink(card.sourceUrl)}</section>
      <section class="reuse-review-section" id="mini-me-reuse-excerpt" tabindex="-1"><h3>历史知识概述</h3><blockquote>${e(card.quote)}</blockquote>
        ${card.reuse?.thought ? `<h4>当时的个人疑问</h4><p>${e(card.reuse.thought)}</p>` : ''}</section>
      <section class="reuse-review-section"><h3>与当前问题的候选关联</h3><p>${e(reason)}</p></section>
      ${button('focus-back', '返回记忆对焦', 'reuse-outline reuse-wide')}`;
  }
}
