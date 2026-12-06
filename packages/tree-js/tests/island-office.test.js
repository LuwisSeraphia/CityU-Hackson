import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { IslandOfficeScene, PerspectiveCameraController, RaycastManager, walkingRoute, layoutWorldLabels } from '../src/index.js';
import { shoreline } from '../src/IslandOfficeScene/Island/IslandGround.js';

const definitions = [
  { id: 'browser', name: 'Browser Agent', color: '#15b9c4', position: [-1.85, 0, -2.35], state: 'idle' },
  { id: 'computer', name: 'Computer Agent', color: '#77aa56', position: [1.85, 0, -.75], state: 'idle' },
  { id: 'file', name: 'File Agent', color: '#9565d6', position: [-.85, 0, 2.25], state: 'idle' },
];

function islandFixture(t) {
  const oldDocument = globalThis.document;
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {}, fillText() {} }) }) };
  const scene = new THREE.Scene(), office = new IslandOfficeScene(scene, definitions, () => {});
  t.after(() => { office.dispose(); globalThis.document = oldDocument; });
  return { scene, office };
}

test('perspective camera frames the island responsively and constrains panning without moving its orbit offset', () => {
  const manager = new PerspectiveCameraController();
  assert.equal(manager.camera.isPerspectiveCamera, true);
  for (const [width, height] of [[1280, 800], [700, 700], [390, 650]]) {
    manager.resize(width, height); manager.camera.updateMatrixWorld(true);
    for (let i = 0; i < 64; i++) {
      const p = shoreline(i / 64 * Math.PI * 2, 1.03); p.y = -.9; p.project(manager.camera);
      assert.ok(Math.abs(p.x) < 1 && Math.abs(p.y) < 1, `${width}x${height}: coastline clipped at ${p.toArray()}`);
    }
  }
  const controls = Object.assign(new THREE.EventDispatcher(), { target: new THREE.Vector3() });
  manager.configureControls(controls);
  const cameraOffset = manager.camera.position.clone().sub(controls.target);
  controls.target.add(new THREE.Vector3(30, 0, 30)); manager.camera.position.add(new THREE.Vector3(30, 0, 30));
  controls.dispatchEvent({ type: 'change' });
  assert.ok(controls.target.x <= 5 && controls.target.z <= 5.5);
  assert.ok(manager.camera.position.clone().sub(controls.target).distanceTo(cameraOffset) < 1e-6);
  assert.ok(controls.maxDistance > controls.minDistance && controls.maxAzimuthAngle - controls.minAzimuthAngle < Math.PI);
});

test('island extends Office without changing workstation coordinates, states, retrieval routes or data interfaces', t => {
  const { scene, office } = islandFixture(t);
  assert.equal(office.agents.size, 3); assert.equal(office.desks.size, 3);
  for (const definition of definitions) {
    assert.deepEqual(office.agents.get(definition.id).group.position.toArray(), [definition.position[0] - .24, 0, definition.position[2] + .87]);
    assert.deepEqual(office.desks.get(definition.id).position.toArray(), definition.position);
    for (const p of walkingRoute(new THREE.Vector3(...definition.position), office.library.destination)) {
      const bounds = office.layout.office;
      assert.ok(p.x >= bounds.minX && p.x <= bounds.maxX && p.z >= bounds.minZ && p.z <= bounds.maxZ);
    }
  }
  office.sync({ agents: definitions.map(d => ({ ...d, state: d.id === 'computer' ? 'working' : 'idle' })), selectedId: 'file' });
  assert.equal(office.agents.get('computer').state, 'working');
  assert.equal(office.agents.get('file').selected, true);
  assert.equal(office.retrieve('browser', () => {}), true);
  assert.equal(office.retrieve('browser', () => {}), false);
  assert.equal(office.getSceneDescription().type, 'island-office');
  assert.equal(office.getSceneDescription().agents.length, 3);
  assert.ok(scene.children.includes(office.group));
  assert.equal(office.library.zones.size, 5);
  assert.equal(office.library.position.z, -4.9);
  assert.equal(office.library.pickupYaw, Math.PI);
});

test('coastal decoration is instanced, buffers are finite, wave animation reuses geometry, disposal releases the island', t => {
  const { office } = islandFixture(t);
  let instances = 0; const geometries = new Set();
  office.group.traverse(o => {
    if (o.isInstancedMesh) instances++;
    if (o.geometry) {
      geometries.add(o.geometry);
      assert.ok(o.geometry.attributes.position.array.every(Number.isFinite), o.name);
    }
  });
  assert.equal(instances, 10); // Five coastal batches plus five capped book batches.
  assert.equal(office.decorations.getObjectByName('Sandy dunes').count, 4);
  assert.equal(office.decorations.children.filter(part => part.name === 'Coastal cottage').length, 3);
  const waterGeometry = office.ocean.children[0].geometry;
  office.walkController.enabled = false;
  office.update(1); const time = office.ocean.time.value;
  office.update(0); assert.equal(office.ocean.time.value, time);
  for (let i = 0; i < 120; i++) office.update(1 / 60);
  assert.equal(office.ocean.children[0].geometry, waterGeometry);
  assert.ok(office.ocean.time.value > time);
  let disposed = 0;
  for (const geometry of geometries) geometry.addEventListener('dispose', () => disposed++);
  office.dispose(); assert.equal(disposed, geometries.size); assert.equal(office.group.parent, null);
  // Avoid the fixture disposing this already released scene twice.
  office.dispose = () => {};
});

