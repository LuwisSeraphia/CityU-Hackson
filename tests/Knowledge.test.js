import test from 'node:test';
import assert from 'node:assert/strict';
import { KnowledgeStore } from '../src/knowledge/KnowledgeStore.js';
import { libraryEntries, selectLibraryFile } from '../src/knowledge/KnowledgeLibraryView.js';
import { AgentStore } from '../src/state/AgentStore.js';
import { Agent } from '@cityu/tree-js';
import { BookTrip } from '@cityu/tree-js';
import * as THREE from 'three';

const memory = () => { const data = new Map(); return { getItem: k => data.get(k), setItem: (k,v) => data.set(k,v) }; };

test('library searches saved web references by author, body and type', () => {
  const local = memory();
  const store = new KnowledgeStore(local);
  const article = store.addWebLink('Community garden', 'https://example.org/garden', 'Stormwater capture', 'Lin');
  store.touch(article.id);
  const reloaded = new KnowledgeStore(local);
  assert.equal(reloaded.documents[0].sourceUrl, 'https://example.org/garden');
  for (const query of ['lin', 'stormwater', 'web']) {
    assert.equal(libraryEntries(reloaded.documents, null, query)[0].doc.id, article.id);
  }
  assert.throws(() => store.addWebLink('Unsafe', 'https://user:pass@example.org'));
});

test('file selection rejects mismatched types, invalid sizes and names without extensions', () => {
  assert.equal(selectLibraryFile({ name: 'Report.PDF', type: 'application/pdf', size: 1200 }).extension, 'pdf');
  assert.equal(selectLibraryFile({ name: 'Outline.docx', type: '', size: 1200 }).label, 'Word');
  for (const file of [
    { name: 'Report.pdf', type: 'text/plain', size: 100 },
    { name: 'pdf', type: 'application/pdf', size: 100 },
    { name: 'Report.pdf', type: 'application/pdf', size: 0 },
    { name: 'Report.pdf', type: 'application/pdf', size: 21 * 1024 * 1024 },
  ]) assert.ok(selectLibraryFile(file).error);
});

test('library imports retain structure, deduplicate by file hash, and leave a failed save untouched', () => {
  const local = memory();
  const store = new KnowledgeStore(local);
  const preview = {
    documentType: 'pdf', title: 'Report', fileHash: 'a'.repeat(64), contentHash: 'b'.repeat(64),
    structuredBlocks: [{ id: 'page-1', type: 'page', text: '', page: 1 },
      { id: 'page-1-1', type: 'paragraph', text: 'First page text', page: 1 }],
  };
  const { doc } = store.addImportedDocument(preview);
  assert.equal(doc.text, 'First page text');
  const reopened = new KnowledgeStore(local);
  assert.deepEqual(reopened.documents[0].structuredBlocks, preview.structuredBlocks);
  assert.deepEqual(reopened.addImportedDocument({ ...preview, originalFilename: 'another.pdf' }), {
    doc: reopened.documents[0], duplicate: true,
  });
  assert.throws(() => reopened.update(doc.id, { text: 'different' }));
  const full = new KnowledgeStore({ getItem: () => null, setItem: () => { throw new Error('full'); } });
  assert.throws(() => full.addImportedDocument(preview));
  assert.equal(full.documents.length, 0);
});

test('knowledge retrieval preserves source offsets, supports Chinese and does not invent matches', () => {
  const store = new KnowledgeStore(memory());
  store.add('团队文档', '知识库支持检索团队文档。资料整理时需要记录来源。');
  store.add('花园', '花园种植向日葵。');
  const hits = store.search('资料来源');
  assert.ok(hits.length);
  assert.equal(hits[0].title, '团队文档');
  const source = store.documents.find(d => d.id === hits[0].documentId);
  assert.equal(source.text.slice(hits[0].offset, hits[0].offset + 480), hits[0].excerpt);
  assert.deepEqual(store.search('zzzzzzzz'), []);
  assert.deepEqual(store.search(''), []);
});

test('documents restore and removal updates subsequent retrieval', () => {
  const storage = memory();
  const store = new KnowledgeStore(storage);
  const doc = store.add('Planning', 'The roadmap includes quarterly planning milestones.');
  const restored = new KnowledgeStore(storage);
  assert.equal(restored.search('quarterly')[0].documentId, doc.id);
  restored.remove(doc.id);
  assert.deepEqual(restored.search('quarterly'), []);
  assert.throws(() => restored.add('', 'test'));
});

