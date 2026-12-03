import { icon } from './icons.js';
import { mountSidebarLayout } from './SidebarLayout.js';
const navigation = [
  ['chat', '新建对话'],
  ['knowledge', '知识书墙'],
  ['zhihu', '阅读角'],
  ['reuse', '知识复用', 'archive'],
  ['alchemy', '知识化学反应', 'workflow'],
  ['office', '办公室'],
];
export function Sidebar(container, onNavigate) {
  container.innerHTML = `
    <div class="sidebar-header"><a class="brand" href="#office" aria-label="知乎知识星球办公室"><span class="zhihu-mark">知</span><span class="brand-name">知乎</span><span class="brand-caption">知识星球</span></a><button class="sidebar-toggle" data-sidebar-toggle aria-label="折叠侧边栏" aria-expanded="true" aria-controls="sidebar-navigation">${icon('sidebar')}</button></div>
    <button class="sidebar-search-shortcut" aria-label="搜索导航" title="搜索导航">${icon('search')}</button>
    <label class="sidebar-search">${icon('search')}<input placeholder="搜索" aria-label="搜索导航"><kbd>⌘ K</kbd></label>
    <nav id="sidebar-navigation" aria-label="主导航">${navigation.map(([symbol, title, glyph = symbol]) => `
      ${symbol === 'knowledge' ? '<p class="nav-caption">本地知识库</p>' : ''}
      ${symbol === 'office' ? '<p class="nav-caption">对话</p>' : ''}
      <button class="nav-link ${symbol === 'office' ? 'active' : ''}" data-nav="${symbol}" aria-label="${title}" ${symbol === 'office' ? 'aria-current="page"' : ''}>${icon(glyph)}<span>${title}</span></button>`).join('')}
    </nav>
    <footer><button class="account-button" aria-label="设置">${icon('user')}<span>设置</span></button><button class="notification-button" aria-label="查看通知">${icon('bell')}</button></footer>`;
  function navigate(page) { layout.closeMobile(); onNavigate(page); setActive(page); }
  container.querySelectorAll('[data-nav]').forEach(button => { button.onclick = () => navigate(button.dataset.nav); });
  container.querySelector('.account-button').onclick = () => navigate('settings');
  container.querySelector('.notification-button').onclick = () => navigate('notifications');
  const search = container.querySelector('input');
  const layout = mountSidebarLayout(container, { searchInput: search });
  container.querySelector('.sidebar-search-shortcut').onclick = () => layout.focusSearch();
  search.oninput = () => {
    const query = search.value.trim().toLowerCase();
    container.querySelectorAll('[data-nav], .history-conversation').forEach(button => { button.hidden = !button.textContent.toLowerCase().includes(query); });
  };
  function setActive(page) {
    layout.setTitle([...navigation, ['settings', '设置'], ['notifications', '通知']].find(([id]) => id === page)?.[1] || '知识星球');
    container.querySelectorAll('[data-nav]').forEach(button => {
      button.classList.toggle('active', button.dataset.nav === page);
      if (button.dataset.nav === page) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
    });
  }
  container.querySelector('.brand').onclick = event => { event.preventDefault(); navigate('office'); };
  return { focusSearch: () => layout.focusSearch(), setActive, dispose: () => layout.dispose() };
}
