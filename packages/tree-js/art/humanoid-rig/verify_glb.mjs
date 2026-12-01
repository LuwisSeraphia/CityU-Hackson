// node packages/tree-js/art/humanoid-rig/verify_glb.mjs [file.glb]
// Geometry/animation integration test using the project's actual Three.js.
// Images remain embedded in the delivered GLB. Only this in-memory Node test
// removes materials, because Node has no browser image decoder or renderer.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
const path = process.argv[2] || fileURLToPath(new URL('./LiuKanshan_rigged.glb', import.meta.url));
const file = await readFile(path);
assert.equal(file.readUInt32LE(0), 0x46546c67);
assert.equal(file.readUInt32LE(4), 2);
assert.equal(file.readUInt32LE(8), file.length);
const jsonSize = file.readUInt32LE(12);
const original = JSON.parse(file.toString('utf8', 20, 20 + jsonSize));
assert.equal(original.meshes.length, 16);
assert.equal(original.skins.length, 1);
assert.equal(original.skins[0].joints.length, 19);
assert.deepEqual(original.animations.map(a => a.name), ['Rig_Test']);
assert.ok(original.images.length > 0 && original.images.every(i => i.bufferView !== undefined));
const parent = new Map();
original.nodes.forEach((n, i) => n.children?.forEach(c => { assert.ok(!parent.has(c)); parent.set(c, i); }));
const hierarchy = { Root: null, Hips: 'Root', Spine: 'Hips', Neck: 'Spine', Head: 'Neck' };
for (const side of ['Left', 'Right']) Object.assign(hierarchy, {
  [`${side}Shoulder`]: 'Spine', [`${side}UpperArm`]: `${side}Shoulder`,
  [`${side}LowerArm`]: `${side}UpperArm`, [`${side}Hand`]: `${side}LowerArm`,
  [`${side}UpperLeg`]: 'Hips', [`${side}LowerLeg`]: `${side}UpperLeg`, [`${side}Foot`]: `${side}LowerLeg`,
});
for (const [name, expected] of Object.entries(hierarchy)) {
  const i = original.nodes.findIndex(n => n.name === name); assert.ok(i >= 0);
  if (expected) assert.equal(original.nodes[parent.get(i)].name, expected);
}
const jointSet = new Set(original.skins[0].joints);
assert.ok([...jointSet].every(i => Object.hasOwn(hierarchy, original.nodes[i].name)));
const skinnedNodes = original.nodes.filter(n => n.skin !== undefined);
assert.equal(skinnedNodes.length, 7);
for (const node of skinnedNodes) for (const primitive of original.meshes[node.mesh].primitives) {
  assert.ok(primitive.attributes.JOINTS_0 !== undefined);
  assert.ok(primitive.attributes.WEIGHTS_0 !== undefined);
}
const data = structuredClone(original);
delete data.materials; delete data.images; delete data.textures;
for (const m of data.meshes) for (const p of m.primitives) delete p.material;
const bytes = Buffer.from(JSON.stringify(data)); const padded = Math.ceil(bytes.length / 4) * 4;
const binSize = file.readUInt32LE(20 + jsonSize); const binStart = 28 + jsonSize;
const buffer = Buffer.alloc(28 + padded + binSize);
buffer.writeUInt32LE(0x46546c67, 0); buffer.writeUInt32LE(2, 4); buffer.writeUInt32LE(buffer.length, 8);
buffer.writeUInt32LE(padded, 12); buffer.writeUInt32LE(0x4e4f534a, 16);
buffer.fill(0x20, 20, 20 + padded); bytes.copy(buffer, 20);
buffer.writeUInt32LE(binSize, 20 + padded); buffer.writeUInt32LE(0x004e4942, 24 + padded);
file.copy(buffer, 28 + padded, binStart, binStart + binSize);
const gltf = await new GLTFLoader().parseAsync(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength), '');
const meshes = []; gltf.scene.traverse(o => { if (o.isMesh) meshes.push(o); });
const skins = meshes.filter(o => o.isSkinnedMesh);
for (const m of skins) {
  const w = m.geometry.getAttribute('skinWeight'); const joints = m.geometry.getAttribute('skinIndex');
  for (let i = 0; i < w.count; i++) {
    assert.ok(Math.abs(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i) - 1) < 1e-5);
    for (let c = 0; c < 4; c++) assert.ok(joints.getComponent(i, c) < 19);
  }
}
const nodes = new Map();
for (const name of ['Character_Body', 'Character_Head', 'Left_UpperArm', 'Right_UpperArm', 'Left_UpperLeg', 'Right_UpperLeg', 'Left_Foot', 'Right_Foot']) {
  const index = original.nodes.findIndex(n => n.name === name);
  nodes.set(name, await gltf.parser.getDependency('node', index));
}
function positions(node) {
  const all = [];
  node.traverse(o => { if (o.isMesh) {
    for (let i = 0; i < o.geometry.getAttribute('position').count; i++) all.push(o.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(o.matrixWorld));
  } });
  return all;
}
const mixer = new THREE.AnimationMixer(gltf.scene);
mixer.clipAction(gltf.animations[0]).play();
mixer.setTime(0); gltf.scene.updateMatrixWorld(true);
const rest = new Map([...nodes].map(([n, o]) => [n, positions(o)]));
function movement(name) { return Math.max(...positions(nodes.get(name)).map((p, i) => p.distanceTo(rest.get(name)[i]))); }
const results = [];
for (const [index, name] of ['Spine', 'Head', 'LeftArm', 'RightArm', 'Knees', 'Feet', 'Hierarchy'].entries()) {
  mixer.setTime((index * 48 + 12) / 24); gltf.scene.updateMatrixWorld(true);
  const changes = Object.fromEntries([...nodes.keys()].map(n => [n, movement(n)]));
  if (name === 'Head') { assert.ok(changes.Character_Head > .02); assert.ok(changes.Character_Body < 1e-5); }
  if (name === 'LeftArm') { assert.ok(changes.Left_UpperArm > .15); assert.ok(changes.Character_Body < 1e-5); assert.ok(changes.Right_UpperArm < 1e-5); }
  if (name === 'RightArm') { assert.ok(changes.Right_UpperArm > .15); assert.ok(changes.Left_UpperArm < 1e-5); }
  if (name === 'Knees') { assert.ok(changes.Left_UpperLeg > .02); assert.ok(changes.Right_UpperLeg > .02); }
  if (name === 'Feet') { assert.ok(changes.Left_Foot > .01); assert.ok(changes.Right_Foot > .01); }
  results.push({ name, changes });
}
// Future multi-agent characters must clone their skeletons independently.
const copied = clone(gltf.scene); const copiedSkins = [];
copied.traverse(o => { if (o.isSkinnedMesh) copiedSkins.push(o); });
assert.equal(copiedSkins.length, skins.length);
assert.notEqual(copiedSkins[0].skeleton.bones[0], skins[0].skeleton.bones[0]);
const report = { passed: true, meshes: original.meshes.length, bones: 19, skinnedNodes: 7, rigidNodes: 9, embeddedImages: original.images.length, animation: 'Rig_Test', animationDuration: gltf.animations[0].duration, hierarchyValidated: true, weightsNormalized: true, independentSkeletonClone: true, textureRenderingTested: false, poses: results };
await writeFile(new URL('./glb_validation.json', import.meta.url), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