test('Agent walks, picks up a book, carries it home and finishes once', () => {
  const agent = new Agent(new AgentStore().getSnapshot().agents[0]);
  agent.setState('working');
  const home = agent.group.position.clone(); let completed = 0, sawBook = false, sawShelf = false;
  agent.trip = new BookTrip(agent, new THREE.Vector3(4, 0, -2.7), () => completed++);
  agent.update(0); assert.ok(agent.group.position.distanceTo(home) < 1e-8);
  for (let i = 0; i < 1500; i++) {
    agent.update(1 / 60);
    if (agent.trip?.phase === 'pickup') sawShelf = true;
    if (agent.book.visible) sawBook = true;
  }
  assert.ok(sawShelf && sawBook);
  assert.equal(completed, 1);
  assert.equal(agent.trip, null);
  assert.ok(agent.group.position.distanceTo(home) < 1e-8);
  assert.equal(agent.book.visible, false);
  assert.equal(agent.state, 'working');
});

test('reset cancels an ongoing trip and restores the work station', () => {
  const agent = new Agent(new AgentStore().getSnapshot().agents[1]);
  agent.setState('working'); const home = agent.group.position.clone(); let finished = false;
  agent.trip = new BookTrip(agent, new THREE.Vector3(4,0,-2.7), () => { finished = true; });
  agent.update(1); assert.ok(agent.group.position.distanceTo(home) > 0);
  agent.setState('idle');
  assert.equal(agent.trip, null); assert.equal(finished, false);
  assert.ok(agent.group.position.distanceTo(home) < 1e-8);
});

test('idle wandering excludes working or selected agents and yields to new tasks', async () => {
  const { IdleWalkController } = await import('@cityu/tree-js');
  const definitions = new AgentStore().getSnapshot().agents;
  const agents = new Map(definitions.map(d => [d.id, new Agent(d)]));
  agents.get('browser').setState('working');
  agents.get('computer').selected = true;
  const controller = new IdleWalkController(agents, () => 0);
  controller.update(7);
  const walker = agents.get('file');
  assert.equal(walker.trip?.kind, 'wander');
  assert.equal(agents.get('browser').trip, null);
  assert.equal(agents.get('computer').trip, null);
  walker.update(1);
  walker.setState('working');
  assert.equal(walker.trip, null);
  assert.ok(walker.group.position.distanceTo(walker.homePosition) < 1e-8);
});

test('wandering returns with the whole body facing the desk and no book', async () => {
  const { IdleWalkController } = await import('@cityu/tree-js');
  const agent = new Agent(new AgentStore().getSnapshot().agents[0]);
  const controller = new IdleWalkController(new Map([[agent.id, agent]]), () => 0);
  controller.update(7);
  for (let i = 0; i < 3500; i++) {
    agent.update(1 / 60);
    assert.equal(agent.book.visible, false);
  }
  assert.equal(agent.trip, null);
  assert.ok(agent.group.position.distanceTo(agent.homePosition) < 1e-8);
  assert.equal(agent.group.rotation.y, Math.PI);
  agent.update(1 / 60);
  assert.ok(Math.abs(agent.head.rotation.y) < 0.1);
});

test('bookshelf is parallel to the right edge with its book face pointing inward', async () => {
  const { LibraryWall } = await import('@cityu/tree-js');
  const library = new LibraryWall();
  assert.equal(library.position.x, 5);
  assert.equal(library.position.z, -2.4);
  assert.ok(library.destination.x < library.position.x);
  assert.equal(library.rotation.y, -Math.PI / 2);
  const front = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), library.rotation.y);
  assert.ok(front.dot(new THREE.Vector3(-1, 0, 0)) > 0.99999);
  const pickupForward = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), library.pickupYaw);
  const towardBooks = library.position.clone().sub(library.destination).normalize();
  assert.ok(pickupForward.dot(towardBooks) > 0.99999);
  const bounds = new THREE.Box3().setFromObject(library);
  assert.ok(bounds.max.z - bounds.min.z > 4.8);
});

