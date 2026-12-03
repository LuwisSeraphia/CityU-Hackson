import { documentReadingBlocks } from './readingAnchors.js';

export function bindMiniMeSelection(bar, body, doc, openAgent) {
  const control = new AbortController();
  const { signal } = control;
  const target = bar.querySelector('.mini-reading-target');
  const avatar = bar.querySelector('.mini-reading-avatar');
  let current;
  const blocks = doc?.text ? documentReadingBlocks(doc) : [];

  function updateSelection() {
    if (!body || !doc?.text) return;
    const selection = window.getSelection();
    const quote = selection?.toString().trim().slice(0, 1400);
    const anchor = selection?.anchorNode;
    const root = anchor?.getRootNode();
    if (!quote || !anchor || (!body.contains(anchor) && !body.contains(root?.host ?? null))) return;
    const anchorId = anchor.parentElement?.closest('[data-block-id]')?.dataset.blockId
      ?? anchor.parentElement?.closest('[data-mini-block-id]')?.dataset.miniBlockId;
    const page = Number((anchor.parentElement?.closest?.('[data-page-number]'))?.dataset.pageNumber);
    const block = Number.isInteger(page) && page > 0
      ? blocks.find(item => (item.page ?? item.slide) === page && item.text.includes(quote)) ||
        blocks.find(item => (item.page ?? item.slide) === page)
      : blocks.find(block => block.id === anchorId) ?? blocks.find(block => block.text.includes(quote));
    showSelection({ quote, block });
  }

  function showSelection(selection) {
    current = selection;
    const excerpt = target.querySelector('[data-pet-quote]');
    excerpt.textContent = selection.quote.slice(0, 120);
    excerpt.hidden = false;
  }

  function setOpen(open) {
    target.hidden = !open;
    avatar.setAttribute('aria-expanded', String(open));
  }
  const excerpt = target.querySelector('[data-pet-quote]');
  excerpt.hidden = true;
  setOpen(false);
  body?.addEventListener('reading-block-selected', event => {
    showSelection(event.detail);
    setOpen(true);
    target.querySelector('[data-pet-agent]')?.focus({ preventScroll: true });
  }, { signal });
  avatar.addEventListener('click', () => setOpen(target.hidden), { signal });
  target.addEventListener('click', event => {
    const agent = event.target.closest('[data-pet-agent]');
    if (!agent) return;
    setOpen(false);
    openAgent(agent.dataset.petAgent, doc, current);
  }, { signal });
  bar.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || target.hidden) return;
    event.stopPropagation();
    setOpen(false);
    avatar.focus();
  }, { signal });
  document.addEventListener('selectionchange', updateSelection, { signal });
  return () => { control.abort(); setOpen(false); };
}

export function bindReadingPetDrag(bar, position, onTurn) {
  const control = new AbortController();
  const { signal } = control;
  const avatar = bar.querySelector('.mini-reading-avatar');
  let gesture;
  let suppressClick = false;

  function place(left, top) {
    const edge = 8;
    const viewportWidth = document.documentElement.clientWidth;
    const viewportHeight = document.documentElement.clientHeight;
    const header = document.querySelector('.mobile-app-header');
    const topEdge = Math.max(edge, (header?.getBoundingClientRect().bottom ?? 0) + edge);
    const width = bar.offsetWidth;
    const height = bar.offsetHeight;
    if (!width || !height) return;
    const x = Math.max(edge, Math.min(left, viewportWidth - width - edge));
    const y = Math.max(topEdge, Math.min(top, viewportHeight - height - edge));
    Object.assign(position, { x, y });
    Object.assign(bar.style, { left: `${x}px`, top: `${y}px`, right: 'auto', bottom: 'auto' });
    const noteWidth = Math.min(245, viewportWidth - 48);
    const noteLeft = Math.max(edge, Math.min(x + width - noteWidth, viewportWidth - noteWidth - edge));
    bar.style.setProperty('--pet-note-left', `${noteLeft - x}px`);
    bar.classList.toggle('note-below', y - topEdge < 250);
  }

  function faceMovement(dx, dy) {
    if (Math.hypot(dx, dy) < 2) return;
    position.heading = Math.atan2(dx, dy);
    onTurn(position.heading);
  }

  function restorePosition() {
    if (position.x !== undefined) place(position.x, position.y);
  }
  const observer = new ResizeObserver(restorePosition);
  observer.observe(bar);
  restorePosition();
  window.addEventListener('resize', restorePosition, { signal });
  avatar.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    const { left, top } = bar.getBoundingClientRect();
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, left, top };
    suppressClick = false;
    avatar.setPointerCapture(event.pointerId);
  }, { signal });
  avatar.addEventListener('pointermove', event => {
    if (gesture?.id !== event.pointerId) return;
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (!suppressClick && Math.hypot(dx, dy) < 5) return;
    suppressClick = true;
    bar.classList.add('is-moving');
    place(gesture.left + dx, gesture.top + dy);
    faceMovement(dx - (gesture.lastDx ?? 0), dy - (gesture.lastDy ?? 0));
    Object.assign(gesture, { lastDx: dx, lastDy: dy });
  }, { signal });
  avatar.addEventListener('lostpointercapture', () => {
    gesture = null;
    bar.classList.remove('is-moving');
  }, { signal });
  avatar.addEventListener('click', event => {
    if (!suppressClick || !event.detail) return;
    suppressClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, { capture: true, signal });
  avatar.addEventListener('keydown', event => {
    const delta = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] }[event.key];
    if (!Array.isArray(delta)) return;
    event.preventDefault();
    const { left, top } = bar.getBoundingClientRect();
    place(left + delta[0], top + delta[1]);
    faceMovement(...delta);
  }, { signal });
  return () => { observer.disconnect(); control.abort(); };
}
