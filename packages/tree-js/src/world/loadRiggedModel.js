import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/** Shared model entry for the main page, preview and standalone office. */
export function loadRiggedModel(onProgress) {
  const url = new URL('../../assets/models/liukanshan-rigged.glb', import.meta.url).href;
  return new GLTFLoader().loadAsync(url, onProgress);
}