test('Zhihu pages retain source URLs in retrieval and survive storage reloads', () => {
  const storage = memory();
  const knowledge = new KnowledgeStore(storage);
  const link = knowledge.addZhihuLink('知识整理', 'https://zhuanlan.zhihu.com/p/123456', '知识整理需要记录原始资料来源和证据。');
  const restored = new KnowledgeStore(storage);
  const hit = restored.search('证据')[0];
  assert.equal(hit.documentId, link.id);
  assert.equal(hit.sourceUrl, 'https://zhuanlan.zhihu.com/p/123456');
  assert.equal(restored.documents[0].kind, 'zhihu');
});

test('link-only bookmarks are not indexed and non-Zhihu URLs are rejected', () => {
  const knowledge = new KnowledgeStore(memory());
  knowledge.addZhihuLink('uniqueBookmarkTitle', 'https://www.zhihu.com/question/123');
  assert.deepEqual(knowledge.search('uniqueBookmarkTitle'), []);
  for (const url of ['javascript:alert(1)', 'http://www.zhihu.com/question/1', 'https://zhihu.com.evil.example/p/1', 'https://example.com/']) {
    assert.throws(() => knowledge.addZhihuLink('invalid', url, 'text'));
  }
});

test('legacy notes gain metadata without losing text and categories survive reload', () => {
  const storage = memory();
  storage.setItem('office-knowledge-v1', JSON.stringify([{ id: 'old', title: '旧资料', text: '不能丢失的正文' }]));
  const store = new KnowledgeStore(storage);
  assert.equal(store.documents[0].category, '待整理');
  assert.deepEqual(store.documents[0].tags, []);
  store.addCategory('旅行见闻');
  store.update('old', { category: '旅行见闻', tags: '香港，阅读' });
  const restored = new KnowledgeStore(storage);
  assert.equal(restored.documents[0].text, '不能丢失的正文');
  assert.equal(restored.documents[0].category, '旅行见闻');
  assert.deepEqual(restored.documents[0].tags, ['香港', '阅读']);
  restored.renameCategory('旅行见闻', '城市观察');
  assert.equal(restored.documents[0].category, '城市观察');
  assert.throws(() => restored.renameCategory('城市观察', '自然知识'));
  restored.removeCategory('城市观察');
  assert.equal(restored.documents[0].category, '待整理');
  assert.equal(restored.documents[0].text, '不能丢失的正文');
  assert.throws(() => restored.removeCategory('待整理'));
});

test('recently read notes rise in recency order without changing creation dates', () => {
  const store = new KnowledgeStore(memory());
  const first = store.add('第一本', '资料一');
  const second = store.add('第二本', '资料二');
  first.createdAt = first.updatedAt = 1;
  second.createdAt = second.updatedAt = 2;
  assert.equal(store.recent(1)[0].id, second.id);
  store.touch(first.id);
  assert.equal(store.recent(1)[0].id, first.id);
  assert.equal(first.createdAt, 1);
  store.update(first.id, { title: '修订版', text: '可检索的光合作用知识' });
  assert.equal(store.search('光合作用')[0].title, '修订版');
});

test('classification suggestions and edits validate content and keep failures atomic', async () => {
  const { suggestCategory } = await import('../src/knowledge/KnowledgeStore.js');
  assert.equal(suggestCategory('植物的光合作用', '生物与自然科学'), '自然知识');
  assert.equal(suggestCategory('每日食谱', '饮食健康'), '生活常识');
  assert.equal(suggestCategory('随手记', 'xyz'), '待整理');
  const store = new KnowledgeStore(memory());
  const note = store.add('原始资料', '保留正文');
  assert.throws(() => store.update(note.id, { title: '', category: '不应新增' }));
  assert.equal(note.title, '原始资料');
  assert.ok(!store.categories.includes('不应新增'));
  const bookmark = store.addZhihuLink('书签', 'https://www.zhihu.com/question/1');
  store.update(bookmark.id, { category: '人文知识', tags: '待读' });
  assert.equal(bookmark.text, '');
  assert.equal(bookmark.sourceUrl, 'https://www.zhihu.com/question/1');
});

