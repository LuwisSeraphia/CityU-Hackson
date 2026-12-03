import * as THREE from 'three';
import { islandDrop } from './IslandGround.js';

const surface = color => new THREE.MeshStandardMaterial({ color, roughness: .9, flatShading: true });
function instances(parent, name, geometry, material, transforms) {
  const mesh = new THREE.InstancedMesh(geometry, material, transforms.length);
  mesh.name = name; mesh.castShadow = true; mesh.receiveShadow = true;
  const dummy = new THREE.Object3D();
  transforms.forEach(({ position, rotation = [0, 0, 0], scale = [1, 1, 1] }, i) => {
    const [x, y, z] = position; dummy.position.set(x, y + islandDrop(x, z), z); dummy.rotation.set(...rotation); dummy.scale.set(...scale); dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true; parent.add(mesh); return mesh;
}

function palmLeaf() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 0, .65, .14, -.30, .85, .26, 0, .65, .14, .30,
    1.45, -.04, -.25, 1.65, .06, 0, 1.45, -.04, .25, 2.2, -.55, 0,
  ], 3));
  geometry.setIndex([0, 2, 1, 0, 3, 2, 1, 2, 4, 2, 5, 4, 2, 3, 6, 2, 6, 5, 4, 5, 7, 5, 6, 7]);
  geometry.computeVertexNormals(); return geometry;
}

function addBeachHouses(parent) {
  const walls = surface('#dec7a3');
  const timber = surface('#8c694d');
  const windowFrame = surface('#53665d');
  const glass = new THREE.MeshStandardMaterial({ color: '#e7c58d', emissive: '#e4a54b', emissiveIntensity: .36, roughness: .6 });
  const cube = new THREE.BoxGeometry(1, 1, 1);
  const gable = new THREE.Shape();
  gable.moveTo(-1.15, 0);
  gable.lineTo(0, .78);
  gable.lineTo(1.15, 0);
  gable.closePath();
  const roofGeometry = new THREE.ExtrudeGeometry(gable, { depth: 2.22, bevelEnabled: false, steps: 1 });
  roofGeometry.translate(0, 0, -1.11);
  const houses = [
    { x: 9.5, z: -3.8, angle: .36, scale: 1, roof: '#506e6b' },
    { x: 11, z: -1, angle: .14, scale: .76, roof: '#976343' },
    { x: -9.1, z: -2.3, angle: -.27, scale: .82, roof: '#687c73' },
  ];
  for (const { x, z, angle, scale, roof } of houses) {
    const house = new THREE.Group();
    house.name = 'Coastal cottage';
    house.position.set(x, -.25 + islandDrop(x, z), z);
    house.rotation.y = angle;
    house.scale.setScalar(scale);
    const box = (size, position, material) => {
      const part = new THREE.Mesh(cube, material);
      part.scale.set(...size);
      part.position.set(...position);
      part.castShadow = true;
      part.receiveShadow = true;
      house.add(part);
    };
    box([2, 1.65, 1.88], [0, .73, 0], walls);
    box([2.1, .18, 2.02], [0, .05, 0], timber);
    box([.48, .91, .075], [-.49, .56, .96], timber);
    box([.61, .53, .07], [.41, .96, .96], windowFrame);
    for (const x of [.265, .555]) box([.22, .37, .042], [x, .96, 1], glass);
    box([.07, .51, .62], [1, .96, .28], windowFrame);
    box([.04, .36, .46], [1.04, .96, .28], glass);
    box([.65, .13, .27], [-.49, .072, 1.11], timber);
    const roofMesh = new THREE.Mesh(roofGeometry, surface(roof));
    roofMesh.position.y = 1.5;
    roofMesh.castShadow = true;
    roofMesh.receiveShadow = true;
    house.add(roofMesh);
    parent.add(house);
  }
}

export class Decorations extends THREE.Group {
  constructor() {
    super(); this.name = 'Coastal dunes, cottages and greenery';
    const dune = new THREE.SphereGeometry(1, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    instances(this, 'Sandy dunes', dune, surface('#dfc48f'), [
      { position: [-10.6, -.43, 4.3], rotation: [0, .58, 0], scale: [2.8, .95, 1.5] },
      { position: [-8.1, -.36, 8.6], rotation: [0, -.34, 0], scale: [1.9, .60, 1.25] },
      { position: [2.0, -.34, 10.1], rotation: [0, -.35, 0], scale: [2.4, .70, 1.16] },
      { position: [6.2, -.40, -8.4], rotation: [0, .42, 0], scale: [2.6, .88, 1.55] },
    ]);
    addBeachHouses(this);
    const palms = [[-8.1, -.23, -3.8], [7.9, -.23, 5.5], [-7.5, -.23, 6.1]];
    const trunks = [], leaves = [];
    palms.forEach(([x, y, z], tree) => {
      const height = tree === 0 ? 3.8 : 3.1;
      for (let section = 0; section < 4; section++) trunks.push({ position: [x + section * .09, y + height * (section + .5) / 4, z], rotation: [0, 0, -.10], scale: [1 - section * .1, height / 4, 1 - section * .1] });
      for (let leaf = 0; leaf < 7; leaf++) leaves.push({ position: [x + .32, y + height, z], rotation: [0, leaf * Math.PI * 2 / 7 + tree, -.1 + leaf % 2 * .18], scale: [tree ? .85 : 1, 1, 1] });
    });
    instances(this, 'Instanced palm trunks', new THREE.CylinderGeometry(.15, .20, 1, 7), surface('#ac8259'), trunks);
    const green = surface('#6e9e75'); green.side = THREE.DoubleSide;
    instances(this, 'Instanced palm fronds', palmLeaf(), green, leaves);
    const rocks = [[-9, -.38, 1.8], [-9.4, -.43, 2.6], [-8.5, -.33, 2.7], [8, -.34, -6.7], [8.8, -.45, -6.2], [4.9, -.38, 9.2], [5.8, -.43, 8.9], [-4.2, -.41, -9.1], [-5.3, -.36, -8.8]];
    instances(this, 'Instanced coastal rocks', new THREE.IcosahedronGeometry(1, 0), surface('#a9b9af'), rocks.map((p, i) => ({ position: p, rotation: [i, i * 2.1, .2], scale: [.45 + i % 3 * .12, .3 + i % 2 * .22, .5 + i % 3 * .1] })));
    const grass = [];
    for (const [x, z] of [[-7.5, .3], [-8, .8], [7.6, 2], [8.1, 2.6], [-5, 8.1], [2.8, -8], [-10, 6.0], [4.6, 9.6], [10.0, 1.1]]) for (let blade = 0; blade < 7; blade++) {
      grass.push({ position: [x + Math.sin(blade * 2.4) * .17, -.2, z + Math.cos(blade * 2.4) * .17], rotation: [0, blade * 2.4, (blade % 3 - 1) * .3], scale: [1, .7 + blade % 3 * .2, 1] });
    }
    const blade = new THREE.ConeGeometry(.075, .65, 3); blade.translate(0, .325, 0);
    instances(this, 'Instanced beach grass', blade, surface('#8caa7d'), grass);
  }
}
