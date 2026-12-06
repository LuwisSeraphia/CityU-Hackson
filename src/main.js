import { ReadingExtensionClient } from './knowledge/ReadingExtensionClient.js';
import { WRITING_IMPORT_PARAM } from '../packages/reading-extension/src/bridge-config.js';
import { focusFromEntry } from './knowledge/ReadingFocus.js';
import { bindReadingShelf } from './knowledge/ReadingShelf.js';
import './style.css';
import './theme.css';
import './responsive.css';
import './knowledge/miniMeWorkflow.css';
import './knowledge/knowledgeGraph.css';
import './starfield.css';
import './knowledge/writingDeskSurface.css';
import * as THREE from 'three';
import { SceneManager, AnimationLoop, IslandOfficeScene, RaycastManager, RiggedAgent, loadRiggedModel, layoutWorldLabels, KNOWLEDGE_ZONES } from '@cityu/tree-js';
import { AgentStore, STATE_LABELS } from './state/AgentStore.js';
import { Sidebar } from './ui/Sidebar.js';
import { StatusPanel } from './ui/StatusPanel.js';
import { AgentPanel } from './ui/AgentPanel.js';
import { ChatDrawer } from './ui/ChatDrawer.js';
import { KnowledgeStore } from './knowledge/KnowledgeStore.js';
import { ReadingMemoryStore } from './knowledge/ReadingMemoryStore.js';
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
  if (loop) loop.paused = false;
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
const workspacePanel = new WorkspacePanel(store, () => loop);
function openImportedDraft(id) {
  navigate('desk', id);
  sidebar.setActive('desk');
  knowledgePanel.focusReaderTab();
}