test('graph projects category memberships and normalized shared tags across pages', async () => {
  const { graphRequest, localKnowledgeGraph } = await import('../src/knowledge/knowledgeGraphData.js');
  const documents = [
    { id: 'one', title: '植物观察', category: '自然知识', tags: ['ＡI', '示例', 'ai'], text: '私有正文' },
    { id: 'two', title: '技术观察', category: '技术与创造', tags: ['ai', '示例'] },
  ];
  const visible = graphRequest(documents.slice(0, 1), documents);
  assert.deepEqual(visible.shared_tags, ['ai']);
  assert.ok(!Object.hasOwn(visible.documents[0], 'text'));
  const partial = localKnowledgeGraph(visible);
  assert.deepEqual(partial.edges.map(edge => edge.to), ['document:one', 'document:one']);
  const graph = localKnowledgeGraph(graphRequest(documents, documents));
  assert.deepEqual(graph.nodes.filter(node => node.type === 'tag').map(node => node.id), ['tag:ai']);
  assert.equal(graph.edges.filter(edge => edge.type === 'tag').length, 2);
});

test('graph camera keeps zoom, rotation and translation within the atlas bounds', async () => {
  const { KnowledgeGraphView } = await import('../src/knowledge/KnowledgeGraphView.js');
  const graph = Object.assign(Object.create(KnowledgeGraphView.prototype), {
    viewport: { clientWidth: 720, clientHeight: 640 },
    overviewWidth: 650,
    overviewHeight: 410,
    points: new Map([['west', { x: -190, y: 12, z: 0 }], ['east', { x: 180, y: -12, z: 0 }]]),
  });
  const camera = { x: 100000, y: -100000, scale: 100, yaw: 6, pitch: -5, depth: 1 };
  const clamped = graph.limitCamera(camera);
  assert.equal(clamped.scale, graph.zoomRange().max);
  assert.equal(clamped.yaw, 1);
  assert.equal(clamped.pitch, -0.72);
  assert.ok(clamped.x >= 0 && clamped.x < 648);
  assert.ok(clamped.y <= 0 && clamped.y > -531);
  assert.equal(graph.limitCamera({ ...camera, scale: 0 }).scale, graph.zoomRange().min);
});

test('starter notes seed an empty library once, preserve real notes and stay removed after deletion', () => {
  const storage = memory();
  const store = new KnowledgeStore(storage);
  assert.equal(store.addExamples({ automatic: true }), 21);
  assert.equal(new Set(store.documents.map(d => d.category)).size, 5);
  assert.ok(store.documents.every(d => d.isExample && d.text && d.tags.includes('示例')));
  const first = store.documents[0];
  store.update(first.id, { title: '我修改过的示例' });
  const restored = new KnowledgeStore(storage);
  assert.equal(restored.addExamples({ automatic: true }), 0);
  assert.equal(restored.documents[0].title, '我修改过的示例');
  for (const d of [...restored.documents]) restored.remove(d.id);
  assert.equal(new KnowledgeStore(storage).addExamples({ automatic: true }), 0);
  assert.equal(restored.addExamples(), 21);
  assert.equal(restored.addExamples(), 0);
  const userStore = new KnowledgeStore(memory());
  userStore.add('自己的资料', '自己的正文');
  assert.equal(userStore.addExamples({ automatic: true }), 0);
  assert.equal(userStore.documents.length, 1);
});


test('expanded examples supplement an intact starter library once and respect removals', async () => {
  const { STARTER_KNOWLEDGE } = await import('../src/knowledge/exampleKnowledge.js');
  const storage = memory();
  storage.setItem('office-knowledge-examples-v1', 'loaded');
  const saved = STARTER_KNOWLEDGE.map(doc => ({ ...doc, isExample: true }));
  saved[0].title = '我编辑过的标题';
  storage.setItem('office-knowledge-v1', JSON.stringify(saved));
  const store = new KnowledgeStore(storage);
  assert.equal(store.addExamples({ automatic: true }), 13);
  assert.equal(store.documents[0].title, '我编辑过的标题');
  store.remove(store.documents.at(-1).id);
  assert.equal(new KnowledgeStore(storage).addExamples({ automatic: true }), 0);

  const curated = memory();
  curated.setItem('office-knowledge-examples-v1', 'loaded');
  curated.setItem('office-knowledge-v1', JSON.stringify(saved.slice(1)));
  assert.equal(new KnowledgeStore(curated).addExamples({ automatic: true }), 0);
});

