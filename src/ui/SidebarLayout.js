import { icon } from './icons.js';

const STORAGE_KEY = 'hackson.sidebar.collapsed';
const focusable = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]';

/** One navigation state across office, chat, and knowledge views. */
export function mountSidebarLayout(container, { onCloseTools, searchInput }) {
  const cleanup = new AbortController(), { signal } = cleanup;
  const phone = matchMedia('(max-width:767px)'), compact = matchMedia('(max-width:1023px)');
  let saved = null;
  try { saved = localStorage.getItem(STORAGE_KEY); } catch { /* Storage is optional. */ }
  let collapsed = saved === null ? compact.matches : saved === 'true';
  let mobileOpen = false;
  let focusFrame;
  const inertBefore = new Map();
  const toggle = container.querySelector('[data-sidebar-toggle]');
  const header = document.createElement('header');
  header.className = 'mobile-app-header';
  header.innerHTML = `<button class="mobile-menu-toggle" aria-label="打开导航菜单" aria-controls="sidebar" aria-expanded="false">${icon('menu')}</button><a href="#office" class="mobile-brand" aria-label="返回办公室"><span>知</span>知识星球</a><span class="mobile-page-title">办公室</span>`;
  document.body.prepend(header);
  const mobileToggle = header.querySelector('button');
  const backdrop = document.createElement('button');
  backdrop.className = 'sidebar-backdrop'; backdrop.hidden = true; backdrop.tabIndex = -1;
  backdrop.setAttribute('aria-label', '关闭导航菜单'); document.body.append(backdrop);

  function restoreInert() {
    for (const [element, previous] of inertBefore) element.inert = previous;
    inertBefore.clear();
  }

  function sync() {
    const open = phone.matches && mobileOpen;
    document.body.classList.toggle('sidebar-collapsed', collapsed);
    document.body.classList.toggle('sidebar-drawer-open', open);
    container.inert = phone.matches && !open;
    if (phone.matches && !open) container.setAttribute('aria-hidden', 'true');
    else container.removeAttribute('aria-hidden');
    if (open) {
      container.setAttribute('role', 'dialog'); container.setAttribute('aria-modal', 'true'); container.setAttribute('aria-label', '导航菜单');
      const siblings = [...document.querySelector('.app-shell').children, header];
      for (const element of siblings) {
        if (element === container || inertBefore.has(element)) continue;
        inertBefore.set(element, element.inert); element.inert = true;
      }
    } else {
      container.removeAttribute('role'); container.removeAttribute('aria-modal'); container.removeAttribute('aria-label'); restoreInert();
    }
    backdrop.hidden = !open;
    toggle.setAttribute('aria-expanded', String(phone.matches ? open : !collapsed));
    toggle.setAttribute('aria-label', phone.matches ? '关闭侧边栏' : collapsed ? '展开侧边栏' : '折叠侧边栏');
    toggle.title = toggle.getAttribute('aria-label');
    mobileToggle.setAttribute('aria-expanded', String(open));
    mobileToggle.setAttribute('aria-label', open ? '关闭导航菜单' : '打开导航菜单');
    container.querySelectorAll('[aria-label]').forEach(element => { if (element.matches('button, a')) element.title = element.getAttribute('aria-label'); });
  }

  function closeMobile(restoreFocus = false) {
    if (!mobileOpen) return;
    cancelAnimationFrame(focusFrame);
    mobileOpen = false; onCloseTools(); sync();
    if (restoreFocus) mobileToggle.focus();
  }

  function openMobile() {
    mobileOpen = true; sync();
    // Resolve the off-canvas visibility before transferring keyboard focus.
    container.getBoundingClientRect();
    toggle.focus({ preventScroll: true });
    cancelAnimationFrame(focusFrame);
    focusFrame = requestAnimationFrame(() => {
      if (mobileOpen && !container.contains(document.activeElement)) toggle.focus({ preventScroll: true });
    });
  }

  toggle.addEventListener('click', () => {
    onCloseTools();
    if (phone.matches) { closeMobile(true); return; }
    collapsed = !collapsed;
    try { localStorage.setItem(STORAGE_KEY, String(collapsed)); } catch { /* Optional preference. */ }
    sync();
  }, { signal });
  mobileToggle.addEventListener('click', openMobile, { signal });
  backdrop.addEventListener('click', () => closeMobile(true), { signal });
  header.querySelector('a').addEventListener('click', event => { event.preventDefault(); container.querySelector('.brand').click(); }, { signal });
  container.addEventListener('click', event => {
    if (event.target.closest('.history-conversation')) closeMobile();
  }, { capture: true, signal });
  document.addEventListener('keydown', event => {
    if (!phone.matches || !mobileOpen) return;
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopImmediatePropagation(); closeMobile(true);
    } else if (event.key === 'Tab') {
      const items = [...container.querySelectorAll(focusable)].filter(element => element.getClientRects().length && !element.hidden);
      const first = items[0], last = items.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  }, { capture: true, signal });
  function onBreakpoint() {
    mobileOpen = false;
    if (saved === null) {
      // A subsequent explicit toggle becomes a persistent preference.
      try { const stored = localStorage.getItem(STORAGE_KEY); collapsed = stored === null ? compact.matches : stored === 'true'; } catch { collapsed = compact.matches; }
    }
    onCloseTools(); sync();
  }
  phone.addEventListener('change', onBreakpoint, { signal }); compact.addEventListener('change', onBreakpoint, { signal });
  function syncViewport() {
    if (!window.visualViewport || window.visualViewport.scale === 1) {
      document.documentElement.style.setProperty('--app-height', `${Math.round(window.visualViewport?.height || innerHeight)}px`);
    }
  }
  window.addEventListener('resize', syncViewport, { signal }); window.visualViewport?.addEventListener('resize', syncViewport, { signal });
  sync(); syncViewport();
  return {
    closeMobile,
    setTitle: title => { header.querySelector('.mobile-page-title').textContent = title; },
    focusSearch: () => {
      if (phone.matches) openMobile();
      else if (collapsed) { collapsed = false; sync(); }
      searchInput.focus();
    },
    dispose: () => {
      cleanup.abort(); cancelAnimationFrame(focusFrame); restoreInert(); container.inert = false;
      document.body.classList.remove('sidebar-collapsed', 'sidebar-drawer-open');
      document.documentElement.style.removeProperty('--app-height'); header.remove(); backdrop.remove();
    },
  };
}