test('perspective picking selects the existing Agent and camera drags never count as selection', t => {
  const { office } = islandFixture(t);
  const manager = new PerspectiveCameraController(); manager.resize(1000, 700);
  const agent = office.agents.get('file'); office.group.updateMatrixWorld(true); manager.camera.updateMatrixWorld(true);
  const center = new THREE.Box3().setFromObject(agent.group).getCenter(new THREE.Vector3()).project(manager.camera);
  const point = { clientX: (center.x + 1) * 500, clientY: (1 - center.y) * 350, pointerId: 1 };
  const handlers = {}; let selected = 'untouched';
  const canvas = { style: {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 700 }), addEventListener: (name, fn) => { handlers[name] = fn; }, removeEventListener: name => delete handlers[name] };
  const interaction = new RaycastManager(canvas, manager.camera, office.agents, id => { selected = id; });
  assert.ok(interaction.roots.includes(office.desks.get('file')), 'workstations are selectable objects too');
  assert.equal(office.desks.get('file').userData.agentId, 'file');
  handlers.pointerdown(point); handlers.click(point); assert.equal(selected, 'file');
  handlers.pointermove(point); interaction.update(); assert.equal(agent.highlighted, true);
  selected = 'untouched'; handlers.pointerdown(point); handlers.pointermove({ ...point, clientX: point.clientX + 30 }); handlers.click({ ...point, clientX: point.clientX + 30 });
  assert.equal(selected, 'untouched'); interaction.dispose(); assert.deepEqual(Object.keys(handlers), []);
});


test('perspective world labels avoid each other and remain inside the canvas', () => {
  const entries = Array.from({ length: 4 }, (_, id) => ({ id, x: 250, y: 160, width: 100, height: 28 }));
  const labels = layoutWorldLabels(entries, 650, 460);
  for (const a of labels) {
    assert.ok(a.rect.left >= 0 && a.rect.right <= 650 && a.rect.top >= 0 && a.rect.bottom <= 460);
    for (const b of labels) {
      if (a.id === b.id) continue;
      assert.ok(a.rect.right <= b.rect.left || a.rect.left >= b.rect.right || a.rect.bottom <= b.rect.top || a.rect.top >= b.rect.bottom);
    }
  }
});


test('knowledge zones use supplied counts, cap book instances, preserve empty sections and dispose updated labels', t => {
  const { office } = islandFixture(t); const wall = office.library;
  const stats = [...wall.zones.keys()].map((name, index) => ({ name, count: index === 0 ? 120 : index }));
  const human = wall.zones.get('人文知识'); let released = 0;
  human.label.material.map.addEventListener('dispose', () => released++);
  wall.syncCategories(stats);
  assert.equal(released, 1);
  assert.equal(human.count, 120); assert.equal(human.books.count, 16);
  assert.ok(human.books.boundingSphere.radius > 0);
  const sameTexture = human.label.material.map; wall.syncCategories(stats);
  assert.equal(human.label.material.map, sameTexture, 'unchanged data never rebuilds label textures');
  wall.selectCategory('自然知识'); wall.setHoveredCategory('人文知识');
  assert.equal(wall.selectedCategory, '自然知识'); assert.ok(human.accent.emissiveIntensity > 0);
  wall.syncCategories([{ name: '自然知识', count: 0 }, { name: '自定义分区', count: 10 }]);
  assert.equal(wall.zones.get('自然知识').books.count, 0);
  assert.equal(human.count, 0); assert.equal(human.group.userData.interaction, null);
  assert.equal(wall.zones.get('自然知识').available, true);
  assert.equal(wall.selectedCategory, '自然知识');
  wall.syncCategories([]); assert.equal(wall.selectedCategory, null);
});

test('all five wall zones are raycast entrances, hover independently, and camera drags do not open pages', t => {
  const { office } = islandFixture(t); const wall = office.library;
  wall.syncCategories([...wall.zones.keys()].map(name => ({ name, count: 2 })));
  const camera = new THREE.PerspectiveCamera(45, 1, .1, 100);
  camera.position.set(0, 2.9, 8); camera.lookAt(0, 2.9, -4.9); camera.updateMatrixWorld();
  const handlers = {}; const selections = []; let hovered;
  const canvas = { style: {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 1000 }), addEventListener: (n, fn) => { handlers[n] = fn; }, removeEventListener: n => delete handlers[n] };
  const interaction = new RaycastManager(canvas, camera, office.agents, id => selections.push({ agent: id }), {
    interactionRoots: wall.interactionRoots, onInteract: target => selections.push(target), onHover: target => { hovered = target; wall.setHoveredCategory(target?.categoryId); },
  });
  for (const name of wall.zones.keys()) {
    const p = wall.getCategoryAnchor(name).project(camera);
    const event = { clientX: (p.x + 1) * 500, clientY: (1 - p.y) * 500, pointerId: 1 };
    handlers.pointermove(event); interaction.update();
    assert.equal(hovered.categoryId, name); assert.equal(canvas.style.cursor, 'pointer');
    handlers.pointerdown(event); handlers.click(event);
    assert.deepEqual(selections.at(-1), { kind: 'knowledge', categoryId: name });
    const before = selections.length;
    handlers.pointerdown(event); handlers.pointermove({ ...event, clientX: event.clientX + 30 }); handlers.click({ ...event, clientX: event.clientX + 30 });
    assert.equal(selections.length, before);
  }
  handlers.pointerleave(); assert.equal(wall.hoveredCategory, null);
  interaction.dispose(); assert.deepEqual(Object.keys(handlers), []);
});
