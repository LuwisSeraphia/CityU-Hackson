import * as THREE from 'three';
import { loadRiggedModel } from '../../packages/tree-js/src/world/loadRiggedModel.js';

export function mountReadingPet(canvas, onReady, heading = 0) {
  const resources = new Set();
  let renderer, frame, mixer, wave, scene, camera, pivot;
  let disposed = false;

  function disposeModel(model) {
    model.traverse(object => {
      if (object.geometry) resources.add(object.geometry);
      if (object.skeleton) resources.add(object.skeleton);
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials.filter(Boolean)) {
        resources.add(material);
        for (const value of Object.values(material)) if (value?.isTexture) resources.add(value);
      }
    });
  }

  function release() {
    resources.forEach(resource => resource.dispose());
    resources.clear();
    renderer?.dispose();
    renderer?.forceContextLoss();
    renderer = null;
  }

  function render() {
    renderer.render(scene, camera);
  }

  function animate() {
    if (!pivot || !renderer || frame) return;
    let previous = performance.now();
    function tick(now) {
      const elapsed = Math.min(0.05, (now - previous) / 1000);
      previous = now;
      mixer?.update(elapsed);
      const delta = heading - pivot.rotation.y;
      const angle = Math.atan2(Math.sin(delta), Math.cos(delta));
      pivot.rotation.y += Math.abs(angle) < 0.01 ? angle : angle * (1 - Math.exp(-18 * elapsed));
      render();
      frame = Math.abs(angle) >= 0.01 || wave?.isRunning() ? requestAnimationFrame(tick) : 0;
    }
    frame = requestAnimationFrame(tick);
  }

  function greet() {
    if (!wave || wave.isRunning()) return;
    wave.reset().play();
    animate();
  }

  async function load() {
    try {
      renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
      renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
      renderer.setSize(144, 144, false);
      const { scene: model, animations } = await loadRiggedModel();
      disposeModel(model);
      if (disposed) { release(); return; }
      const bounds = new THREE.Box3().setFromObject(model);
      const center = bounds.getCenter(new THREE.Vector3());
      const size = bounds.getSize(new THREE.Vector3());
      const radius = Math.max(size.x, size.y, size.z, 0.01);
      scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight(0xffffff, 0xa2a9af, 2.1));
      const light = new THREE.DirectionalLight(0xfff3df, 2);
      light.position.set(2, 4, 5);
      pivot = new THREE.Group();
      pivot.position.copy(center);
      pivot.rotation.y = heading;
      const offset = new THREE.Group();
      offset.position.copy(center).negate();
      offset.add(model);
      pivot.add(offset);
      scene.add(light, pivot);
      const halfFrame = radius * 0.65;
      camera = new THREE.OrthographicCamera(-halfFrame, halfFrame, halfFrame, -halfFrame, 0.01, radius * 20);
      camera.position.copy(center).addScaledVector(new THREE.Vector3(0.44, 0.18, 1), radius * 3);
      camera.lookAt(center);
      const clip = animations.find(animation => /wave/i.test(animation.name));
      if (clip) {
        mixer = new THREE.AnimationMixer(model);
        wave = mixer.clipAction(clip).setLoop(THREE.LoopOnce, 1);
      }
      render();
      onReady();
      canvas.parentElement.addEventListener('pointerenter', greet);
    } catch {
      release();
    }
  }

  load();
  return {
    turn(angle) {
      heading = angle;
      animate();
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      canvas.parentElement?.removeEventListener('pointerenter', greet);
      mixer?.stopAllAction();
      release();
    },
  };
}
