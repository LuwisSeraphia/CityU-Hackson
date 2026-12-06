import { blockTextNodes, rangeInText } from './ReadingTextRanges.js';
import { fingerprint, restoreAnchor } from './readingAnchors.js';
import { showReadingContext } from './ReadingContextCard.js';
import { buildReconnectionExcerpt } from './ReadingReconnection.js';

// Bound the AI excerpt to lines fully above the saved viewport.
function readPrefixLength(paragraph, top) {
  const nodes = blockTextNodes(paragraph);
  if (!nodes.length || paragraph.getBoundingClientRect().top >= top) return 0;
  const text = nodes.map(node => node.data).join('');
  let start = 0;
  let end = text.length;
  while (start < end) {
    const mid = Math.ceil((start + end) / 2);
    const range = rangeInText(nodes, mid - 1, mid);
    if (range.getBoundingClientRect().bottom <= top) start = mid;
    else end = mid - 1;
  }
  return /[\uD800-\uDBFF]/.test(text.charAt(start - 1)) ? start - 1 : start;
}

export function trackReading({ body, container, doc, paragraphs, nodes, store, onStorageError, resumeHost, autoResume = false, showResume = true, isReading = () => true }) {
  const version = fingerprint(doc.text);
  const checkpoint = store.get(doc.id);
  const resume = restoreAnchor(paragraphs, checkpoint, version, doc.text.length);
  const listeners = new AbortController();
  const { signal } = listeners;
  let timer;
  let pending = false;
  let warned = false;
  const scrollContainer = () => /auto|scroll/.test(getComputedStyle(container).overflowY) &&
    container.scrollHeight > container.clientHeight ? container : null;
  const viewportTop = () => {
    const scroller = scrollContainer();
    return scroller ? Math.max(0, scroller.getBoundingClientRect().top + scroller.clientTop) : 0;
  };
  const readingOffset = () => viewportTop() - body.getBoundingClientRect().top;

  showReadingContext({
    body, checkpoint, resume: showResume ? resume : null, doc, store, signal, resumeHost,
    excerpt: buildReconnectionExcerpt(doc.text, checkpoint, version),
    onResume: resumePosition,
  });

  function resumePosition() {
    if (!resume || signal.aborted) return;
    const target = nodes[resume.index];
    if (!target) return;
    const rect = target.getBoundingClientRect();
    (scrollContainer() ?? window).scrollBy({
      top: rect.top - viewportTop() + rect.height * resume.fraction,
      behavior: 'instant',
    });
  }
  if (autoResume && resume) requestAnimationFrame(resumePosition);

  function flush() {
    clearTimeout(timer);
    if (!pending || !nodes.length || !isReading()) return;
    pending = false;
    const top = viewportTop();
    const bounds = body.getBoundingClientRect();
    if (bounds.bottom <= top || bounds.top >= window.innerHeight) return;
    let left = 0;
    let right = nodes.length - 1;
    while (left < right) {
      const mid = Math.floor((left + right) / 2);
      if (nodes[mid].getBoundingClientRect().bottom > top) right = mid;
      else left = mid + 1;
    }
    const { offset, text } = paragraphs[left];
    const rect = nodes[left].getBoundingClientRect();
    const fraction = Math.max(0, Math.min(1, (top - rect.top) / Math.max(1, rect.height)));
    const progress = (offset + text.length * fraction) / doc.text.length;
    const excerptStart = Math.max(0, Math.min(Math.floor(text.length * fraction) - 32, text.length - 160));
    const scroller = scrollContainer();
    const viewportBottom = scroller
      ? Math.min(window.innerHeight, scroller.getBoundingClientRect().top + scroller.clientTop + scroller.clientHeight)
      : window.innerHeight;
    const saved = store.saveCheckpoint(doc.id, {
      version, offset, fraction, progress, quote: text.slice(0, 80),
      ...(paragraphs[left].id ? { blockId: paragraphs[left].id } : {}),
      excerpt: text.slice(excerptStart, excerptStart + 160),
      readEnd: offset + readPrefixLength(nodes[left], top),
      finished: bounds.top < top && (doc.structuredBlocks ? bounds.bottom : nodes.at(-1).getBoundingClientRect().bottom) <= viewportBottom,
      savedAt: Date.now(),
    });
    if (!saved && !warned) {
      warned = true;
      onStorageError();
    }
  }

  let previousOffset = readingOffset();
  window.addEventListener('scroll', event => {
    if (!nodes.length || !isReading()) return;
    if (event.target !== document && event.target !== window && event.target !== container &&
        !(event.target instanceof Element && event.target.contains(body))) return;
    const offset = readingOffset();
    if (offset === previousOffset) return;
    previousOffset = offset;
    if (!pending) timer = setTimeout(flush, 250);
    pending = true;
  }, { capture: true, passive: true, signal });
  window.addEventListener('pagehide', flush, { signal });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flush();
  }, { signal });
  return () => {
    flush();
    listeners.abort();
  };
}
