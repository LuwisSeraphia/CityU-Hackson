import * as THREE from 'three';
import { radialSurface } from './IslandGround.js';

export class Beach extends THREE.Mesh {
  constructor() {
    super(radialSurface([[0, -.185, '#ecdbb4'], [.65, -.185, '#efdbac'], [.80, -.23, '#f3dfb1'], [.90, -.47, '#e9d09e'], [.98, -.88, '#d1c69f'], [1.05, -1.22, '#94b9a2']]), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .96 }));
    this.name = 'Warm sand beach'; this.receiveShadow = true;
    this.userData = { kind: 'beach', walkable: false };
  }
}
