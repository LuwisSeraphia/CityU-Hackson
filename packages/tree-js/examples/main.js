import { SceneManager, Office, AnimationLoop, RaycastManager, RiggedAgent, loadRiggedModel } from '../src/index.js';

// One downloaded GLB, three independent skeletons and animation mixers.
const definitions = [
  { id: 'browser', name: 'Browser Agent', color: '#15b9c4', position: [-1.85, 0, -2.35], state: 'idle' },
  { id: 'computer', name: 'Computer Agent', color: '#77aa56', position: [1.85, 0, -0.75], state: 'idle' },
  { id: 'file', name: 'File Agent', color: '#9565d6', position: [-0.85, 0, 2.25], state: 'idle' },
];
const status = document.querySelector('#status');
const state = document.querySelector('#state');
const pause = document.querySelector('#pause');
const agentSelect = document.querySelector('#agent');
let manager, office, loop, picking, selectedId = null, disposed = false;
const sync = () => office.sync({ agents: definitions, selectedId });
const dispose = () => { disposed = true; loop?.dispose(); picking?.dispose(); office?.dispose(); manager?.dispose(); };
const updatePause = () => { pause.textContent = loop.paused ? '播放动画' : '暂停动画'; };

function gesture(name) {
  const agent = office.agents.get(selectedId);
  if (!agent) { status.textContent = '请先点击一个角色，或从下拉菜单选择。'; return; }
  const facingYaw = Math.atan2(manager.camera.position.x - agent.group.position.x, manager.camera.position.z - agent.group.position.z);
  if (!agent.playGesture(name, { facingYaw })) { status.textContent = '角色正在取书或通道被占用，请等角色回座后再播放动作。'; return; }
  loop.paused = false; updatePause();
  status.textContent = `${definitions.find(item => item.id === selectedId).name} ${name === 'Nod' ? '正在轻轻点头。' : '正在原地挥手。'}走动途中会短暂停步，动作结束后继续。`;
}

function select(id, playNod = true) {
  selectedId = id;
  sync(); agentSelect.value = id || '';
  const definition = definitions.find(agent => agent.id === id);
  for (const control of ['state', 'nod', 'wave', 'retrieve']) document.querySelector(`#${control}`).disabled = !definition;
  if (definition) state.value = definition.state;
  status.textContent = definition ? `已选中 ${definition.name}，可以点头、挥手、切换状态或取书。` : '点击刘看山会点头，也可以从下拉菜单选择角色。';
  if (definition && playNod) gesture('Nod');
}

async function start() {
  try {
    manager = new SceneManager(document.querySelector('#scene'));
    const gltf = await loadRiggedModel(progress => {
      if (!disposed) status.textContent = progress.total ? `正在加载刘看山骨骼模型：${Math.round(progress.loaded / progress.total * 100)}%` : '正在加载刘看山骨骼模型…';
    });
    if (disposed) {
      const materials = new Set(), textures = new Set();
      gltf.scene.traverse(object => {
        object.geometry?.dispose();
        for (const surface of object.material ? (Array.isArray(object.material) ? object.material : [object.material]) : []) {
          materials.add(surface);
          for (const value of Object.values(surface)) if (value?.isTexture) textures.add(value);
        }
      });
      materials.forEach(surface => surface.dispose()); textures.forEach(texture => texture.dispose());
      return;
    }
    office = new Office(manager.scene, definitions, id => {
      definitions.find(agent => agent.id === id).state = 'idle'; sync();
      if (id === selectedId) state.value = 'idle';
    }, { createAgent: (definition, onDone) => {
      const agent = new RiggedAgent(definition, onDone, gltf);
      agent.onGestureComplete = name => {
        if (selectedId !== agent.id || name === 'Retrieve') return;
        status.textContent = `${definition.name} ${name === 'Wave' ? '挥手' : '点头'}完成，可以继续自由走动。`;
      };
      return agent;
    } });
    office.walkController.enabled = document.querySelector('#auto-walk').checked;
    document.querySelector('#auto-walk').onchange = event => { office.walkController.enabled = event.target.checked; };
    picking = new RaycastManager(manager.renderer.domElement, manager.camera, office.agents, id => select(id));
    loop = new AnimationLoop(delta => {
      office.update(delta); manager.controls.update(); picking.update();
    }, () => manager.render());
    updatePause(); pause.disabled = false; agentSelect.disabled = false;
    pause.onclick = () => { loop.paused = !loop.paused; updatePause(); };
    agentSelect.onchange = () => select(agentSelect.value || null);
    document.querySelector('#reset').onclick = () => manager.controls.reset();
    document.querySelector('#speed').onchange = event => { loop.speed = Number(event.target.value); };
    document.querySelector('#nod').onclick = () => gesture('Nod');
    document.querySelector('#wave').onclick = () => gesture('Wave');
    state.onchange = () => {
      const agent = definitions.find(agent => agent.id === selectedId);
      if (agent) { agent.state = state.value; sync(); }
    };
    document.querySelector('#retrieve').onclick = () => {
      if (!selectedId) return;
      const started = office.retrieve(selectedId, () => { status.textContent = '已取书并回到工位，可以继续点头或挥手。'; });
      status.textContent = started ? '正在前往图书墙取书。' : '角色正在做动作或取书，请等它回座后再试。';
    };
    document.querySelector('#scene').addEventListener('render-unavailable', event => {
      loop.stop(); status.textContent = event.detail;
    });
    loop.start(); select('browser');
  } catch (error) {
    dispose(); status.textContent = `无法启动 3D 场景：${error.message}`;
  }
}
start();
if (import.meta.hot) import.meta.hot.dispose(dispose);
