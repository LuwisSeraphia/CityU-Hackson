import { documentReadingBlocks } from './readingAnchors.js';
import { readingBlockId } from './ReadingTextRanges.js';

export function bindMiniMeSelection(bar, body, doc, openAgent, { getDoc = () => doc, openAssistant } = {}) {
  const control = new AbortController();
  const { signal } = control;
  const target = bar.querySelector('.mini-reading-target');
  const avatar = bar.querySelector('.mini-reading-avatar');
  let current;

  function updateSelection() {
    const currentDoc = getDoc();
    if (!body || !currentDoc?.text) return;
    const blocks = documentReadingBlocks(currentDoc);
    const selection = window.getSelection();
    const quote = selection?.toString().trim().slice(0, 1400);
    const anchor = selection?.anchorNode;
    const root = anchor?.getRootNode();
    if (!quote || !anchor || (!body.contains(anchor) && !body.contains(root?.host ?? null))) {
      if (document.activeElement !== avatar && !target.contains(document.activeElement)) showSelection(null);
      return;
    }
    const anchorId = readingBlockId(anchor)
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
    avatar.title = selection ? '带着所选原文进入对话' : '打开看山共享对话';
  }

  const assistant = target.querySelector('[data-pet-writing-assistant]');
  if (assistant) {
    assistant.hidden = !openAssistant;
    assistant.addEventListener('click', () => { if (openAssistant) openAssistant(current); }, { signal });
  }
  body?.addEventListener('reading-block-selected', event => showSelection(event.detail), { signal });
  avatar.addEventListener('click', () => openAgent(getDoc(), current), { signal });
  document.addEventListener('selectionchange', updateSelection, { signal });
  return () => control.abort();
}