const chatDrawer = new ChatDrawer(store, notify, {
  readingMatch: query => knowledge.readingMatch(query),
  graphRecall: (text, focus, agentId) => {
    const context = knowledge.graphContext(text, focus?.document_id);
    if (focus?.intent !== 'memory') return context;
    const source = knowledgePanel.readerDocument(focus.document_id);
    const doc = source && knowledgePanel.blockDocuments.project(source);
    const board = doc && knowledgePanel.miniMe.readingRelations(agentId, doc, focus.blockId);
    return [context, board].filter(Boolean).join('\n').slice(0, 3900);
  },
  saveBrowserDraft: article => knowledgePanel.importWebClip(article, crypto.randomUUID()),
  openImportedDraft,
  memoryFocusFor: documentId => {
    const source = knowledgePanel.readerDocument(documentId);
    if (!source) return null;
    const doc = knowledgePanel.blockDocuments.project(source);
    const map = readingMemory.getMap(doc.id);
    const checkpoint = readingMemory.get(doc.id);
    const blockId = map?.lastSeen || checkpoint?.blockId || doc.structuredBlocks?.[0]?.id;
    const block = doc.structuredBlocks?.find(item => item.id === blockId);
    return {
      origin: 'browser',
      document_id: doc.id,
      title: doc.title,
      intent: 'memory',
      ...(blockId && { blockId }),
      ...(block?.text && { quote: block.text.slice(0, 120) }),
    };
  },
});
let chatReturn = null;
function openSharedChat(agentId, article, selection) {
  if (!chatDrawer.root.open && knowledgePanel.root.open && knowledgePanel.mode === 'zhihu') {
    chatReturn = {
      page: knowledgePanel.libraryTab === 'library' ? 'desk' : 'mini-me',
      readingId: knowledgePanel.readingId,
      scroll: window.scrollY,
    };
  }
  const focus = article && selection?.quote ? focusFromEntry({
    doc: article, marked: true, selection: { ...selection, blockId: selection.block?.id, offset: selection.block?.offset },
  }) : undefined;
  knowledgePanel.root.close();
  workspacePanel.dialog.close();
  const returnLabel = chatReturn?.page === 'desk' ? '写作台' : chatReturn?.page === 'mini-me' ? '看山分身' : '办公室';
  sidebar.setActive('chat');
  return chatDrawer.openConsole({ agentId, focus, returnLabel });
}
function navigate(page, readingId) {
  if (page !== 'chat') chatReturn = null;
  const graph = page === 'planet';
  if (graph || page === 'knowledge' || page === 'desk' || page === 'mini-me' || page === 'reuse') {
    chatDrawer.close();
    workspacePanel.dialog.close();
    store.select(null);
    if (graph || page === 'knowledge') {
      knowledgePanel.open('all', undefined, graph ? 'graph' : 'library');
    } else {
      if (readingId || !knowledgePanel.root.open || knowledgePanel.mode !== 'zhihu') {
        knowledgePanel.open('zhihu', readingId);
      }
      knowledgePanel.showLibraryTab(page === 'desk' ? 'library' : page === 'mini-me' ? knowledgePanel.miniMe.task : page);
    }
    return;
  }
  knowledgePanel.root.close();
  if (page === 'chat') openSharedChat();
  else { chatDrawer.close(); if (page === 'office') workspacePanel.dialog.close(); else workspacePanel.open(page); }
}
const sidebar = Sidebar(document.querySelector('#sidebar'), navigate);
const stopReadingShelf = bindReadingShelf({
  chat: chatDrawer, knowledge, memory: readingMemory, panel: knowledgePanel, notify,
  openLibrary: () => { navigate('desk'); sidebar.setActive('desk'); },
  openArticle: (doc, anchor) => {
    navigate('desk', doc.id);
    sidebar.setActive('desk');
    if (anchor) knowledgePanel.scrollToReadingAnchor(doc, anchor);
  },
});
knowledgePanel.onLibraryTabChange = tab => sidebar.setActive(tab === 'library' ? 'desk' : 'mini-me');
knowledgePanel.onImportToChat = () => {
  const session = openSharedChat();
  chatDrawer.openChromeImportGuide(session);
};
knowledgePanel.onImportPlanet = () => {
  navigate('planet');
  sidebar.setActive('planet');
};
knowledgePanel.onWallOpen = () => sidebar.setActive('knowledge');
knowledgePanel.onOpenWritingBook = openImportedDraft;
knowledgePanel.onClose = () => { if (!chatDrawer.root.open) sidebar.setActive('office'); };
workspacePanel.onClose = () => { if (!chatDrawer.root.open && !knowledgePanel.root.open) sidebar.setActive('office'); };
chatDrawer.onClose = () => {
  if (chatDrawer.root.open) return;
  const previous = chatReturn;
  chatReturn = null;
  if (previous) {
    navigate(previous.page, previous.readingId);
    sidebar.setActive(previous.page);
    requestAnimationFrame(() => window.scrollTo({ top: previous.scroll, behavior: 'instant' }));
  } else if (!workspacePanel.dialog.open && !knowledgePanel.root.open) sidebar.setActive('office');
};
knowledgePanel.onAgentConversation = openSharedChat;
knowledgePanel.onWorkflowChat = (agentId, message) => {
  openSharedChat(agentId);
  const sent = chatDrawer.sendOfficeMessage(message);
  if (!sent) notify('共享对话正在处理上一条消息，请稍后发送。');
};
knowledgePanel.onDeskChat = (article, selection, memoryFocus) => {
  const focus = memoryFocus ?? (article && selection?.quote ? focusFromEntry({
    doc: article, marked: true, selection: { ...selection, blockId: selection.block?.id, offset: selection.block?.offset },
  }) : undefined);
  chatDrawer.openInline(knowledgePanel.root.querySelector('[data-desk-chat-host]'), { focus });
};
knowledgePanel.onCloseDeskChat = () => { if (chatDrawer.inlineHost) chatDrawer.close(); };
const statusPanel = new StatusPanel(document.querySelector('#status-panel'), store);
const agentPanel = new AgentPanel(document.querySelector('#agent-panel'), store, () => {}, (id, message) => {
  openSharedChat(id);
  const sent = chatDrawer.sendOfficeMessage(message);
  if (!sent) notify('共享对话正在处理上一条消息，请稍后发送。');
  return sent;
}, (id, name) => playAgentGesture(id, name), openSharedChat);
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
  knowledgePanel.openCategory(category);
}
libraryLabel.onclick = () => openWallCategory();
labels.addEventListener('click', event => {
  const label = event.target.closest('[data-agent]');
  if (label) openSharedChat(label.dataset.agent);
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
const styleKey = 'hackson.office.illustrated';
let illustrated = false;
try { illustrated = localStorage.getItem(styleKey) === 'true'; } catch { /* Optional preference. */ }

function applyOfficeStyle() {
  manager.setIllustratedOffice(office, illustrated);
  container.closest('.office-stage').classList.toggle('is-illustrated', illustrated);
}
labels.hidden = true;
function playAgentGesture(id, name) {
  const actor = office?.agents.get(id);
  if (!actor) { notify('办公室还在加载，请稍后再试'); return; }
  if (!actor.playGesture(name)) { notify('伙伴正在取书，请等它回到工位后再播放动作'); return; }
  if (loop) loop.paused = false;
}
function showRenderError(message) {
  const loading = document.querySelector('#scene-loading');
  loading.classList.add('is-error'); loading.hidden = false; loading.textContent = message;
  labels.hidden = true;
  loop?.dispose();
}
async function initializeOffice() {
try {
  manager = new SceneManager(container, { cameraMode: 'perspective', environment: 'island', curvedHorizon: true, transparentSky: true, fogColor: '#193545' });
  const gltf = await loadRiggedModel(progress => {
    if (initializationDisposed) return;
    document.querySelector('#scene-loading').textContent = progress.total
      ? `正在载入刘看山办公室… ${Math.round(progress.loaded / progress.total * 100)}%` : '正在载入刘看山办公室…';
  });
  if (initializationDisposed) return;
  office = new IslandOfficeScene(manager.scene, definitions, id => store.finishCelebration(id), {
    terrain: 'island',
    nightWater: true,
    createAgent: (definition, onDone) => new RiggedAgent(definition, onDone, gltf),
  });
  syncWallData(knowledge.getCategoryStats());
  raycast = new RaycastManager(manager.renderer.domElement, manager.camera, office.agents, id => { if (id) openSharedChat(id); else store.select(null); }, {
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
  loop.start();
  container.addEventListener('render-unavailable', event => showRenderError(event.detail));
} catch (error) {
  loop?.dispose(); raycast?.dispose(); manager?.illustration?.dispose(); office?.dispose(); manager?.dispose(); unsubscribe?.();
  showRenderError('无法载入 3D 办公室。请检查模型资源连接及浏览器 WebGL 2 支持后刷新。');
  console.warn('知乎办公室初始化失败:', error.message);
}
}
initializeOffice();
async function importExtensionClip() {
  const token = new URLSearchParams(location.hash.slice(1)).get(WRITING_IMPORT_PARAM);
  const client = new ReadingExtensionClient();
  if (!token) {
    await client.request({ type: 'HACKSON_WRITING_APP_READY' }).catch(() => {});
    return;
  }
  try {
    const { clip } = await client.request({ type: 'HACKSON_WRITING_IMPORT_GET', token });
    const openDraft = knowledgePanel.importWebClip(clip, token);
    navigate('desk', openDraft.id);
    sidebar.setActive('desk');
    knowledgePanel.focusReaderTab();
    history.replaceState(history.state, '', location.pathname + location.search);
    notify('已导入写作台。点击“存入知识库”可发布草稿。');
    await client.request({ type: 'HACKSON_WRITING_IMPORT_DONE', token }).catch(() => {});
  } catch (error) {
    notify(error.message);
  }
}
importExtensionClip();
const syncExtensionImport = event => {
  const draft = knowledgePanel.writingDrafts.receiveImport(event);
  if (!draft || !knowledgePanel.root.open || knowledgePanel.mode !== 'zhihu') return;
  navigate('desk', draft.id);
  knowledgePanel.focusReaderTab();
  notify('已导入写作台。');
};
window.addEventListener('storage', syncExtensionImport);
const protectUnsavedBlocks = event => {
  knowledgePanel.blockDesk?.flush();
  if (!knowledgePanel.blockDocuments.pending.size) return;
  event.preventDefault();
  event.returnValue = '';
};
window.addEventListener('beforeunload', protectUnsavedBlocks);
const keyboard = event => {
  if (event.key === 'Escape') { knowledgePanel.root.close(); chatDrawer.close(); store.select(null); }
};
document.addEventListener('keydown', keyboard);
const openReuseRoute = () => {
  if (location.hash !== knowledgeReuseRoute) return;
  navigate('reuse');
};
window.addEventListener('hashchange', openReuseRoute);
if (location.hash === knowledgeReuseRoute) {
  openReuseRoute();
} else if (!new URLSearchParams(location.hash.slice(1)).has(WRITING_IMPORT_PARAM)) {
  navigate('chat');
  sidebar.setActive('chat');
}
if (import.meta.hot) import.meta.hot.dispose(() => {
  initializationDisposed = true;
  clearTimeout(notify.timeout); document.removeEventListener('keydown', keyboard);
  window.removeEventListener('hashchange', openReuseRoute);
  window.removeEventListener('storage', syncExtensionImport);
  window.removeEventListener('beforeunload', protectUnsavedBlocks);
  unsubscribe?.(); loop?.dispose(); raycast?.dispose(); manager?.illustration?.dispose(); office?.dispose(); manager?.dispose();
  stopKnowledgeWall(); wallDock.remove(); knowledgePanel.dispose();
  stopReadingShelf(); workspacePanel.dispose(); chatDrawer.dispose();
  sidebar.dispose(); statusPanel.dispose(); agentPanel.dispose();
});
