import './style.css';
import './theme.css';
import './responsive.css';
import './knowledge/miniMeReuse.css';
import './knowledge/knowledgeGraph.css';
import * as THREE from 'three';
import { SceneManager, AnimationLoop, IslandOfficeScene, RaycastManager, RiggedAgent, loadRiggedModel, layoutWorldLabels, KNOWLEDGE_ZONES } from '@cityu/tree-js';
import { AgentStore, STATE_LABELS } from './state/AgentStore.js';
import { Sidebar } from './ui/Sidebar.js';
import { StatusPanel } from './ui/StatusPanel.js';
import { AgentPanel } from './ui/AgentPanel.js';
import { ChatDrawer } from './ui/ChatDrawer.js';
import { KnowledgeStore } from './knowledge/KnowledgeStore.js';
import { ReadingMemoryStore } from './knowledge/ReadingMemoryStore.js';
import { ReadingRecoveryDialog } from './knowledge/ReadingRecoveryDialog.js';
import { KnowledgePanel, knowledgeReuseRoute } from './knowledge/KnowledgePanel.js';
import { WorkspacePanel } from './ui/WorkspacePanel.js';

const store = new AgentStore();
const notify = message => {
  const toast = document.querySelector('#toast');
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(notify.timeout);
  notify.timeout = setTimeout(() => toast.classList.remove('visible'), 3200);
};
const knowledge = new KnowledgeStore();
const exampleCount = knowledge.addExamples({ automatic: true });
if (exampleCount && !knowledge.persisted) notify('已加载示例知识，存储不可用，刷新后修改可能丢失');
function retrieveKnowledge(id, query) {
  const actor = office?.agents.get(id);
  if (!actor || actor.trip || actor.gesture?.staged || (actor.canUseAisle && !actor.canUseAisle())) { notify('伙伴正在走动、取书或通道正忙，请稍后调用'); return null; }
  const hits = knowledge.search(query);
  if (!hits.length) { notify('未找到相关片段，请先添加资料或调整问题'); return null; }
  store.assignTask(id, query);
  chatDrawer.close(); workspacePanel.dialog.close(); store.select(null);
  if (loop) { loop.paused = false; updatePauseButton(); }
  const started = office.retrieve(id, () => {
    notify('伙伴已取书回到工位，可查看检索来源');
    knowledgePanel.showResults(hits);
  });
  if (!started) { notify('暂时无法启动取书，请稍后重试'); return null; }
  knowledgePanel.showResults(hits);
  notify('正在调用知识区：伙伴前往图书墙取书');
  return { hits };
}
const readingMemory = new ReadingMemoryStore();
const knowledgePanel = new KnowledgePanel(knowledge, store.getSnapshot().agents, retrieveKnowledge, notify, readingMemory);
const workspacePanel = new WorkspacePanel(store);
const chatDrawer = new ChatDrawer(store, notify, { knowledgeSearch: query => knowledge.search(query) });
function navigate(page, readingId) {
  if (page === 'knowledge' || page === 'zhihu' || page === 'reuse' || page === 'alchemy') {
    chatDrawer.close();
    workspacePanel.dialog.close();
    store.select(null);
    if (page === 'knowledge') {
      knowledgePanel.open('all');
    } else {
      if (readingId || !knowledgePanel.root.open || knowledgePanel.mode !== 'zhihu') {
        knowledgePanel.open('zhihu', readingId);
      }
      knowledgePanel.showLibraryTab(page === 'zhihu' ? 'library' : page);
    }
    return;
  }
  knowledgePanel.root.close();
  if (page === 'chat') { workspacePanel.dialog.close(); chatDrawer.open(); }
  else { chatDrawer.close(); if (page === 'office') workspacePanel.dialog.close(); else workspacePanel.open(page); }
}
const sidebar = Sidebar(document.querySelector('#sidebar'), navigate);
knowledgePanel.onLibraryTabChange = tab => sidebar.setActive(tab === 'library' ? 'zhihu' : tab);
const readingRecovery = new ReadingRecoveryDialog({
  store: readingMemory,
  openArticle(id) {
    navigate('zhihu', id);
    sidebar.setActive('zhihu');
    return knowledgePanel.root.querySelector('.zhihu-reader');
  },
});
knowledgePanel.onReadingRecovery = entry => readingRecovery.openPosition(entry);
knowledgePanel.onReadingReopened = (entry, article) => readingRecovery.reopen(entry, article);
knowledgePanel.onReadingStopped = () => readingRecovery.closeArticle();
knowledgePanel.onClose = () => { if (!chatDrawer.root.open) sidebar.setActive('office'); };
workspacePanel.onClose = () => { if (!chatDrawer.root.open && !knowledgePanel.root.open) sidebar.setActive('office'); };
chatDrawer.onClose = () => { if (!workspacePanel.dialog.open && !knowledgePanel.root.open) sidebar.setActive('office'); };
const historyList = document.createElement('div');
historyList.className = 'conversation-history';
document.querySelector('.sidebar nav').append(historyList);
const stopHistory = chatDrawer.conversations.subscribe(() => {
  historyList.replaceChildren();
  const heading = document.createElement('p'); heading.className = 'nav-caption'; heading.textContent = '历史对话'; historyList.append(heading);
  for (const session of chatDrawer.conversations.sessions) {
    const button = document.createElement('button');
    button.className = 'history-conversation';
    button.textContent = (!session.backendId && session.messages.length ? '旧记录 · ' : '') + session.title; button.title = session.title;
    button.classList.toggle('active', chatDrawer.conversations.activeId === session.id);
    button.onclick = () => { knowledgePanel.close(); workspacePanel.dialog.close(); chatDrawer.open(session.id); sidebar.setActive('chat'); };
    historyList.append(button);
  }
});
const statusPanel = new StatusPanel(document.querySelector('#status-panel'), store);
const agentPanel = new AgentPanel(document.querySelector('#agent-panel'), store, () => {}, (id, message) => {
  if (store.assignTask(id, message)) notify('任务已交代，Agent 开始工作');
}, (id, name) => playAgentGesture(id, name));
const container = document.querySelector('#scene-container');
const labels = document.querySelector('#agent-labels');
const projected = new THREE.Vector3();
const definitions = store.getSnapshot().agents;
labels.innerHTML = definitions.map(agent => `<button class="world-label" data-agent="${agent.id}" style="--agent-color:${agent.color}" aria-label="选择 ${agent.name}"><span class="label-name"><i></i>${agent.name}</span><span class="label-state">${STATE_LABELS[agent.state]}</span></button>`).join('');
const labelElements = new Map([...labels.children].map(label => [label.dataset.agent, label]));
const libraryLabel = document.createElement('button');
libraryLabel.className = 'world-label library-label';
libraryLabel.innerHTML = '<span class="label-name">▥ 知识墙</span><span class="label-state">载入知识…</span>';
labels.append(libraryLabel);
function openWallCategory(category = '') {
  chatDrawer.close(); workspacePanel.dialog.close(); store.select(null);
  if (category) knowledgePanel.openCategory(category);
  else { knowledgePanel.category = ''; office?.library.selectCategory(null); knowledgePanel.open(); }
  sidebar.setActive('knowledge');
}
libraryLabel.onclick = () => openWallCategory();
labels.addEventListener('click', event => {
  const label = event.target.closest('[data-agent]');
  if (label) { store.select(label.dataset.agent); office?.agents.get(label.dataset.agent)?.playGesture('Nod'); }
});

