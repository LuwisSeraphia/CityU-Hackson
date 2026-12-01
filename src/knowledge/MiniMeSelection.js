import { documentReadingBlocks } from './readingAnchors.js';

export function bindMiniMeSelection(body, doc, useSelection) {
  const control = new AbortController();
  const { signal } = control;
  const bar = document.createElement('section');
  bar.className = 'mini-reading-tools';
  bar.innerHTML = `<button type="button" draggable="true" class="mini-reading-avatar" title="选中正文后点击，或拖到选区卡片">Mini Me</button>
    <div class="mini-reading-target" hidden><p></p><button type="button" class="knowledge-primary">标记并关联历史知识</button></div>`;
  body.before(bar);
  const avatar = bar.querySelector('button');
  const target = bar.querySelector('.mini-reading-target');
  let current;
  const blocks = documentReadingBlocks(doc);

  function updateSelection() {
    const selection = window.getSelection();
    const quote = selection?.toString().trim().slice(0, 1400);
    const anchor = selection?.anchorNode;
    const root = anchor?.getRootNode();
    if (!quote || !anchor || (!body.contains(anchor) && !body.contains(root?.host ?? null))) return;
    const index = blocks.findIndex(block => block.text.includes(quote));
    const page = Number((anchor.parentElement?.closest?.('[data-page-number]'))?.dataset.pageNumber);
    const block = Number.isInteger(page) && page > 0
      ? blocks.find(item => (item.page ?? item.slide) === page && item.text.includes(quote)) ||
        blocks.find(item => (item.page ?? item.slide) === page)
      : blocks[index];
    current = { quote, block };
    target.querySelector('p').textContent = quote.slice(0, 120);
    target.hidden = false;
  }

  const activate = trigger => { if (current) useSelection(doc, current.quote, current.block, trigger); };
  avatar.addEventListener('click', () => activate('拖入认知分身'), { signal });
  target.querySelector('button').addEventListener('click', () => activate('主动标记'), { signal });
  document.addEventListener('selectionchange', updateSelection, { signal });
  avatar.addEventListener('dragstart', event => {
    if (!current) { event.preventDefault(); return; }
    event.dataTransfer.setData('application/x-mini-me-selection', 'active');
  }, { signal });
  target.addEventListener('dragover', event => {
    if (!event.dataTransfer.types.includes('application/x-mini-me-selection')) return;
    event.preventDefault();
    target.classList.add('is-target');
  }, { signal });
  target.addEventListener('dragleave', () => target.classList.remove('is-target'), { signal });
  target.addEventListener('drop', event => {
    if (!event.dataTransfer.types.includes('application/x-mini-me-selection')) return;
    event.preventDefault();
    target.classList.remove('is-target');
    activate('拖入认知分身');
  }, { signal });
  return () => { control.abort(); bar.remove(); };
}
