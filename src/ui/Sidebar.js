import { icon } from './icons.js';
import { mountSidebarLayout, brandContent } from './SidebarLayout.js';
const sections = [
  {
    id: 'explore', title: '编辑探索',
    links: [['planet', '知识星球', 'orbit'], ['desk', '写作台', 'pen']],
  },
  {
    id: 'office', title: '看山功能',
    links: [['mini-me', '分身', 'kanshan'], ['office', '办公室']],
  },
  {
    id: 'personal', title: '后台设置',
    links: [['knowledge', '知识书墙'], ['chat', '总控台']],
  },
];
const navigation = sections.flatMap(section => section.links);
export function Sidebar(container, onNavigate) {
  container.innerHTML = `
    <div class="sidebar-header"><a class="brand" href="#office" aria-label="知乎知识星球办公室">${brandContent}</a><button class="sidebar-toggle" data-sidebar-toggle aria-label="折叠侧边栏" aria-expanded="true" aria-controls="sidebar-navigation">${icon('sidebar')}</button></div>
    <nav id="sidebar-navigation" aria-label="主导航">${sections.map(({ id, title, links }) => `
      <div data-nav-section="${id}" role="group" aria-label="${title}">
        <p class="nav-caption">${title}</p>
        ${links.map(([symbol, label, glyph = symbol]) => `
          <button class="nav-link ${symbol === 'office' ? 'active' : ''}" data-nav="${symbol}" aria-label="${label}" ${symbol === 'office' ? 'aria-current="page"' : ''}>${icon(glyph)}<span>${label}</span></button>`).join('')}
      </div>`).join('')}
    </nav>
    <footer><button class="account-button" aria-label="设置">${icon('user')}<span>设置</span></button><button class="notification-button" aria-label="查看通知">${icon('bell')}</button></footer>`;
  function navigate(page) { layout.closeMobile(); onNavigate(page); setActive(page); }
  container.querySelectorAll('[data-nav]').forEach(button => { button.onclick = () => navigate(button.dataset.nav); });
  container.querySelector('.account-button').onclick = () => navigate('settings');
  container.querySelector('.notification-button').onclick = () => navigate('notifications');
  const layout = mountSidebarLayout(container);
  function setActive(page) {
    layout.setTitle([...navigation, ['settings', '设置'], ['notifications', '通知']].find(([id]) => id === page)?.[1] || '知识星球');
    container.querySelectorAll('[data-nav]').forEach(button => {
      button.classList.toggle('active', button.dataset.nav === page);
      if (button.dataset.nav === page) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
    });
  }
  container.querySelector('.brand').onclick = event => { event.preventDefault(); navigate('office'); };
  return { setActive, dispose: () => layout.dispose() };
}