let manager, office, raycast, loop, unsubscribe, initializationDisposed = false;
// Accessible companion controls keep the five spatial entrances legible on small screens.
const wallDock = document.createElement('nav'); wallDock.className = 'knowledge-wall-dock';
wallDock.setAttribute('aria-label', '知识墙分区入口');
wallDock.innerHTML = '<button type="button" class="wall-dock-heading" aria-controls="wall-category-entrances" aria-expanded="true"><strong>知识墙</strong><span data-wall-total></span><span data-wall-toggle>收起 ▴</span></button><div id="wall-category-entrances" class="wall-zone-buttons"></div>';
const wallToggle = wallDock.querySelector('.wall-dock-heading');
const wallCategoryEntrances = wallDock.querySelector('.wall-zone-buttons');
function setWallCollapsed(collapsed) {
  wallCategoryEntrances.hidden = collapsed;
  wallToggle.setAttribute('aria-expanded', String(!collapsed));
  wallToggle.setAttribute('aria-label', `${collapsed ? '展开' : '收起'}知识墙分区`);
  wallDock.querySelector('[data-wall-toggle]').textContent = collapsed ? '展开 ▾' : '收起 ▴';
  if (collapsed) office?.library.setHoveredCategory(null);
}
let wallCollapsed = false;
try { wallCollapsed = localStorage.getItem('office-knowledge-wall-collapsed') === 'true'; } catch { /* optional storage */ }
setWallCollapsed(wallCollapsed);
wallToggle.onclick = () => {
  wallCollapsed = !wallCollapsed; setWallCollapsed(wallCollapsed);
  try { localStorage.setItem('office-knowledge-wall-collapsed', String(wallCollapsed)); } catch { /* optional storage */ }
};
document.querySelector('.office-stage').after(wallDock);
const wallButtons = new Map();
for (const zone of KNOWLEDGE_ZONES) {
  const button = document.createElement('button'); button.style.setProperty('--zone-color', zone.color);
  const title = document.createElement('strong'); title.textContent = zone.id;
  const count = document.createElement('span'); button.append(title, count);
  button.onclick = () => openWallCategory(zone.id);
  button.onpointerenter = button.onfocus = () => office?.library.setHoveredCategory(zone.id);
  button.onpointerleave = button.onblur = () => office?.library.setHoveredCategory(null);
  wallDock.querySelector('.wall-zone-buttons').append(button); wallButtons.set(zone.id, button);
}
function syncWallData(stats) {
  office?.library.syncCategories(stats);
  const total = knowledge.documents.length;
  const custom = stats.filter(category => !wallButtons.has(category.name)).reduce((sum, category) => sum + category.count, 0);
  wallDock.querySelector('[data-wall-total]').textContent = `${total} 份收藏${custom ? ` · 其他分区 ${custom} 份可在全部中查看` : ''}`;
  libraryLabel.querySelector('.label-state').textContent = `${total} 份收藏 · 查看全部 ↗`;
  for (const [name, button] of wallButtons) {
    const category = stats.find(item => item.name === name);
    button.disabled = !category; button.querySelector('span').textContent = category ? `${category.count} 份 ↗` : '分区已移除';
    button.setAttribute('aria-label', `${name}，${category?.count ?? 0} 份知识，打开分区`);
  }
}
const stopKnowledgeWall = knowledge.subscribe(syncWallData);
knowledgePanel.onCategoryChange = category => {
  office?.library.selectCategory(category);
  wallButtons.forEach((button, name) => button.setAttribute('aria-pressed', String(category === name)));
};
const pauseButton = document.querySelector('#toggle-animation');
const speedControl = document.querySelector('#animation-speed');
const walkControl = document.querySelector('#idle-walk');
const styleButton = document.querySelector('#office-style');
const styleKey = 'hackson.office.illustrated';
let illustrated = false;
try { illustrated = localStorage.getItem(styleKey) === 'true'; } catch { /* Optional preference. */ }

