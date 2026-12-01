import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RiggedAgent, BookTrip, Desk, LibraryWall, IdleWalkController } from '../src/index.js';

test('exported Liu Kanshan GLB has normalized skin weights and a wave that deforms the arm', async () => {
  const file = await readFile(new URL('../assets/models/liukanshan-rigged.glb', import.meta.url));
  assert.equal(file.readUInt32LE(0), 0x46546c67);
  const jsonSize = file.readUInt32LE(12);
  const data = JSON.parse(file.toString('utf8', 20, 20 + jsonSize));
  const binaryStart = 20 + jsonSize + 8;
  const binarySize = file.readUInt32LE(20 + jsonSize);
  assert.equal(data.skins.length, 1);
  assert.equal(data.skins[0].joints.length, 17);
  assert.deepEqual(data.animations.map(clip => clip.name).sort(), ['Nod', 'Wave']);
  const armMaterial = data.materials.find(material => material.name === 'LiuKanshan Arm Matte Black');
  assert.ok(armMaterial, 'arms need an independent black material');
  assert.ok(armMaterial.pbrMetallicRoughness.baseColorFactor.slice(0, 3).every(value => value < .03));
  assert.ok(!armMaterial.pbrMetallicRoughness.baseColorTexture, 'arm color must not inherit white body texture');
  assert.ok(!armMaterial.normalTexture, 'baked rest-pose normals must not distort arm shading');
  const armMaterialIndex = data.materials.indexOf(armMaterial);
  const armPrimitives = new Set(data.meshes[0].primitives.flatMap((p, i) => p.material === armMaterialIndex ? [i] : []));
  // Test the actual exported skin/animation with Three.js in Node. Only textures
  // are omitted, since image decoding requires a browser; geometry is unchanged.
  delete data.images; delete data.textures; delete data.materials;
  for (const mesh of data.meshes) for (const primitive of mesh.primitives) delete primitive.material;
  const json = Buffer.from(JSON.stringify(data));
  const paddedSize = Math.ceil(json.length / 4) * 4;
  const binary = Buffer.alloc(12 + 8 + paddedSize + 8 + binarySize);
  binary.writeUInt32LE(0x46546c67, 0); binary.writeUInt32LE(2, 4); binary.writeUInt32LE(binary.length, 8);
  binary.writeUInt32LE(paddedSize, 12); binary.writeUInt32LE(0x4e4f534a, 16);
  binary.fill(0x20, 20, 20 + paddedSize); json.copy(binary, 20);
  binary.writeUInt32LE(binarySize, 20 + paddedSize); binary.writeUInt32LE(0x004e4942, 24 + paddedSize);
  file.copy(binary, 28 + paddedSize, binaryStart, binaryStart + binarySize);
  const gltf = await new GLTFLoader().parseAsync(binary.buffer.slice(binary.byteOffset, binary.byteOffset + binary.byteLength), '');
  const meshes = [];
  gltf.scene.traverse(object => { if (object.isSkinnedMesh) meshes.push(object); });
  assert.equal(meshes.length, 3);
  gltf.scene.updateMatrixWorld(true);
  for (const name of ['upper_arm.L', 'upper_arm.R']) {
    const nodeIndex = data.nodes.findIndex(node => node.name === name);
    const shoulder = await gltf.parser.getDependency('node', nodeIndex);
    assert.ok(Math.abs(shoulder.getWorldPosition(new THREE.Vector3()).y - .61) < 1e-5, 'shoulder must be lowered to .61');
  }
  for (const mesh of meshes) {
    const weights = mesh.geometry.attributes.skinWeight;
    for (let i = 0; i < weights.count; i++) {
      const sum = weights.getX(i) + weights.getY(i) + weights.getZ(i) + weights.getW(i);
      assert.ok(Math.abs(sum - 1) < 1e-5, `vertex ${i} weights sum to ${sum}`);
    }
  }
  const mixer = new THREE.AnimationMixer(gltf.scene);
  mixer.clipAction(gltf.animations.find(clip => clip.name === 'Wave')).play();
  mixer.setTime(1 / 24);
  gltf.scene.updateMatrixWorld(true);
  const restByMesh = meshes.map(mesh => Array.from({ length: mesh.geometry.attributes.position.count }, (_, i) => mesh.getVertexPosition(i, new THREE.Vector3())));
  mixer.setTime(1);
  gltf.scene.updateMatrixWorld(true);
  let maxMovement = 0, bellyMovement = 0, bellyCount = 0, torsoMovement = 0;
  for (const [meshIndex, mesh] of meshes.entries()) {
    const rest = restByMesh[meshIndex];
    for (let i = 0; i < rest.length; i++) {
      const movement = rest[i].distanceTo(mesh.getVertexPosition(i, new THREE.Vector3()));
      maxMovement = Math.max(maxMovement, movement);
      const p = rest[i];
      const primitive = gltf.parser.associations.get(mesh)?.primitives;
      if (!armPrimitives.has(primitive) && p.y > .30 && p.y < .60) torsoMovement = Math.max(torsoMovement, movement);
      if (Math.abs(p.x) < .12 && p.y > .42 && p.y < .58 && p.z > .10) {
        bellyCount++; bellyMovement = Math.max(bellyMovement, movement);
      }
    }
  }
  assert.ok(maxMovement > .25, `arm movement too small: ${maxMovement}`);
  assert.ok(bellyCount > 0, 'must sample belly vertices');
  assert.ok(bellyMovement < .005, `belly pulled by arm: ${bellyMovement}`);
  assert.ok(torsoMovement < .005, `wave pulls white side of torso: ${torsoMovement}`);
  assert.ok(gltf.animations.find(clip => clip.name === 'Wave').duration >= 3);
  mixer.stopAllAction();
  const headIndex = data.nodes.findIndex(node => node.name === 'head');
  const head = await gltf.parser.getDependency('node', headIndex);
  mixer.clipAction(gltf.animations.find(clip => clip.name === 'Nod')).play();
  mixer.setTime(1 / 24); gltf.scene.updateMatrixWorld(true);
  const headRest = head.getWorldQuaternion(new THREE.Quaternion());
  mixer.setTime(10 / 24); gltf.scene.updateMatrixWorld(true);
  assert.ok(headRest.angleTo(head.getWorldQuaternion(new THREE.Quaternion())) > .08, 'nod must rotate the head');
  for (const [meshIndex, mesh] of meshes.entries()) {
    for (let i = 0; i < restByMesh[meshIndex].length; i++) {
      const p = restByMesh[meshIndex][i];
      if (p.y < .60) assert.ok(p.distanceTo(mesh.getVertexPosition(i, new THREE.Vector3())) < .005, 'nod must leave arms and lower body at rest');
    }
  }
  mixer.stopAllAction(); mixer.uncacheRoot(gltf.scene);
  const definition = { id: 'browser', name: 'Browser', position: [0, 0, 0], color: '#15b9c4', state: 'idle' };
  const first = new RiggedAgent(definition, () => {}, gltf);
  const second = new RiggedAgent({ ...definition, id: 'file' }, () => {}, gltf);
  const secondHead = second.bones.get('head').object;
  const secondHeadRest = secondHead.quaternion.clone();
  assert.notEqual(first.bones.get('head').object, secondHead, 'characters must clone their bones');
  assert.notEqual(first.skinMeshes[0].skeleton, second.skinMeshes[0].skeleton);
  assert.equal(first.playGesture('Nod', { facingYaw: 1 }), true);
  first.update(10 / 24);
  assert.ok(first.bones.get('head').object.quaternion.angleTo(secondHeadRest) > .08);
  assert.ok(secondHead.quaternion.angleTo(secondHeadRest) < 1e-6, 'one character nodding must not animate another');
  first.update(3);
  assert.equal(first.gesture, null);
  assert.equal(first.group.rotation.y, Math.PI, 'gesture returns to desk orientation');
  first.playGesture('Wave'); first.setState('working');
  assert.equal(first.gesture, null, 'task state interrupts manual gesture');
  const home = first.homePosition.clone(); let tripsCompleted = 0;
  first.playGesture('Nod');
  first.trip = new BookTrip(first, new THREE.Vector3(4, 0, -2.7), () => tripsCompleted++);
  assert.equal(first.playGesture('Wave'), false, 'cannot gesture during a book trip');
  let sawBook = false;
  for (let frame = 0; frame < 1800; frame++) {
    first.update(1 / 60); sawBook ||= first.book.visible;
  }
  assert.equal(first.trip, null);
  assert.equal(tripsCompleted, 1);
  assert.ok(sawBook, 'rigged character still carries a book');
  assert.ok(first.group.position.distanceTo(home) < 1e-6);
  assert.equal(first.state, 'working');
  assert.equal(first.book.visible, false);
  assert.equal(first.playGesture('Nod'), true, 'can nod again after returning home');
  const env = new THREE.Scene();
  const stationPositions = [[-1.85, 0, -2.35], [1.85, 0, -.75], [-.85, 0, 2.25]];
  const desks = stationPositions.map(position => {
    const desk = new Desk('#15b9c4'); desk.position.set(...position); env.add(desk); return desk;
  });
  const shelf = new LibraryWall(); env.add(shelf);
  const solidMeshes = [];
  for (const object of [...desks, shelf]) object.traverse(child => { if (child.isMesh) solidMeshes.push(child); });
  const deskActors = stationPositions.map((position, i) => {
    const actor = new RiggedAgent({ ...definition, id: ['browser','computer','file'][i], position }, () => {}, gltf);
    actor.setWorkstation(desks[i]); actor.selected = true; env.add(actor.group); return actor;
  });
  const assertClear = (actor, label) => {
    env.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(actor.model);
    for (const solid of solidMeshes) {
      const collider = new THREE.Box3().setFromObject(solid).expandByScalar(-.012);
      assert.ok(!bounds.intersectsBox(collider), `${label}: overlaps ${solid.geometry.type} at ${solid.getWorldPosition(new THREE.Vector3()).toArray()}`);
    }
  };
  for (const [index, actor] of deskActors.entries()) {
    const homeYaw = actor.group.rotation.y;
    assert.equal(actor.playGesture('Nod', { facingYaw: .6 }), true);
    for (let frame = 0; frame < 150; frame++) {
      actor.update(1/60);
      assert.equal(actor.group.rotation.y, homeYaw, 'seated nod must not turn body through furniture');
    }
    const chairHome = desks[index].chair.position.clone();
    actor.playGesture('Wave', { facingYaw: .6 });
    const walker = new IdleWalkController(new Map([[actor.id, actor]]), () => 0);
    walker.wait = 0; actor.selected = false; walker.update(1);
    assert.equal(actor.trip, null, 'idle walk must not interrupt a staged gesture');
    const gesturePosition = actor.group.position.clone();
    for (let frame = 0; frame < 300 && actor.gesture; frame++) {
      actor.update(1/60);
      assert.ok(actor.group.position.distanceTo(gesturePosition) < 1e-6, 'wave must stay in place');
      assert.ok(desks[index].chair.position.distanceTo(chairHome) < 1e-6, 'wave must not move the chair');
    }
    assert.equal(actor.gesture, null);
    assert.ok(actor.group.position.distanceTo(actor.homePosition) < 1e-6);
    actor.trip = new BookTrip(actor, new THREE.Vector3(4, 0, 4.5), null, { kind: 'wander' });
    actor.update(.2);
    const wanderPosition = actor.group.position.clone();
    assert.equal(actor.playGesture('Wave'), true, 'can wave during a free walk');
    actor.update(.5);
    assert.ok(actor.group.position.distanceTo(wanderPosition) < 1e-6, 'pause free walk at current position');
    actor.update(3);
    assert.equal(actor.gesture, null);
    assert.ok(actor.group.position.distanceTo(wanderPosition) < 1e-6, 'no return-to-seat choreography');
    actor.update(.2);
    assert.ok(actor.group.position.distanceTo(wanderPosition) > .01, 'resume free walk after waving');
    actor.trip.finish(false);
    let retrieved = 0, carrying = false;
    assert.equal(actor.startRetrieval(shelf.destination, () => retrieved++, { pickupYaw: shelf.pickupYaw }), true);
    for (let frame = 0; frame < 4000 && (actor.gesture || actor.trip); frame++) {
      actor.update(1/60);
      if (actor.book.visible) {
        carrying = true;
        assert.ok(actor.book.position.x > .45, 'book must be outside the white belly, beside the hand');
      }
      if (actor.trip && actor.trip.phase !== 'pickup' && frame % 45 === 0) assertClear(actor, `station ${index} book trip`);
    }
    assert.equal(retrieved, 1, 'retrieval callback waits until seated again');
    assert.ok(carrying); assert.equal(actor.gesture, null); assert.equal(actor.trip, null);
    assert.ok(actor.group.position.distanceTo(actor.homePosition) < 1e-6);
    assert.ok(desks[index].chair.position.distanceTo(chairHome) < 1e-6);
    actor.dispose(); env.remove(actor.group);
  }
  first.dispose(); second.dispose();
  for (const mesh of meshes) { mesh.geometry.dispose(); mesh.material.dispose(); }
});
