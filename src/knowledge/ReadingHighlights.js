import { escapeText as e } from '../ui/WorkspacePanel.js';
import { documentReadingBlocks, fingerprint, readingPositionLabel } from './readingAnchors.js';

const keyPrefix = 'hackson.reading-highlights.v1:';
const pointTime = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const markers = /关键|核心|结论|因此|因为|意味着|首先|例如|方法|步骤|风险|建议|原理|要点|发现|important|because|therefore|conclusion/gi;

function assess(block) {
  const matches = block.text.match(markers) ?? [];
  const terms = [...new Set(matches.map(term => term.toLowerCase()))].slice(0, 5);
  const number = block.text.match(/\d+(?:\.\d+)?(?:%|倍|万|亿)/)?.[0];
  const heading = block.type === 'heading';
  const score = (heading ? 3 : 0) + matches.length * 3 + (number ? 2 : 0) + (block.text.length >= 28 ? 1 : 0);
  const signals = [
    heading ? '这段是章节标题' : '',
    terms.length ? `出现提示词「${terms.join('、')}」` : '',
    number ? `包含数据「${number}」` : '',
  ].filter(Boolean);
  return { score, signals };
}

export class ReadingHighlights {
  constructor(memory) {
    this.memory = memory;
    this.cache = new Map();
    this.paused = false;
  }

  records(docId) {
    if (!this.cache.has(docId)) {
      let state = { entries: [], hidden: [] };
      try {
        const saved = JSON.parse((this.memory.storage ?? localStorage).getItem(keyPrefix + docId));
        if (Array.isArray(saved?.entries) && Array.isArray(saved?.hidden)) state = saved;
      } catch { /* Reading remains usable without browser storage. */ }
      this.cache.set(docId, state);
    }
    return this.cache.get(docId);
  }

  save(docId, state) {
    this.cache.set(docId, state);
    try { (this.memory.storage ?? localStorage).setItem(keyPrefix + docId, JSON.stringify(state)); }
    catch { /* Keep the current reading session usable. */ }
  }

  remove(docId) {
    this.cache.delete(docId);
    try { (this.memory.storage ?? localStorage).removeItem(keyPrefix + docId); }
    catch { /* Storage may be unavailable. */ }
  }