test('spatial category subscriptions track adds, edits, imports, renames and removals without inventing records', () => {
  const storage = memory(), store = new KnowledgeStore(storage); let latest, events = 0;
  const stop = store.subscribe(stats => { latest = stats; events++; });
  const count = name => latest.find(category => category.name === name)?.count;
  assert.deepEqual(latest.map(c => c.count), [0, 0, 0, 0, 0]);
  const doc = store.add('植物观察', '叶片的光合作用', '自然知识');
  assert.equal(count('自然知识'), 1);
  store.update(doc.id, { category: '人文知识' });
  assert.equal(count('自然知识'), 0); assert.equal(count('人文知识'), 1);
  store.addZhihuLink('阅读书签', 'https://www.zhihu.com/question/1'); assert.equal(count('待整理'), 1);
  store.renameCategory('人文知识', '阅读笔记'); assert.equal(count('阅读笔记'), 1); assert.equal(count('人文知识'), undefined);
  store.removeCategory('阅读笔记'); assert.equal(count('待整理'), 2);
  store.remove(doc.id); assert.equal(count('待整理'), 1);
  assert.equal(latest.reduce((sum, c) => sum + c.count, 0), store.documents.length);
  assert.deepEqual(new KnowledgeStore(storage).getCategoryStats(), latest);
  const previous = events; stop(); store.add('更多资料', '正文'); assert.equal(events, previous);
});

test('wall subscriptions stay current when persistence fails, and both page modes respect the selected category', async () => {
  const store = new KnowledgeStore({ getItem() { return null; }, setItem() { throw new Error('full'); } });
  let latest; store.subscribe(stats => { latest = stats; });
  store.add('叶片观察', '植物知识', '自然知识');
  store.add('桌面整理', '生活知识', '生活常识');
  assert.equal(store.persisted, false); assert.equal(latest.find(c => c.name === '自然知识').count, 1);
  const { KnowledgePanel } = await import('../src/knowledge/KnowledgePanel.js');
  for (const view of ['graph', 'library']) {
    const context = { knowledge: store, category: '自然知识', query: '', view };
    assert.deepEqual(KnowledgePanel.prototype.filtered.call(context).map(d => d.title), ['叶片观察']);
    context.query = '桌面'; assert.deepEqual(KnowledgePanel.prototype.filtered.call(context), []);
  }
});

test('volume layout keeps knowledge points distinct, uses depth and preserves positions on insertion', async () => {
  const { layoutKnowledgeNodes } = await import('../src/knowledge/KnowledgeGraphView.js');
  const nodes = [{ type: 'category', id: 'category:books' }];
  const documents = new Map();
  for (let i = 0; i < 24; i++) {
    documents.set(i, { createdAt: i + 1 });
    nodes.push({ type: 'document', id: 'document:' + i, documentId: i, category: 'books' });
  }
  const first = layoutKnowledgeNodes(nodes.slice(0, -1), documents);
  const full = layoutKnowledgeNodes(nodes.reverse(), documents);
  for (const [id, point] of first) assert.deepEqual(full.get(id), point);
  const points = [...full.values()];
  for (const axis of ['x', 'y', 'z']) {
    assert.ok(Math.min(...points.map(p => p[axis])) < -160);
    assert.ok(Math.max(...points.map(p => p[axis])) > 160);
  }
  for (const [i, a] of points.entries()) for (const b of points.slice(i + 1)) {
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > 50);
  }
});

test('orbit inertia continues after release, decays to rest and respects reduced motion', async () => {
  const { KnowledgeGraphView } = await import('../src/knowledge/KnowledgeGraphView.js');
  const graph = Object.assign(Object.create(KnowledgeGraphView.prototype), {
    reducedMotion: { matches: false }, points: new Map(), camera: { yaw: 0, pitch: 0 },
    limitCamera: c => c, paint() {},
  });
  const previous = globalThis.requestAnimationFrame;
  let frame;
  globalThis.requestAnimationFrame = fn => { frame = fn; };
  try {
    graph.coast(0.001, -0.0005);
    let now = performance.now(), delta = Infinity;
    for (let i = 0; i < 100 && frame; i++) {
      const tick = frame, before = graph.camera.yaw;
      frame = null;
      tick(now += 16);
      const step = graph.camera.yaw - before;
      assert.ok(step > 0 && step < delta);
      delta = step;
    }
    assert.ok(graph.camera.yaw > 0.15 && graph.camera.pitch < 0);
    assert.equal(frame, null);
    graph.reducedMotion.matches = true;
    graph.coast(0.001, 0);
    assert.equal(frame, null);
  } finally {
    if (previous) globalThis.requestAnimationFrame = previous;
    else delete globalThis.requestAnimationFrame;
  }
});

