import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createDeepSpace } from '../IslandOfficeScene/Island/Planet.js';
import { IllustratedOffice } from '../rendering/IllustratedOffice.js';
import { CameraManager } from './CameraManager.js';
import { PerspectiveCameraController } from '../IslandOfficeScene/Camera/PerspectiveCameraController.js';

export class SceneManager {
  constructor(container, { cameraMode = 'orthographic', environment = 'studio', curvedHorizon = false, transparentSky = false, fogColor = '#b5e0e3' } = {}) {
    const planet = environment === 'planet';
    this.container = container;
    this.scene = new THREE.Scene();
    if (!transparentSky) this.scene.background = new THREE.Color(environment === 'island' ? '#b5e0e3' : '#f7faff');
    if (environment === 'island') this.scene.fog = new THREE.Fog(fogColor, 65, 140);
    if (planet) this.scene.add(createDeepSpace());
    this.cameraManager = cameraMode === 'perspective' ? new PerspectiveCameraController({ planet, curvedHorizon }) : new CameraManager();
    this.camera = this.cameraManager.camera;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: transparentSky, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.17;
    this.renderer.domElement.setAttribute('aria-label', '刘看山的知识星球 交互式三维办公室，可点击三个 Agent 查看详情');
    container.prepend(this.renderer.domElement);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0.6, 0);
    this.controls.enableDamping = true;
    this.controls.minPolarAngle = Math.PI / 7;
    this.controls.maxPolarAngle = Math.PI / 2.15;
    this.controls.minZoom = 0.6;
    this.controls.maxZoom = 2.5;
    this.cameraManager.configureControls?.(this.controls);
    this.controls.update();
    this.controls.saveState();
    this.scene.add(new THREE.HemisphereLight(planet ? '#c7d9ef' : '#ffffff', planet ? '#666581' : '#d8d5ce', planet ? 1.55 : 2.4));
    const sun = new THREE.DirectionalLight(planet ? '#f9e3da' : '#fff8ec', 3.4);
    sun.position.set(-5, 11, 6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 0.5, far: 35 });
    sun.shadow.normalBias = 0.035;
    sun.shadow.bias = -0.00015;
    sun.shadow.radius = 4;
    this.scene.add(sun);
    const fill = new THREE.DirectionalLight(planet ? '#bad9d7' : '#e9f3ff', 1.1);
    fill.position.set(5, 5, -6);
    this.scene.add(fill);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: '#f7faff', roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.2;
    ground.receiveShadow = true;
    if (environment === 'island' || planet) {
      ground.geometry.dispose(); ground.material.dispose();
      this.renderer.toneMappingExposure = 1;
      sun.intensity = planet ? 1.65 : 2.6;
      Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, far: 55 });
      sun.position.set(-10, 20, 12);
      sun.shadow.camera.updateProjectionMatrix();
    } else this.scene.add(ground);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    this.resize();
    this.onContextLost = event => {
      event.preventDefault();
      container.dispatchEvent(new CustomEvent('render-unavailable', { detail: '图形上下文已中断，请刷新页面恢复办公室。' }));
    };
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);
  }

  resize() {
    const { width, height } = this.container.getBoundingClientRect();
    if (!width || !height) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.setSize(width, height);
    this.cameraManager.resize(width, height);
    this.illustration?.resize();
  }

  setIllustratedOffice(office, enabled) {
    this.illustration ??= new IllustratedOffice(this, office);
    this.illustration.setEnabled(enabled);
  }

  render() {
    if (!this.illustration?.render()) this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.illustration?.dispose();
    this.observer.disconnect();
    this.controls.dispose();
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.scene.traverse(object => {
      object.geometry?.dispose();
      if (object.material) (Array.isArray(object.material) ? object.material : [object.material]).forEach(surface => surface.dispose());
    });
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