  mount(panel, doc, body, isReading = () => true) {
    const control = new AbortController();
    const { signal } = control;
    const blocks = documentReadingBlocks(doc);
    const version = fingerprint(doc.text);
    const state = this.records(doc.id);
    const visual = !doc.blockDocument && ['pdf', 'pptx'].includes(doc.documentType);
    const legacyKeys = blocks.map((block, index) => fingerprint(`${doc.structuredBlocks ? block.id : index}:${block.text}`));
    const keys = blocks.map((block, index) => doc.blockDocument ? block.id : legacyKeys[index]);
    const assessments = blocks.map(assess);
    const fold = panel.querySelector('.reading-highlights-fold');
    fold.open = !this.collapsed;
    fold.addEventListener('toggle', () => { this.collapsed = !fold.open; }, { signal });
    const nativeNodes = !doc.structuredBlocks ? [...body.querySelectorAll(':scope > p')] : [];
    const observations = new Map();
    let lastAuto = 0;

    const elementFor = (block, index) => {
      if (!block.id) return nativeNodes[index];
      const id = CSS.escape(block.id);
      return body.querySelector(`[data-block-id="${id}"],[data-mini-block-id="${id}"],.bn-block[data-id="${id}"]`);
    };

    function legacyIndex(entry) {
      const opening = entry.quote.split(/\r?\n/, 1)[0];
      return blocks.findIndex(block => block.text.includes(opening));
    }
    if (doc.blockDocument) {
      let migrated = false;
      for (const entry of state.entries) {
        if (entry.blockId) continue;
        const exact = legacyKeys.indexOf(entry.key);
        const opening = entry.quote.split(/\r?\n/, 1)[0];
        const candidates = opening ? blocks.filter(block => block.text.includes(opening)) : [];
        const block = exact >= 0 ? blocks[exact] : candidates.length === 1 ? candidates[0] : null;
        if (block) {
          entry.blockId = block.id;
          migrated = true;
        }
      }
      if (migrated) this.save(doc.id, state);
    }

    function located(entry) {
      if (entry.blockId && doc.blockDocument) return blocks.some(block => block.id === entry.blockId);
      return keys.includes(entry.key) || legacyKeys.includes(entry.key) || legacyIndex(entry) >= 0;
    }

    function jump(entry) {
      let index = entry.blockId && doc.blockDocument ? blocks.findIndex(block => block.id === entry.blockId) : keys.indexOf(entry.key);
      if (index < 0 && !entry.blockId) index = legacyKeys.indexOf(entry.key);
      if (index < 0 && !entry.blockId) index = legacyIndex(entry);
      if (index < 0) return;
      const block = blocks[index];
      const field = visual && body.querySelector('.pdf-reader-toolbar input[type=number]');
      const page = block.page ?? block.slide;
      if (field && page) {
        field.value = String(page);
        field.dispatchEvent(new Event('change'));
        field.scrollIntoView({ block: 'center' });
      } else {
        const original = elementFor(block, index);
        if (!original) return;
        original.scrollIntoView({ block: 'center' });
        original.classList.add('reading-highlight-flash');
        setTimeout(() => original.classList.remove('reading-highlight-flash'), 1600);
      }
    }

    const render = () => {
      const list = panel.querySelector('[data-reading-highlights-list]');
      const expanded = new Set([...list.querySelectorAll('details[open]')].map(item => item.dataset.pointDetails));
      list.innerHTML = state.entries.map(entry => {
        const time = Number.isFinite(entry.savedAt) ? pointTime.format(entry.savedAt) : '';
        const current = located(entry);
        const trace = Array.isArray(entry.steps) && entry.steps.length
          ? `<ol class="reading-highlight-steps" aria-label="选摘步骤">${entry.steps.map(step => `<li><strong>${e(step.title)}</strong><span>${e(step.detail)}</span></li>`).join('')}</ol>`
          : '<p class="reading-highlight-legacy">这条旧记录保留了摘录，选摘时尚未记录步骤。</p>';
        return `<li class="reading-highlight-entry">
          <details data-point-details="${e(entry.key)}" ${expanded.has(entry.key) ? 'open' : ''}>
            <summary><strong>${e(entry.title)}</strong><small>${e(entry.location)} · ${e(time)}</small></summary>
            ${trace}<blockquote class="reading-highlight-quote">${e(entry.quote)}</blockquote>
            <div class="reading-highlight-actions">
              <button type="button" data-read-point="${e(entry.key)}" ${current ? '' : 'disabled'}>${current ? '回到原文' : '原文已变化'}</button>
              <button type="button" data-remove-point="${e(entry.key)}">删除重点</button>
            </div>
          </details>
        </li>`;
      }).join('');
      panel.querySelector('[data-reading-highlights-empty]').hidden = state.entries.length > 0;
      panel.querySelector('[data-reading-highlights-count]').textContent = `${state.entries.length} 条`;
      const pause = panel.querySelector('[data-pause-highlights]');
      pause.textContent = this.paused ? '继续记录' : '暂停记录';
      pause.setAttribute('aria-pressed', String(this.paused));
    };

    const candidateBlocks = now => {
      const checkpoint = this.memory.get(doc.id);
      const previousEnd = checkpoint?.version === version ? checkpoint.readEnd ?? 0 : 0;
      const previousPage = checkpoint?.version === version ? checkpoint.readThroughPage ?? 0 : 0;
      return blocks.flatMap((block, index) => {
        if (block.text.trim().length < 16 && block.type !== 'heading') return [];
        const key = keys[index];
        if (state.hidden.includes(key) || state.hidden.includes(legacyKeys[index]) ||
          state.entries.some(entry => entry.key === key || entry.blockId === block.id ||
            entry.key === legacyKeys[index] || (!entry.blockId && block.text.startsWith(entry.quote)))) return [];
        const prior = visual ? (block.page ?? block.slide) <= previousPage : block.offset + block.text.length <= previousEnd;
        if (!prior && !visual) {
          const element = elementFor(block, index);
          const rect = element?.getBoundingClientRect();
          if (!rect || rect.height === 0 || rect.top < 0 || rect.bottom > innerHeight) {
            observations.delete(index);
            return [];
          }
          const viewport = element.closest('.word-reader-viewport');
          if (viewport) {
            const bounds = viewport.getBoundingClientRect();
            if (rect.top < bounds.top || rect.bottom > bounds.bottom) { observations.delete(index); return []; }
          }
          if (!observations.has(index)) observations.set(index, now);
          if (now - observations.get(index) < 1500) return [];
        } else if (!prior) return [];
        return [{ block, index, key, prior, ...assessments[index] }];
      });
    };

    const collect = () => {
      if (!isReading() || document.hidden || panel.closest('[hidden]') || this.paused || !body.isConnected) {
        observations.clear();
        return;
      }
      const now = Date.now();
      const candidates = candidateBlocks(now);
      if (now - lastAuto < 12000) return;
      const next = candidates.sort((a, b) => b.score - a.score || b.index - a.index)[0];
      if (!next || (state.entries.length && next.score < 3)) return;
      const quote = next.block.text.trim().slice(0, 180);
      const title = quote.split(/[。！？；\n]/)[0].slice(0, 32) || quote.slice(0, 32);
      const location = readingPositionLabel(next.block, next.index);
      const steps = [
        { title: '定位已读内容', detail: `${location}。${next.prior ? '阅读记录显示已读过这部分。' : '这段文字完整出现在阅读区域，并停留了一段时间。'}` },
        { title: '识别重点信号', detail: next.signals.length ? `${next.signals.join('；')}。` : '这段没有明显的提示词或数据，作为本篇的第一条上下文摘录。' },
        { title: '保留原文证据', detail: '保存该段的开头和原文位置，方便回看与核对。' },
      ];
      state.entries.unshift({ key: next.key, ...(doc.blockDocument && { blockId: next.block.id }), quote, title, location, savedAt: now, steps });
      state.entries.length = Math.min(state.entries.length, 20);
      lastAuto = now;
      this.save(doc.id, state);
      render();
    };
    panel.addEventListener('click', event => {
      const remove = event.target.closest('[data-remove-point]');
      const point = event.target.closest('[data-read-point]');
      if (event.target.closest('[data-pause-highlights]')) {
        this.paused = !this.paused;
        observations.clear();
        render();
      } else if (remove) {
        const key = remove.dataset.removePoint;
        state.entries = state.entries.filter(entry => entry.key !== key);
        state.hidden = [...state.hidden, key].slice(-100);
        this.save(doc.id, state);
        render();
      } else if (point) {
        const entry = state.entries.find(item => item.key === point.dataset.readPoint);
        if (entry) jump(entry);
      }
    }, { signal });
    panel.hidden = false;
    render();
    collect();
    const timer = setInterval(collect, 700);
    return () => { clearInterval(timer); control.abort(); panel.hidden = true; };
  }
}