function applyOfficeStyle() {
  manager.setIllustratedOffice(office, illustrated);
  container.closest('.office-stage').classList.toggle('is-illustrated', illustrated);
  styleButton.setAttribute('aria-pressed', String(illustrated));
}
labels.hidden = true;
for (const control of [pauseButton, speedControl, walkControl, document.querySelector('#reset-camera')]) control.disabled = true;
const updatePauseButton = () => {
  if (!loop) return;
  pauseButton.innerHTML = loop.paused ? '▶ <span>播放动画</span>' : 'Ⅱ <span>暂停动画</span>';
  pauseButton.setAttribute('aria-pressed', String(loop.paused));
};
function playAgentGesture(id, name) {
  const actor = office?.agents.get(id);
  if (!actor) { notify('办公室还在加载，请稍后再试'); return; }
  if (!actor.playGesture(name)) { notify('伙伴正在取书，请等它回到工位后再播放动作'); return; }
  if (loop) { loop.paused = false; updatePauseButton(); }
}
function showRenderError(message) {
  const loading = document.querySelector('#scene-loading');
  loading.classList.add('is-error'); loading.hidden = false; loading.textContent = message;
  labels.hidden = true; pauseButton.disabled = true; speedControl.disabled = true; walkControl.disabled = true; styleButton.disabled = true;
  document.querySelector('#reset-camera').disabled = true;
  loop?.dispose();
}
async function initializeOffice() {
try {
  manager = new SceneManager(container, { cameraMode: 'perspective', environment: 'island', curvedHorizon: true });
  const gltf = await loadRiggedModel(progress => {
    if (initializationDisposed) return;
    document.querySelector('#scene-loading').textContent = progress.total
      ? `正在载入刘看山办公室… ${Math.round(progress.loaded / progress.total * 100)}%` : '正在载入刘看山办公室…';
  });
  if (initializationDisposed) return;
  office = new IslandOfficeScene(manager.scene, definitions, id => store.finishCelebration(id), {
    terrain: 'island',
    createAgent: (definition, onDone) => new RiggedAgent(definition, onDone, gltf),
  });
  syncWallData(knowledge.getCategoryStats());
  office.walkController.enabled = walkControl.checked;
  raycast = new RaycastManager(manager.renderer.domElement, manager.camera, office.agents, id => { store.select(id); if (id) office.agents.get(id)?.playGesture('Nod'); }, {
    interactionRoots: office.library.interactionRoots,
    onInteract: target => { if (target.kind === 'knowledge') openWallCategory(target.categoryId); },
    onHover: target => office.library.setHoveredCategory(target?.kind === 'knowledge' ? target.categoryId : null),
  });
  unsubscribe = store.subscribe(snapshot => {
    office.sync(snapshot);
    snapshot.agents.forEach(agent => {
      const label = labelElements.get(agent.id);
      label.querySelector('.label-state').textContent = STATE_LABELS[agent.state];
      label.classList.toggle('selected', snapshot.selectedId === agent.id);
      label.dataset.state = agent.state;
      label.setAttribute('aria-pressed', String(snapshot.selectedId === agent.id));
    });
  });
  loop = new AnimationLoop(delta => {
    office.update(delta);
    if (chatDrawer.root.open || knowledgePanel.root.open) return;
    manager.controls.update();
    raycast.update();
    const width = container.clientWidth, height = container.clientHeight;
    const projectedLabels = [];
    office.agents.forEach(agent => {
      projected.set(agent.group.position.x, agent.group.position.y + (agent.labelAnchor?.y ?? 2.7), agent.group.position.z).project(manager.camera);
      const label = labelElements.get(agent.id);
      label.querySelector('.label-state').textContent = agent.trip ? (agent.trip.kind === 'wander' ? (agent.trip.phase === 'return' ? '返回工位' : '离座走动') : agent.trip.phase === 'outbound' ? '前往图书墙' : agent.trip.phase === 'pickup' ? '正在取书' : '携书返回') : agent.gesture ? (agent.gesture.name === 'Retrieve' ? '前往图书墙' : agent.gesture.name === 'Nod' ? '点头' : '挥手') : STATE_LABELS[agent.state];
      projectedLabels.push({ element: label, x: (projected.x * .5 + .5) * width, y: (-projected.y * .5 + .5) * height, width: label.offsetWidth || 105, height: label.offsetHeight || 30 });
    });
    projected.copy(office.library.labelAnchor).project(manager.camera);
    projectedLabels.push({ element: libraryLabel, x: (projected.x * .5 + .5) * width, y: (-projected.y * .5 + .5) * height - 18, width: libraryLabel.offsetWidth || 150, height: libraryLabel.offsetHeight || 45 });
    for (const label of layoutWorldLabels(projectedLabels, width, height)) {
      label.element.style.transform = `translate(-50%, -100%) translate(${label.x}px, ${label.y}px)`;
    }
  }, () => { if (!chatDrawer.root.open && !knowledgePanel.root.open) manager.render(); });
  if (illustrated && office.layout.type === 'planet-office') applyOfficeStyle();
  manager.render(); document.querySelector('#scene-loading').hidden = true; labels.hidden = false;
  for (const control of [pauseButton, speedControl, walkControl, document.querySelector('#reset-camera')]) control.disabled = false;
  styleButton.disabled = office.layout.type !== 'planet-office';
  styleButton.onclick = () => {
    illustrated = !illustrated;
    applyOfficeStyle();
    try { localStorage.setItem(styleKey, String(illustrated)); } catch { /* Optional preference. */ }
  };
  updatePauseButton(); loop.start();
  pauseButton.onclick = () => { loop.paused = !loop.paused; updatePauseButton(); };
  speedControl.onchange = event => { loop.speed = Number(event.target.value); };
  walkControl.onchange = () => { office.walkController.enabled = walkControl.checked; };
  document.querySelector('#reset-camera').onclick = () => {
    manager.controls.reset();
    loop.paused = false; loop.speed = 1; speedControl.value = '1'; updatePauseButton();
    notify('已重置视角及动画设置');
  };
  container.addEventListener('render-unavailable', event => showRenderError(event.detail));
} catch (error) {
  loop?.dispose(); raycast?.dispose(); manager?.illustration?.dispose(); office?.dispose(); manager?.dispose(); unsubscribe?.();
  showRenderError('无法载入 3D 办公室。请检查模型资源连接及浏览器 WebGL 2 支持后刷新。');
  console.warn('知乎办公室初始化失败:', error.message);
}
}
initializeOffice();
const keyboard = event => {
  if (readingRecovery.dialog.open) return;
  if (event.key === 'Escape') { knowledgePanel.root.close(); chatDrawer.close(); store.select(null); }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); sidebar.focusSearch(); }
};
document.addEventListener('keydown', keyboard);
const openReuseRoute = () => {
  if (location.hash !== knowledgeReuseRoute) return;
  navigate('reuse');
};
window.addEventListener('hashchange', openReuseRoute);
if (location.hash === knowledgeReuseRoute) openReuseRoute();
else readingRecovery.remind(readingMemory.latestUnfinished(knowledge.documents));
if (import.meta.hot) import.meta.hot.dispose(() => {
  initializationDisposed = true;
  clearTimeout(notify.timeout); document.removeEventListener('keydown', keyboard);
  window.removeEventListener('hashchange', openReuseRoute);
  unsubscribe?.(); loop?.dispose(); raycast?.dispose(); manager?.illustration?.dispose(); office?.dispose(); manager?.dispose();
  stopKnowledgeWall(); wallDock.remove(); readingRecovery.dispose(); knowledgePanel.dispose();
  stopHistory(); workspacePanel.dispose(); chatDrawer.dispose();
  sidebar.dispose(); statusPanel.dispose(); agentPanel.dispose();
});
