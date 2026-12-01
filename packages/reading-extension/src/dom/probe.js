import { ArticleDOMRegistry } from './extract.js';

/** Read-only lifecycle adapter shared by the content script and browser fixture. */
export function createDOMProbe({ document, getHref = () => document.location.href, onSnapshot = () => {}, scanDelayMs = 250, navigationIntervalMs = 750 }) {
  const registry = new ArticleDOMRegistry(), win = document.defaultView;
  let latest = { status: 'waiting', message: '等待文章 DOM', article: null }, timer, disposed = false, lastHref;
  const scan = () => {
    if (disposed) return latest;
    lastHref = getHref(); latest = registry.extract(document, lastHref); onSnapshot(latest); return latest;
  };
  const schedule = () => {
    // Throttle, rather than an endlessly delayed debounce on busy React pages.
    if (disposed || timer) return;
    timer = win.setTimeout(() => { timer = null; scan(); }, scanDelayMs);
  };
  const observer = new win.MutationObserver(schedule);
  observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'hidden', 'aria-hidden'] });
  // Isolated worlds cannot safely patch the page's history methods. Polling also catches
  // pushState without DOM changes; no webNavigation/history/tabs permission is necessary.
  const navigationTimer = win.setInterval(() => { if (getHref() !== lastHref) schedule(); }, navigationIntervalMs);
  const dispose = () => {
    disposed = true; observer.disconnect(); win.clearInterval(navigationTimer); win.clearTimeout(timer); registry.clear();
    for (const event of ['popstate', 'hashchange', 'pageshow']) win.removeEventListener(event, schedule);
    win.removeEventListener('pagehide', pagehide);
  };
  const pagehide = event => { if (!event.persisted) dispose(); };
  for (const event of ['popstate', 'hashchange', 'pageshow']) win.addEventListener(event, schedule);
  win.addEventListener('pagehide', pagehide);
  scan();
  return { registry, scan, dispose };
}
