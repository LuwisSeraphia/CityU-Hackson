import * as THREE from 'three';

/** Data-only category definitions; the host supplies counts from its existing store. */
export const KNOWLEDGE_ZONES = Object.freeze([
  { id: '人文知识', color: '#5b8def', subtitle: 'HUMAN' },
  { id: '生活常识', color: '#c29a73', subtitle: 'LIFE' },
  { id: '自然知识', color: '#6c9d78', subtitle: 'NATURE' },
  { id: '技术与创造', color: '#b394ba', subtitle: 'CREATE' },
  { id: '待整理', color: '#baae70', subtitle: 'INBOX' },
].map(Object.freeze));

/** Full rear wall. No storage, requests or page UI live in the rendering package. */
export class KnowledgeWall extends THREE.Group {
  constructor() {
    super(); this.name = 'Modular Knowledge Wall'; this.position.set(0, 0, -4.9);
    this.zones = new Map(); this.selectedCategory = null; this.hoveredCategory = null;
    const cube = new THREE.BoxGeometry(1, 1, 1);
    const surface = color => new THREE.MeshStandardMaterial({ color, roughness: .83 });
    const ivory = surface('#f6f2e8'), timber = surface('#d6c6ab');
    const box = (parent, size, position, mat) => {
      const mesh = new THREE.Mesh(cube, mat); mesh.scale.set(...size); mesh.position.set(...position);
      mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh); return mesh;
    };
    this.backPanel = box(this, [10.7, 3.15, .12], [0, 1.575, -.28], timber);
    box(this, [10.85, .12, .72], [0, 3.18, 0], ivory);
    box(this, [10.85, .15, .72], [0, .09, 0], ivory);
    KNOWLEDGE_ZONES.forEach((definition, index) => {
      const zone = new THREE.Group(); zone.position.x = (index - 2) * 2.1;
      zone.name = definition.id; zone.userData.interaction = { kind: 'knowledge', categoryId: definition.id };
      this.add(zone);
      const accent = surface(definition.color);
      const backing = surface(new THREE.Color(definition.color).lerp(new THREE.Color('#ffffff'), .79));
      box(zone, [2.04, 2.96, .12], [0, 1.6, -.16], backing);
      box(zone, [.065, 3.1, .7], [-1.02, 1.57, 0], ivory);
      if (index === 4) box(zone, [.065, 3.1, .7], [1.02, 1.57, 0], ivory);
      for (const y of [.22, 1.02, 1.82, 2.6]) box(zone, [2.04, .065, .68], [0, y, 0], ivory);
      box(zone, [1.96, .085, .06], [0, 2.57, .36], accent);
      const selection = box(zone, [1.96, .06, .06], [0, .19, .37], accent);
      const labelMaterial = new THREE.MeshBasicMaterial({ toneMapped: false });
      const label = new THREE.Mesh(new THREE.PlaneGeometry(1.9, .72), labelMaterial);
      label.position.set(0, 2.96, .365); zone.add(label);
      const books = new THREE.InstancedMesh(cube, accent, 16); books.count = 0;
      books.name = `${definition.id} · capped knowledge slots`; books.castShadow = true; books.receiveShadow = true;
      const transform = new THREE.Object3D();
      for (let i = 0; i < 16; i++) {
        const height = .43 + (i % 3) * .055;
        transform.position.set(-.82 + (i % 8) * .23, .255 + Math.floor(i / 8) * .8 + height / 2, .045);
        transform.scale.set(.15, height, .43); transform.rotation.z = i % 5 === 3 ? -.07 : 0;
        transform.updateMatrix(); books.setMatrixAt(i, transform.matrix);
      }
      books.instanceMatrix.needsUpdate = true; books.computeBoundingSphere(); zone.add(books);
      this.zones.set(definition.id, { group: zone, definition, accent, backing, selection, label, books, count: null, available: false });
      this.updateLabel(this.zones.get(definition.id));
    });
    this.destination = new THREE.Vector3(4.18, 0, -3.65);
    this.pickupYaw = Math.PI;
    this.labelAnchor = new THREE.Vector3(0, 3.65, -4.9);
  }
  get interactionRoots() { return [...this.zones.values()].map(zone => zone.group); }
  updateLabel(zone) {
    const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 200;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fcfaf5'; ctx.fillRect(0, 0, 512, 200);
    ctx.fillStyle = zone.definition.color; ctx.font = 'bold 23px sans-serif'; ctx.fillText(zone.definition.subtitle, 24, 36);
    ctx.fillStyle = '#253847'; ctx.font = 'bold 43px sans-serif'; ctx.fillText(zone.definition.id, 24, 98);
    ctx.fillStyle = '#657780'; ctx.font = '30px sans-serif';
    ctx.fillText(zone.count === null ? '载入知识…' : `${zone.count} 份知识${zone.available ? '' : ' · 分区已移除'}`, 24, 156);
    zone.label.material.map?.dispose();
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
    zone.label.material.map = texture; zone.label.material.needsUpdate = true;
  }
  syncCategories(categories) {
    for (const [id, zone] of this.zones) {
      const data = categories.find(category => category.name === id);
      const count = data?.count ?? 0, available = Boolean(data);
      if (zone.count === count && zone.available === available) continue;
      zone.count = count; zone.available = available;
      zone.books.count = Math.min(count, 16); zone.books.computeBoundingSphere();
      zone.group.userData.interaction = available ? { kind: 'knowledge', categoryId: id } : null;
      this.updateLabel(zone);
    }
    if (!this.zones.get(this.selectedCategory)?.available) this.selectedCategory = null;
    this.updateHighlight();
  }
  selectCategory(id) { this.selectedCategory = this.zones.get(id)?.available ? id : null; this.updateHighlight(); }
  setHoveredCategory(id) { id ??= null; if (id === this.hoveredCategory) return; this.hoveredCategory = id; this.updateHighlight(); }
  updateHighlight() {
    for (const [id, zone] of this.zones) {
      const active = id === this.selectedCategory, hover = id === this.hoveredCategory && zone.available;
      zone.accent.emissive.set(zone.definition.color); zone.accent.emissiveIntensity = active ? .32 : hover ? .18 : 0;
      zone.backing.color.set(zone.definition.color).lerp(new THREE.Color('#ffffff'), active ? .45 : hover ? .6 : .79);
      zone.selection.scale.y = active ? .14 : hover ? .1 : .06;
    }
  }
  getCategoryAnchor(id, target = new THREE.Vector3()) {
    const zone = this.zones.get(id); if (!zone) return null;
    this.updateWorldMatrix(true, true); return zone.group.localToWorld(target.set(0, 2.9, .38));
  }
}
