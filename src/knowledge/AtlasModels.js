import * as THREE from 'three';
import { SVGRenderer } from 'three/addons/renderers/SVGRenderer.js';

function model(warmGlass = false) {
  const scene = new THREE.Scene();
  const renderer = new SVGRenderer();
  renderer.setPrecision(2);
  const svg = renderer.domElement;
  svg.setAttribute('aria-hidden', 'true');
  scene.add(new THREE.AmbientLight(warmGlass ? 0xffefce : 0xf2f2f0, warmGlass ? 1.1 : .7));
  const light = new THREE.DirectionalLight(warmGlass ? 0xffe3a3 : 0xffedde, warmGlass ? 1.2 : .95);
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
  const cylinder = (top, bottom, height, sides, ...args) => mesh(new THREE.CylinderGeometry(top, bottom, height, sides), ...args);
  function draw(camera, width, height) {
    renderer.setSize(width, height);
    renderer.render(scene, camera);
    svg.style.backgroundColor = 'transparent';
    svg.setAttribute('viewBox', [-width / 2, -height / 2, width, height].join(' '));
  }
  return { svg, box, cylinder, draw };
}

export function mountWritingDesk(host, openEditor) {
  const { svg, box, cylinder, draw } = model();
  const camera = new THREE.PerspectiveCamera(43, 10 / 7, .1, 60);
  camera.position.set(.05, 2.45, 4.65);
  camera.lookAt(0, .72, 0);
  // The front edge runs past the seated viewer. Grain is cut into the same plane.
  box(13, .22, 6.6, 0x563a31, 0, -.015, .85).renderOrder = -3;
  for (let i = 0; i < 32; i++) {
    const grain = box(4.5 + 2 * Math.sin(i), .002, .005 + .002 * (i % 3),
      i % 3 ? 0x5c4036 : 0x47322c, 2.4 * Math.cos(i * 2.4), .097, -2.3 + i * .2);
    grain.renderOrder = -2;
    grain.rotation.y = .006 * Math.sin(i);
  }
  cylinder(.45, .53, .12, 32, 0x34413f, -2.05, .17, -.95);
  cylinder(.055, .08, 1.48, 16, 0x53615c, -2.05, .97, -.95);
  box(.72, .075, .075, 0x45544e, -1.73, 1.68, -.95);
  cylinder(.24, .66, .51, 24, 0x394943, -1.45, 1.48, -.95);
  cylinder(.62, .60, .035, 24, 0xffe5bf, -1.45, 1.224, -.95);
  const sheets = [];
  for (let i = 0; i < 4; i++) {
    const sheet = box(2.48, .022, 2.04, i === 3 ? 0xeadfca : 0xc2b49e, -.34, .15 + i * .028, .38);
    sheet.renderOrder = 1 + i;
    sheet.rotation.y = -.12 + i * .045;
    sheets.push(sheet);
  }
  for (let i = 0; i < 5; i++) {
    box(i ? 1.55 : .75, .008, .022, 0x847657, -.43, .25, -.12 + i * .18).renderOrder = 5;
  }
  const pen = cylinder(.10, .11, 1.72, 8, 0x42504b, 1.8, .29, .31);
  pen.rotation.set(Math.PI / 2, 0, .36, 'ZXY');
  const direction = new THREE.Vector3(0, 1, 0).applyQuaternion(pen.quaternion);
  function penPart(top, bottom, height, offset, color) {
    const p = pen.position.clone().addScaledVector(direction, offset);
    const piece = cylinder(top, bottom, height, 8, color, p.x, p.y, p.z);
    piece.quaternion.copy(pen.quaternion);
    return piece;
  }
  const penParts = [pen, penPart(.1, .008, .4, -1.05, 0xcac7b8), penPart(.12, .12, .1, .53, 0xbcb9a7)];
  draw(camera, 900, 630);
  const stage = document.createElement('div');
  stage.className = 'atlas-desk-stage';
  stage.append(svg);
  host.append(stage);
  for (const [items, action, label] of [[sheets, 'categories', '管理知识库'], [penParts, 'new', '新增知识点']]) {
    const bounds = new THREE.Box3();
    items.forEach(item => bounds.expandByObject(item));
    const corners = [];
    for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) {
      for (const z of [bounds.min.z, bounds.max.z]) corners.push(new THREE.Vector3(x, y, z).project(camera));
    }
    const xs = corners.map(p => 50 + 50 * p.x), ys = corners.map(p => 50 - 50 * p.y);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'atlas-desk-object';
    button.style.left = Math.min(...xs) + '%';
    button.style.top = Math.min(...ys) + '%';
    button.style.width = (Math.max(...xs) - Math.min(...xs)) + '%';
    button.style.height = (Math.max(...ys) - Math.min(...ys)) + '%';
    button.innerHTML = '<span>' + label + '</span>';
    button.onclick = () => openEditor(action);
    stage.append(button);
  }
}

let cabinetRow;
export function mountCrystalCabinet(host) {
  if (cabinetRow) {
    host.style.setProperty('--cabinet-row', cabinetRow);
    return;
  }
  const { svg, box, draw } = model(true);
  svg.classList.add('atlas-cabinet-model');
  const camera = new THREE.OrthographicCamera(-5.3, 5.3, 1.6, -1.6, .1, 50);
  camera.position.set(.9, 1.65, 12);
  camera.lookAt(0, 0, 0);
  for (const x of [-5.02, 5.02]) box(.12, 3.4, 1.02, 0xa77b41, x, 0, 0, .67);
  box(10.16, .20, 1.30, 0xd4a456, 0, -1.26, .08, .62);
  box(10.16, .034, .04, 0xffdea2, 0, -1.18, .74, .92);
  box(10.0, 3.24, .055, 0x806c48, 0, .08, -.62, .11);
  draw(camera, 900, 260);
  svg.setAttribute('preserveAspectRatio', 'none');
  // Tile the same model for wrapped rows so every line of books has a shelf.
  cabinetRow = 'url("data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(svg)) + '")';
  host.style.setProperty('--cabinet-row', cabinetRow);
}
