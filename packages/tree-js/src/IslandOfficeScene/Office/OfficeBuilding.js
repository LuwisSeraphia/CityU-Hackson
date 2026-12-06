import * as THREE from 'three';

/** Open front and sides keep every existing workstation and label visible. */
export class OfficeBuilding extends THREE.Group {
  constructor({ planet = false } = {}) {
    super(); this.name = planet ? 'Open planet office' : 'Open coastal office';
    const plaster = new THREE.MeshStandardMaterial({ color: planet ? '#e6cdd1' : '#f5efe2', roughness: .9 });
    const timber = new THREE.MeshStandardMaterial({ color: planet ? '#ae8b95' : '#bda17e', roughness: .85 });
    const frame = new THREE.MeshStandardMaterial({ color: planet ? '#59637f' : '#617e79', roughness: .7 });
    const glass = new THREE.MeshStandardMaterial({ color: planet ? '#adcfc9' : '#b7d9d1', transparent: true, opacity: .20, depthWrite: false, roughness: .2, side: THREE.DoubleSide });
    const cube = new THREE.BoxGeometry(1, 1, 1);
    const box = (name, size, position, material) => {
      const object = new THREE.Mesh(cube, material); object.name = name; object.scale.set(...size); object.position.set(...position);
      object.castShadow = material !== glass; object.receiveShadow = true; this.add(object); return object;
    };
    box('Rear low wall', [11.25, .65, .18], [0, .325, -5.4], plaster);
    for (const x of [-5.5, -1.85, 1.85, 5.5]) box('Window mullion', [.10, 3.35, .12], [x, 1.675, -5.4], frame);
    box('Rear window header', [11.25, .12, .16], [0, 3.32, -5.4], frame);
    for (const x of [-3.67, 0, 3.67]) box('Rear glazing', [3.5, 2.5, .03], [x, 1.94, -5.4], glass);
    box('Floating rear canopy', [11.6, .16, .55], [0, 3.5, -5.35], plaster);
    for (const x of [-5.48, 5.48]) box('Canopy timber post', [.16, 3.45, .16], [x, 1.725, -5.13], timber);
    box('Canopy fascia', [11.6, .12, .09], [0, 3.43, -5.06], timber);
    if (planet) box('Foundation', [11.4, .68, 12.4], [0, -.42, .7], frame);
    // Deck edge and a low, broad beach-facing step; no collision in Agent aisles.
    box('Deck edge', [11.5, .14, .12], [0, -.11, 6.91], timber);
    box('Office entry step', [3.3, .09, .65], [-.4, -.145, 7.2], plaster);
    this.userData = { kind: 'building', footprint: { width: 11.4, depth: 12.4 }, openSides: ['front', 'left', 'right'] };
  }
}
