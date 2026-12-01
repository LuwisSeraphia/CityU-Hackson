import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { SceneManager, AnimationLoop } from '../src/index.js';

const assets = {
  wave: new URL('../assets/models/liukanshan-wave.glb', import.meta.url).href,
  original: new URL('../刘看山素材/45cee7f10c6c998a92d26ec713a292a2.glb', import.meta.url).href,
  rigged: new URL('../assets/models/liukanshan-rigged.glb', import.meta.url).href,
};
const asset = document.querySelector('#asset');
const requestedAsset = new URLSearchParams(location.search).get('asset');
asset.value = Object.hasOwn(assets, requestedAsset) ? requestedAsset : 'wave';
const modelUrl = assets[asset.value];
asset.onchange = () => { const url = new URL(location.href); url.searchParams.set('asset', asset.value); location.href = url.href; };
const container = document.querySelector('#scene');
const status = document.querySelector('#status');
const report = document.querySelector('#report');
const motion = document.querySelector('#motion');
const clips = document.querySelector('#clips');
const bones = document.querySelector('#bones');
const reset = document.querySelector('#reset');
const play = document.querySelector('#play');
const time = document.querySelector('#time');
let playing = true;
let manager, loop, model, mixer, skeleton, action;
let elapsed = 0, disposed = false;

function disposeModel(root) {
  const geometries = new Set(), materials = new Set(), textures = new Set();
  root?.traverse(object => {
    if (object.geometry) geometries.add(object.geometry);
    if (object.material) for (const surface of Array.isArray(object.material) ? object.material : [object.material]) {
      materials.add(surface);
      for (const value of Object.values(surface)) if (value?.isTexture) textures.add(value);
    }
  });
  geometries.forEach(value => value.dispose());
  materials.forEach(value => value.dispose());
  textures.forEach(value => value.dispose());
}
function dispose() {
  disposed = true;
  loop?.dispose();
  mixer?.stopAllAction();
  if (model) mixer?.uncacheRoot(model);
  skeleton?.dispose(); skeleton?.removeFromParent();
  // SceneManager handles geometry/material disposal for attached scene objects.
  const textures = new Set();
  model?.traverse(object => {
    for (const surface of object.material ? (Array.isArray(object.material) ? object.material : [object.material]) : []) {
      for (const value of Object.values(surface)) if (value?.isTexture) textures.add(value);
    }
  });
  textures.forEach(value => value.dispose());
  manager?.dispose();
}

try {
  manager = new SceneManager(container);
  const gltf = await new GLTFLoader().loadAsync(modelUrl, progress => {
    status.textContent = progress.total ? `正在加载 GLB：${Math.round(progress.loaded / progress.total * 100)}%` : `已加载 ${(progress.loaded / 1024 / 1024).toFixed(1)} MB`;
  });
  if (disposed) { disposeModel(gltf.scene); }
  else {
    model = gltf.scene;
    let meshCount = 0, skinnedCount = 0, boneCount = 0, vertices = 0, triangles = 0, morphCount = 0;
    model.traverse(object => {
      if (object.isBone) boneCount++;
      if (!object.isMesh) return;
      meshCount++; if (object.isSkinnedMesh) skinnedCount++;
      vertices += object.geometry.attributes.position.count;
      triangles += (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3;
      morphCount += object.morphTargetInfluences?.length ?? 0;
      object.castShadow = true; object.receiveShadow = true;
    });
    model.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(model);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    // Keep the imported transforms intact; normalize through an outer group.
    const pivot = new THREE.Group();
    const scale = 4 / Math.max(size.x, size.y, size.z, 0.001);
    pivot.scale.setScalar(scale);
    pivot.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
    pivot.add(model);
    const motionRoot = new THREE.Group();
    motionRoot.add(pivot); manager.scene.add(motionRoot);
    manager.camera.position.set(7, 5, 10);
    manager.controls.target.set(0, 2, 0);
    manager.camera.zoom = 1.65;
    manager.camera.updateProjectionMatrix();
    manager.controls.update(); manager.controls.saveState();
    skeleton = new THREE.SkeletonHelper(model);
    skeleton.material.depthTest = false;
    skeleton.renderOrder = 10;
    skeleton.visible = false; manager.scene.add(skeleton);
    bones.disabled = boneCount === 0;
    bones.onchange = () => { skeleton.visible = bones.checked; };
    mixer = new THREE.AnimationMixer(model);
    const updatePlay = () => { play.textContent = playing ? '暂停动作' : '播放动作'; };
    play.onclick = () => { playing = !playing; updatePlay(); };
    time.oninput = () => {
      if (!action) return;
      playing = false; updatePlay();
      action.time = Number(time.value); mixer.update(0);
    };
    if (gltf.animations.length) {
      clips.replaceChildren(new Option('停止动画', ''));
      gltf.animations.forEach((clip, index) => clips.add(new Option(`${({ Wave: '挥手', Nod: '点头' })[clip.name] || clip.name || `动画 ${index + 1}`} · ${clip.duration.toFixed(2)} 秒`, String(index))));
      clips.disabled = false;
      clips.onchange = () => {
        action?.stop();
        action = clips.value === '' ? null : mixer.clipAction(gltf.animations[Number(clips.value)]);
        action?.reset().play();
        play.disabled = time.disabled = !action;
        time.value = '0';
        if (action) time.max = String(action.getClip().duration);
        playing = true; updatePlay();
      };
      const preferredClip = asset.value === 'wave' ? 'Wave' : 'Nod';
      clips.value = String(Math.max(0, gltf.animations.findIndex(clip => clip.name === preferredClip))); clips.onchange();
    }
    motion.disabled = false; reset.disabled = false;
    reset.onclick = () => manager.controls.reset();
    report.textContent = [
      `网格：${meshCount}　顶点：${vertices.toLocaleString()}　三角形：${triangles.toLocaleString()}`,
      `骨骼节点：${boneCount}　蒙皮网格：${skinnedCount}　表情变形：${morphCount}`,
      `自带动画：${gltf.animations.length}`,
      ...gltf.animations.map(clip => `  ${clip.name || '未命名'}：${clip.duration.toFixed(2)} 秒，${clip.tracks.length} 条轨道`),
      '整体旋转／浮动由测试页施加，不代表模型有骨骼或自带动作。',
    ].join('\n');
    status.textContent = gltf.animations.length ? '模型加载成功，可选择自带动画播放。' : '模型加载成功；没有自带动画。可测试整体运动，不能直接播放走路或挥手。';
    loop = new AnimationLoop(delta => {
      elapsed += delta;
      motionRoot.rotation.y = motion.value === 'rotate' ? elapsed * 0.6 : 0;
      motionRoot.position.y = motion.value === 'float' ? 0.15 + Math.sin(elapsed * 2) * 0.15 : 0;
      mixer.update(playing ? delta : 0);
      if (action && playing) time.value = String(action.time);
      manager.controls.update();
    }, () => manager.render());
    loop.paused = false; loop.start();
    container.addEventListener('render-unavailable', event => { loop.stop(); status.textContent = event.detail; });
  }
} catch (error) {
  dispose(); status.textContent = `模型测试失败：${error.message}`;
  console.error(error);
}
if (import.meta.hot) import.meta.hot.dispose(dispose);
