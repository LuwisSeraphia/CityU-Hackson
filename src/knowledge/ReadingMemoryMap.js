import { documentReadingBlocks, fingerprint } from './readingAnchors.js';
import { readingBlockId } from './ReadingTextRanges.js';

export function mountReadingMemoryMap(panel, { doc, body, api, memory, highlights, notify, onRecall }) {
  const controller = new AbortController();
  const { signal } = controller;
  const state = memory.getMap(doc.id);
  const seen = new Set(state.seen);
  const bookmarks = new Map(state.bookmarks.map(({ id, quote }) => [id, quote]));
  let blocks = [], nodes = [], cells = [], current, pinned, pinnedScroll, layoutFrame, saveTimer;
  let dirty = false, warned = false;

  panel.innerHTML = `
    <details open>
      <summary>阅读记忆地图 <span data-memory-position aria-live="off"></span></summary>
      <div class="memory-map-grid" aria-label="文章段落"></div>
      <div class="memory-map-key"><span data-state="seen">已读</span><span data-state="memory">记忆节点</span><span data-state="current">当前位置</span><span data-state="unread">未读</span></div>
      <div class="memory-map-actions"><button type="button" data-memory-bookmark aria-pressed="false">添加书签</button><button type="button" data-memory-recall>回顾前文</button></div>
      <ul class="memory-map-bookmarks" aria-label="书签"></ul>
    </details>`;
  const grid = panel.querySelector('.memory-map-grid');
  const label = panel.querySelector('[data-memory-position]');
  const bookmark = panel.querySelector('[data-memory-bookmark]');
  const recall = panel.querySelector('[data-memory-recall]');
  const list = panel.querySelector('.memory-map-bookmarks');

  function flush() {
    clearTimeout(saveTimer);
    if (!dirty) return;
    dirty = false;
    const saved = memory.saveMap(doc.id, { seen: [...seen], bookmarks: [...bookmarks].map(([id, quote]) => ({ id, quote })) });
    if (!saved && !warned) {
      warned = true;
      notify('无法保存阅读记忆，本次打开期间仍可使用。');
    }
  }
  function changed() {
    dirty = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 400);
  }

  function jump(id) {
    if (!api.scrollToBlock(id, 'start')) return;
    pinned = id;
    pinnedScroll = window.scrollY;
    current = id;
    paint();
  }

  function paint() {
    const marks = new Set([
      ...memory.getAnnotations(doc.id).flatMap(record => record.parts.map(part => part.blockId)),
      ...memory.getExplanations(doc.id).flatMap(record => record.parts.map(part => part.blockId)),
      ...(highlights?.records(doc.id).entries ?? []).map(record => record.blockId),
    ]);
    cells.forEach((cell, index) => {
      const id = blocks[index].id;
      const status = id === current ? 'current' : bookmarks.has(id) || marks.has(id) ? 'memory' : seen.has(id) ? 'seen' : 'unread';
      if (cell.dataset.state === status) return;
      cell.dataset.state = status;
      cell.setAttribute('aria-current', id === current ? 'location' : 'false');
    });
    const position = blocks.findIndex(block => block.id === current);
    label.textContent = position < 0 ? '' : (position + 1) + ' / ' + blocks.length;
    bookmark.disabled = position < 0;
    bookmark.textContent = bookmarks.has(current) ? '移除书签' : '添加书签';
    bookmark.setAttribute('aria-pressed', String(bookmarks.has(current)));
    recall.disabled = position <= 0;
  }

  function renderBookmarks() {
    const positions = new Map(blocks.map((block, index) => [block.id, index]));
    list.replaceChildren(...[...bookmarks].sort(([a], [b]) => (positions.get(a) ?? Infinity) - (positions.get(b) ?? Infinity)).map(([id, quote]) => {
      const item = document.createElement('li');
      const link = document.createElement('button');
      const remove = document.createElement('button');
      link.type = remove.type = 'button';
      const index = positions.get(id);
      link.textContent = (index === undefined ? '原段落已删除' : '第 ' + (index + 1) + ' 段') + ' · ' + (blocks[index]?.text.slice(0, 44) || quote);
      link.disabled = index === undefined;
      link.onclick = () => jump(id);
      remove.textContent = '×';
      remove.setAttribute('aria-label', '删除书签 ' + quote);
      remove.onclick = () => { bookmarks.delete(id); changed(); renderBookmarks(); paint(); };
      item.append(link, remove);
      return item;
    }));
  }

  function refresh() {
    layoutFrame = 0;
    if (panel.offsetParent === null) return;
    let left = 0, right = nodes.length - 1;
    const top = Math.max(0, body.closest('.zhihu-web-content').getBoundingClientRect().top);
    const bottom = window.innerHeight;
    while (left < right) {
      const mid = Math.floor((left + right) / 2);
      if (nodes[mid].getBoundingClientRect().bottom > top + 12) right = mid;
      else left = mid + 1;
    }
    if (!pinned && blocks[left]) current = blocks[left].id;
    if (api.isReading()) {
      for (let index = Math.max(0, left - 1); index < nodes.length; index++) {
        const rect = nodes[index].getBoundingClientRect();
        if (rect.top >= bottom) break;
        if (rect.bottom > top && !seen.has(blocks[index].id)) {
          seen.add(blocks[index].id);
          changed();
        }
      }
    }
    paint();
  }
  function schedule() {
    if (!layoutFrame) layoutFrame = requestAnimationFrame(refresh);
  }
  function renderBlocks() {
    const projected = api.projected();
    const entries = documentReadingBlocks(projected).map(block => [block, api.elementFor(block.id)]).filter(([, node]) => node);
    blocks = entries.map(([block]) => block);
    nodes = entries.map(([, node]) => node);
    if (!blocks.some(block => block.id === pinned)) pinned = undefined;
    if (!blocks.some(block => block.id === current)) current = blocks[0]?.id;
    panel.hidden = !blocks.length && !bookmarks.size;
    const sameOrder = cells.length === blocks.length && cells.every((cell, index) => cell.dataset.block === blocks[index].id);
    if (!sameOrder) {
      cells = blocks.map(block => {
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.dataset.block = block.id;
        cell.onclick = () => jump(block.id);
        return cell;
      });
      grid.replaceChildren(...cells);
    }
    cells.forEach((cell, index) => {
      cell.title = '第 ' + (index + 1) + ' 段 · ' + blocks[index].text.slice(0, 90);
      cell.setAttribute('aria-label', cell.title);
    });
    renderBookmarks();
    paint();
    schedule();
  }

  bookmark.onclick = () => {
    const block = blocks.find(item => item.id === current);
    if (!block) return;
    if (bookmarks.has(block.id)) bookmarks.delete(block.id);
    else bookmarks.set(block.id, block.text.slice(0, 44));
    changed();
    renderBookmarks();
    paint();
  };
  recall.onclick = () => {
    const block = blocks.find(item => item.id === current);
    if (!block) return;
    flush();
    const live = api.projected();
    onRecall({ origin: 'browser', document_id: live.id, title: live.title, version: fingerprint(live.text),
      intent: 'memory', blockId: block.id, quote: block.text.slice(0, 120) });
  };
  window.addEventListener('scroll', event => {
    if (event.target === document || event.target === window || event.target.contains?.(body)) {
      if (window.scrollY !== pinnedScroll) pinned = undefined;
      schedule();
    }
  }, { signal, capture: true, passive: true });
  window.addEventListener('resize', schedule, { signal });
  const unpin = () => { pinned = undefined; schedule(); };
  window.addEventListener('wheel', event => { if (!panel.contains(event.target) && !event.target.closest?.('.desk-chat')) unpin(); }, { signal, passive: true });
  window.addEventListener('touchmove', event => { if (body.contains(event.target)) unpin(); }, { signal, passive: true });
  window.addEventListener('keydown', event => {
    if (['PageDown', 'PageUp', 'Home', 'End'].includes(event.key) && !panel.contains(event.target)) unpin();
  }, { signal });
  document.addEventListener('selectionchange', () => {
    const selection = window.getSelection();
    if (!body.contains(selection?.anchorNode)) return;
    const id = readingBlockId(selection.anchorNode);
    if (!blocks.some(block => block.id === id)) return;
    pinned = current = id;
    pinnedScroll = window.scrollY;
    paint();
  }, { signal });
  window.addEventListener('pagehide', flush, { signal });
  const unsubscribe = api.onDocumentChange(renderBlocks);
  renderBlocks();
  const dispose = () => {
    cancelAnimationFrame(layoutFrame);
    flush();
    unsubscribe();
    controller.abort();
    panel.hidden = true;
    panel.replaceChildren();
  };
  dispose.refresh = paint;
  return dispose;
}
