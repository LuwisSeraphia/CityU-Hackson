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

export class Decorations extends THREE.Group {
  constructor() {
    super(); this.name = 'Coastal plants and rocks';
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
    for (const [x, z] of [[-7.5, .3], [-8, .8], [7.6, 2], [8.1, 2.6], [-5, 8.1], [2.8, -8]]) for (let blade = 0; blade < 7; blade++) {
      grass.push({ position: [x + Math.sin(blade * 2.4) * .17, -.2, z + Math.cos(blade * 2.4) * .17], rotation: [0, blade * 2.4, (blade % 3 - 1) * .3], scale: [1, .7 + blade % 3 * .2, 1] });
    }
    const blade = new THREE.ConeGeometry(.075, .65, 3); blade.translate(0, .325, 0);
    instances(this, 'Instanced beach grass', blade, surface('#8caa7d'), grass);
  }
}
