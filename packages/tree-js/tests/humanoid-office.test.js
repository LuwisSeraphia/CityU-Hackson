import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RiggedAgent } from '../src/world/RiggedAgent.js';

async function loadHumanoid() {
  const file = await readFile(new URL('../assets/models/liukanshan-wave.glb', import.meta.url));
  const jsonSize = file.readUInt32LE(12);
  const data = JSON.parse(file.toString('utf8', 20, 20 + jsonSize));
  assert.equal(data.skins[0].joints.length, 19);
  assert.deepEqual(data.animations.map(a => a.name), ['Wave']);
  // Keep actual mesh, skin and animation bytes; omit browser-only image decoding.
  delete data.images; delete data.textures; delete data.materials;
  for (const mesh of data.meshes) for (const p of mesh.primitives) delete p.material;
  const json = Buffer.from(JSON.stringify(data));
  const padded = Math.ceil(json.length / 4) * 4;
  const size = file.readUInt32LE(20 + jsonSize);
  const result = Buffer.alloc(28 + padded + size);
  result.writeUInt32LE(0x46546c67, 0); result.writeUInt32LE(2, 4); result.writeUInt32LE(result.length, 8);
  result.writeUInt32LE(padded, 12); result.writeUInt32LE(0x4e4f534a, 16);
  result.fill(0x20, 20, 20 + padded); json.copy(result, 20);
  result.writeUInt32LE(size, 20 + padded); result.writeUInt32LE(0x004e4942, 24 + padded);
  file.copy(result, 28 + padded, 28 + jsonSize, 28 + jsonSize + size);
  return new GLTFLoader().parseAsync(result.buffer.slice(result.byteOffset, result.byteOffset + result.byteLength), '');
}

test('new office humanoid supports independent waving, nodding, pose handles and book attachment', async () => {
  const gltf = await loadHumanoid();
  const make = id => new RiggedAgent({ id, name: id, position: [0, 0, 0], color: '#15b9c4', state: 'idle' }, () => {}, gltf);
  const first = make('browser'), second = make('computer');
  for (const key of ['upperarml', 'upperarmr', 'forearml', 'handl', 'thighl', 'thighr', 'shinr', 'footl']) {
    assert.ok(first.bones.has(key), `missing office bone handle: ${key}`);
  }
  assert.notEqual(first.bones.get('handl').object, second.bones.get('handl').object);
  const hand = first.bones.get('handl').object;
  first.group.updateMatrixWorld(true);
  const rest = hand.getWorldPosition(new THREE.Vector3());
  const secondHead = second.bones.get('head').object.quaternion.clone();
  const secondHand = second.bones.get('handl').object.quaternion.clone();
  assert.equal(first.playGesture('Wave'), true);
  first.update(1.1); first.group.updateMatrixWorld(true);
  assert.ok(hand.getWorldPosition(new THREE.Vector3()).distanceTo(rest) > .4, 'Wave must lift the complete hand');
  assert.ok(second.bones.get('handl').object.quaternion.angleTo(secondHand) < 1e-6);
  first.stopGesture();
  const head = first.bones.get('head').object;
  const headRest = head.quaternion.clone();
  assert.equal(first.playGesture('Nod'), true);
  first.update(.35);
  assert.ok(head.quaternion.angleTo(headRest) > .08, 'office-generated Nod must rotate the new Head bone');
  assert.ok(second.bones.get('head').object.quaternion.angleTo(secondHead) < 1e-6);
  first.stopGesture(); first.transition = null; first.restoreBones();
  first.arms[1].rotation.set(-.3, 0, .1);
  first.legs[0].rotation.set(.2, 0, 0);
  first.applyPoseHandles();
  assert.ok(first.bones.get('upperarml').object.quaternion.angleTo(first.bones.get('upperarml').rotation) > .2);
  assert.ok(first.bones.get('thighr').object.quaternion.angleTo(first.bones.get('thighr').rotation) > .15);
  first.book.visible = true;
  first.update(.01); first.group.updateMatrixWorld(true);
  const expected = first.rig.worldToLocal(hand.getWorldPosition(new THREE.Vector3())).add(new THREE.Vector3(.07, -.06, .015));
  assert.ok(first.book.position.distanceTo(expected) < 1e-5);
  first.dispose(); second.dispose();
});