test('graph links can override automatic edges, survive reloads and follow category renames', async () => {
  const { editedGraphEdges } = await import('../src/knowledge/knowledgeGraphData.js');
  const storage = memory();
  const store = new KnowledgeStore(storage);
  const a = store.add('A', 'alpha', '工作'), b = store.add('B', 'beta');
  const id = 'document:' + a.id, peer = 'document:' + b.id, group = 'category:工作';
  store.setGraphRelation(id, group, false);
  store.setGraphRelation(peer, id, true);
  const reload = new KnowledgeStore(storage);
  const nodes = [id, peer, group].map(id => ({ id }));
  const base = [{ from: group, to: id, type: 'category' }];
  let edges = editedGraphEdges(nodes, base, reload.graphOverrides);
  assert.equal(edges.length, 1);
  assert.deepEqual([edges[0].from, edges[0].to].sort(), [id, peer].sort());
  reload.setGraphRelation(id, group, true);
  reload.setGraphRelation(id, peer, false);
  edges = editedGraphEdges(nodes, base, reload.graphOverrides);
  assert.deepEqual(edges, base);
  reload.renameCategory('工作', '任务');
  assert.ok([...reload.graphOverrides.keys()].some(key => JSON.parse(key).includes('category:任务')));
  reload.remove(a.id);
  assert.equal(reload.graphOverrides.size, 0);
});

test('dome projects the viewing direction to center, culls the back and rotates through a full turn', async () => {
  const { KnowledgeGraphView } = await import('../src/knowledge/KnowledgeGraphView.js');
  const graph = Object.assign(Object.create(KnowledgeGraphView.prototype), {
    dome: true, viewport: { clientWidth: 800, clientHeight: 600 },
    camera: { yaw: 0, pitch: 0, scale: 1, depth: 1 },
  });
  assert.equal(graph.project({ x: 0, y: 0, z: -100 }).behind, true);
  const p = { x: 0, y: 0, z: 100 };
  assert.equal(graph.project(p).x, 0);
  assert.equal(graph.project(p).behind, false);
  const rotated = graph.limitCamera({ ...graph.camera, yaw: 2 * Math.PI, x: 50, y: -30 });
  assert.equal(rotated.x, 0);
  assert.ok(Math.abs(graph.project(p, rotated).x) < .0001);
});

test('reading associations use saved undirected edges, resolve short mentions and reflect removals', () => {
  const data = new Map();
  const storage = { getItem: key => data.get(key), setItem: (key, val) => data.set(key, val) };
  const store = new KnowledgeStore(storage);
  const article = store.add('博士生读博士失败的根本原因有哪些？', '原文', '教育');
  const book = store.add('追手记', '原文', '文学');
  store.addCategory('生活');
  const a = 'document:' + article.id, b = 'document:' + book.id;
  store.setGraphRelation(b, a, true);
  store.setGraphRelation(b, 'category:生活', true);
  let answer = new KnowledgeStore(storage).graphContext('之前说的博士生失败');
  assert.match(answer, /归在「教育」/);
  assert.match(answer, /连过这些节点：《追手记》/);
  assert.match(answer, /顺着《追手记》，还能找到分区「生活」/);
  store.setGraphRelation(a, 'category:生活', true);
  store.setGraphRelation(b, a, false);
  answer = store.graphContext('博士生失败');
  assert.match(answer, /连过这些节点：分区「生活」/);
  assert.doesNotMatch(answer.split('顺着')[0], /追手记/);
  assert.match(store.graphContext('教育分区有哪些文章'), /收录 1 份资料：《博士生/);
  assert.match(store.graphContext('知识书墙有哪些分区'), /教育（1份）/);
  assert.equal(store.readingMatch('追手记').document_id, book.id);
  store.remove(book.id);
  assert.doesNotMatch(store.graphContext('博士生失败'), /追手记/);
  assert.equal(store.graphContext('今天下雨吗'), '');
});
