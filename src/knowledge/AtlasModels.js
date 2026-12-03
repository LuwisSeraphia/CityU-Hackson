import * as THREE from 'three';
import { SVGRenderer } from 'three/addons/renderers/SVGRenderer.js';

function model() {
  const scene = new THREE.Scene();
  const renderer = new SVGRenderer();
  renderer.setPrecision(2);
  const svg = renderer.domElement;
  svg.setAttribute('aria-hidden', 'true');
  scene.add(new THREE.AmbientLight(0xfff5e4, 1.1));
  const light = new THREE.DirectionalLight(0xfff4dc, 1.2);
  light.position.set(-4, 8, 5);
  scene.add(light);
  function mesh(geometry, color, x, y, z, opacity = 1) {
    const material = new THREE.MeshLambertMaterial({ color, transparent: opacity < 1, opacity, flatShading: true });
    const item = new THREE.Mesh(geometry, material);
    item.position.set(x, y, z);
    scene.add(item);
    return item;
  }
  const box = (w, h, d, ...args) => mesh(new THREE.BoxGeometry(w, h, d), ...args);
  function draw(camera, width, height) {
    renderer.setSize(width, height);
    renderer.render(scene, camera);
    svg.style.backgroundColor = 'transparent';
    svg.setAttribute('viewBox', [-width / 2, -height / 2, width, height].join(' '));
  }
  return { svg, box, draw };
}

export function mountWritingDesk(host, openEditor) {
  const stage = document.createElement('div');
  stage.className = 'atlas-desk-stage';
  for (const [action, label] of [['categories', '管理分区'], ['new', '新建资料']]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'atlas-desk-object';
    button.dataset.object = action;
    const caption = document.createElement('span');
    caption.textContent = label;
    button.append(caption);
    button.onclick = () => openEditor(action);
    stage.append(button);
  }
  host.append(stage);
}

let cabinetRow;
export function mountCrystalCabinet(host) {
  if (cabinetRow) {
    host.style.setProperty('--cabinet-row', cabinetRow);
    return;
  }
  const { svg, box, draw } = model();
  svg.classList.add('atlas-cabinet-model');
  const camera = new THREE.OrthographicCamera(-5.3, 5.3, 1.6, -1.6, .1, 50);
  camera.position.set(.9, 1.65, 12);
  camera.lookAt(0, 0, 0);
  for (const x of [-5.02, 5.02]) box(.12, 3.4, 1.02, 0xb29773, x, 0, 0, .92);
  box(10.16, .20, 1.30, 0xd3bc99, 0, -1.26, .08, .94);
  box(10.16, .034, .04, 0xf4e7cf, 0, -1.18, .74, .92);
  box(10.0, 3.24, .055, 0xac9271, 0, .08, -.62, .12);
  draw(camera, 900, 260);
  svg.setAttribute('preserveAspectRatio', 'none');
  // Tile the same model for wrapped rows so every line of books has a shelf.
  cabinetRow = 'url("data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(svg)) + '")';
  host.style.setProperty('--cabinet-row', cabinetRow);
}
