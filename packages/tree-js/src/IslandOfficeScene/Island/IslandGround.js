import * as THREE from 'three';

export const ISLAND_CENTER_Z = .7;
export const ISLAND_RADIUS_X = 14.7;
export const ISLAND_RADIUS_Z = 13.8;
export const COASTAL_PLANET_RADIUS = 125;

export function sphereDrop(x, z) {
  const distanceSquared = x * x + z * z;
  return -distanceSquared / (COASTAL_PLANET_RADIUS + Math.sqrt(COASTAL_PLANET_RADIUS ** 2 - distanceSquared));
}

export function islandDrop(x, z) {
  const coast = Math.hypot(x / ISLAND_RADIUS_X, (z - ISLAND_CENTER_Z) / ISLAND_RADIUS_Z);
  return sphereDrop(x, z) * THREE.MathUtils.smoothstep(coast, .65, .94);
}
/** Shared coastline keeps the sand, wet edge, and water animation aligned. */
export function shoreline(angle, scale = 1) {
  const wobble = 1 + .045 * Math.sin(angle * 3 + .4) + .025 * Math.sin(angle * 5 - .6);
  return new THREE.Vector3(Math.cos(angle) * ISLAND_RADIUS_X * wobble * scale, 0, ISLAND_CENTER_Z + Math.sin(angle) * ISLAND_RADIUS_Z * wobble * scale);
}

export function radialSurface(profiles, segments = 112) {
  const positions = [], colors = [], indices = [];
  for (const [radius, y, color] of profiles) {
    const tint = new THREE.Color(color);
    for (let i = 0; i <= segments; i++) {
      const a = i / segments * Math.PI * 2;
      const point = shoreline(a, radius);
      positions.push(point.x, y + islandDrop(point.x, point.z), point.z);
      colors.push(tint.r, tint.g, tint.b);
    }
  }
  const stride = segments + 1;
  for (let row = 0; row < profiles.length - 1; row++) for (let i = 0; i < segments; i++) {
    const a = row * stride + i, b = a + stride;
    indices.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices); geometry.computeVertexNormals();
  return geometry;
}

export class IslandGround extends THREE.Mesh {
  constructor() {
    super(radialSurface([[0, -1.5, '#b69b75'], [.93, -1.5, '#b69b75'], [1.02, -1.12, '#dbc29a'], [.78, -.3, '#e2ca9d']]), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
    this.name = 'Island foundation'; this.receiveShadow = true;
    this.userData = { kind: 'terrain', surface: 'sand', futureCollider: 'heightfield' };
  }
}
