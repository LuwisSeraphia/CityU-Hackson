import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { Agent } from './Agent.js';
import { BookTrip } from './BookTrip.js';
import { walkingRoute } from './WalkingRoute.js';

const humanoidBoneKeys = {
  hips: 'pelvis',
  leftupperarm: 'upperarml', rightupperarm: 'upperarmr',
  leftlowerarm: 'forearml', rightlowerarm: 'forearmr',
  lefthand: 'handl', righthand: 'handr',
  leftupperleg: 'thighl', rightupperleg: 'thighr',
  leftlowerleg: 'shinl', rightlowerleg: 'shinr',
  leftfoot: 'footl', rightfoot: 'footr',
};
const boneKey = name => {
  const key = name.replace(/[._]/g, '').toLowerCase();
  return humanoidBoneKeys[key] || key;
};
const ease = t => { t = THREE.MathUtils.clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const turn = (from, to, t) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * t;
const stageTimes = { chairOut: .35, stepBack: .55, stepAside: .7, turnOut: .3, turnHome: .3, returnAside: .7, returnHome: .55, chairIn: .35 };

/** GLB-backed Agent with the same state, picking and BookTrip contract. */
export class RiggedAgent extends Agent {
  constructor(definition, onCelebrationEnd, gltf, { height = 1.65, seatedFootHeight = .42 } = {}) {
    super(definition, onCelebrationEnd);
    // Keep the existing selection ring/book, replace only the procedural body.
    const removedMaterials = new Set();
    for (const child of [...this.rig.children]) {
      if (child === this.book) continue;
      child.traverse(object => {
        object.geometry?.dispose();
        for (const surface of object.material ? (Array.isArray(object.material) ? object.material : [object.material]) : []) removedMaterials.add(surface);
      });
      child.removeFromParent();
    }
    removedMaterials.forEach(surface => surface.dispose());
    this.model = clone(gltf.scene);
    this.model.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(this.model);
    const scale = height / Math.max(bounds.max.y - bounds.min.y, .001);
    this.model.scale.multiplyScalar(scale);
    this.model.position.y -= bounds.min.y * scale;
    this.model.position.y += seatedFootHeight;
    this.seatedFootHeight = seatedFootHeight;
    this.walkHeightCorrection = seatedFootHeight - .2;
    const accessoryScale = height / 2.3;
    this.book.scale.setScalar(accessoryScale);
    this.book.position.multiplyScalar(accessoryScale);
    this.book.position.y += seatedFootHeight - .2 * accessoryScale;
    this.labelAnchor.y = height + seatedFootHeight + .2;
    this.model.updateMatrixWorld(true);
    this.bones = new Map();
    this.skinMeshes = [];
    this.model.traverse(object => {
      if (object.isBone) this.bones.set(boneKey(object.name), {
        object, position: object.position.clone(), rotation: object.quaternion.clone(),
        scale: object.scale.clone(), worldRotation: object.getWorldQuaternion(new THREE.Quaternion()),
      });
      if (object.isMesh) { object.castShadow = true; object.receiveShadow = true; }
      if (object.isSkinnedMesh) { object.frustumCulled = false; this.skinMeshes.push(object); }
    });
    this.rig.add(this.model);
    this.eyes = [];
    // Pose handles are separate from imported bones: BookTrip writes neutral
    // Euler angles, while glTF bones may have non-identity bind rotations.
    this.head = new THREE.Object3D();
    this.arms = [new THREE.Object3D(), new THREE.Object3D()];
    this.legs = [new THREE.Object3D(), new THREE.Object3D()];
    this.clips = new Map(gltf.animations.map(clip => [clip.name, clip]));
    // The new humanoid includes Wave. Preserve the office's click-to-nod
    // behavior with a head-only clip in this skeleton's bind coordinates.
    const headBone = this.bones.get('head');
    if (!this.clips.has('Nod') && headBone) {
      const axis = new THREE.Vector3(1, 0, 0).applyQuaternion(headBone.worldRotation.clone().invert());
      const values = [0, .10, 0, .10, 0, 0].flatMap(angle =>
        headBone.rotation.clone().multiply(new THREE.Quaternion().setFromAxisAngle(axis, angle)).toArray());
      this.clips.set('Nod', new THREE.AnimationClip('Nod', 1.7, [
        new THREE.QuaternionKeyframeTrack(`${headBone.object.name}.quaternion`, [0, .35, .65, 1, 1.35, 1.7], values),
      ]));
    }
    this.mixer = new THREE.AnimationMixer(this.model);
    this.gesture = null;
    this.completionSent = false;
  }

  restoreBones() {
    for (const bone of this.bones.values()) {
      bone.object.position.copy(bone.position);
      bone.object.quaternion.copy(bone.rotation);
      bone.object.scale.copy(bone.scale);
    }
  }

  rotateBone(name, rotation) {
    const bone = this.bones.get(boneKey(name));
    if (!bone) return;
    const offset = new THREE.Quaternion().setFromEuler(rotation);
    offset.premultiply(bone.worldRotation.clone().invert()).multiply(bone.worldRotation);
    bone.object.quaternion.copy(bone.rotation).multiply(offset);
  }

  setWorkstation(desk) {
    this.workstation = desk;
    this.chairHome = desk.chair.position.clone();
  }

  capturePose() { return new Map([...this.bones].map(([key, bone]) => [key, bone.object.quaternion.clone()])); }

  blendPose(delta) {
    if (!this.transition) return;
    this.transition.time += delta;
    const t = ease(this.transition.time / .18);
    for (const [key, from] of this.transition.from) {
      const target = this.bones.get(key).object.quaternion;
      target.copy(from.clone().slerp(target, t));
    }
    if (t >= 1) this.transition = null;
  }

  stopGesture() {
    if (!this.gesture) return;
    const finishedName = this.gesture.name;
    const from = this.capturePose();
    this.mixer.stopAllAction();
    this.group.rotation.y = this.gesture.returnYaw;
    if (this.gesture.staged) {
      this.group.position.copy(this.gesture.home);
      this.workstation.chair.position.copy(this.chairHome);
    }
    this.rig.position.y = this.trip?.kind === 'wander' ? -this.seatedFootHeight : 0; this.rig.rotation.x = 0;
    this.gesture = null;
    this.restoreBones();
    this.transition = { from, time: 0 };
    this.onGestureComplete?.(finishedName);
  }

  startClip(name) {
    const action = this.mixer.clipAction(this.clips.get(name));
    action.reset().setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();
  }

  startStagedGesture(name, facingYaw, retrieval = null) {
    const home = this.homePosition.clone();
    const back = home.clone().add(new THREE.Vector3(0, 0, .7));
    const sign = home.x < -1.5 && home.z < 0 ? -1 : 1;
    const clear = back.clone().add(new THREE.Vector3(sign * 2, 0, 0));
    this.gesture = { name, staged: true, home, back, clear, returnYaw: this.group.rotation.y,
      facingYaw, phase: 'chairOut', phaseTime: 0, retrieval, cancelled: false };
  }

  playGesture(name, { facingYaw = this.group.rotation.y } = {}) {
    if (!this.clips.has(name) || (this.trip && this.trip.kind !== 'wander')) return false;
    if (this.gesture?.staged) {
      this.nextGesture = { name, facingYaw };
      this.gesture.cancelled = true;
      return true;
    }
    const from = this.capturePose();
    this.stopGesture(); this.restoreBones();
    this.transition = { from, time: 0 };
    // Nod/wave where the character is. A wander pauses here and resumes after
    // the gesture; neither the character nor the chair is sent back home.
    this.gesture = { name, elapsed: 0, duration: this.clips.get(name).duration, returnYaw: this.group.rotation.y };
    this.startClip(name);
    return true;
  }

  startRetrieval(destination, onDone, options) {
    if (this.trip || this.gesture || !this.workstation) return false;
    if (this.canUseAisle && !this.canUseAisle()) return false;
    this.transition = { from: this.capturePose(), time: 0 };
    // Keep the long nose clear of the shelf face while picking up a book.
    const target = destination.clone(); target.x -= .18;
    this.startStagedGesture('Retrieve', this.group.rotation.y, { destination: target, onDone, options });
    return true;
  }

  setState(state) {
    if (this.state === state) return;
    if (this.gesture?.staged) {
      this.state = state; this.stateTime = 0; this.completionSent = false;
      // Finish the safe return route rather than teleporting through furniture.
      if (this.gesture.phase !== 'trip') this.gesture.cancelled = true;
      return;
    }
    this.stopGesture();
    super.setState(state);
    this.completionSent = false;
    this.transition = { from: this.capturePose(), time: 0 };
    if (state === 'completed' && !this.trip) this.playGesture('Wave');
  }

  enterStage(phase) {
    this.gesture.phase = phase; this.gesture.phaseTime = 0;
  }

  updateStagedGesture(delta) {
    const g = this.gesture;
    g.phaseTime += delta;
    const t = ease(g.phaseTime / (stageTimes[g.phase] || 1));
    this.rig.rotation.x = 0;
    this.rig.position.y = -this.seatedFootHeight;
    this.head.rotation.set(0, 0, 0);
    this.arms[0].rotation.set(.02, 0, -.10); this.arms[1].rotation.set(.02, 0, .10);
    this.legs.forEach(leg => leg.rotation.set(0, 0, 0));
    this.restoreBones();
    if (g.phase === 'chairOut') {
      this.rig.position.y = 0;
      this.workstation.chair.position.z = this.chairHome.z + 1.8 * t;
    } else if (g.phase === 'stepBack') {
      this.group.position.lerpVectors(g.home, g.back, t);
      this.rig.position.y = -this.seatedFootHeight * t;
    } else if (g.phase === 'stepAside') this.group.position.lerpVectors(g.back, g.clear, t);
    else if (g.phase === 'turnOut') this.group.rotation.y = turn(g.returnYaw, g.facingYaw, t);
    else if (g.phase === 'action') {
      this.mixer.update(delta);
      if (g.cancelled || g.phaseTime >= this.clips.get(g.name).duration) {
        this.mixer.stopAllAction(); this.enterStage('turnHome');
      }
      return;
    } else if (g.phase === 'turnHome') this.group.rotation.y = turn(g.facingYaw, g.returnYaw, t);
    else if (g.phase === 'returnAside') this.group.position.lerpVectors(g.clear, g.back, t);
    else if (g.phase === 'returnHome') {
      this.group.position.lerpVectors(g.back, g.home, t);
      this.rig.position.y = -this.seatedFootHeight * (1 - t);
    } else if (g.phase === 'chairIn') {
      this.rig.position.y = 0;
      this.workstation.chair.position.z = this.chairHome.z + 1.8 * (1 - t);
    }
    if (['stepAside', 'returnAside'].includes(g.phase)) {
      this.legs[0].rotation.x = Math.sin(this.elapsed * 8) * .13;
      this.legs[1].rotation.x = -this.legs[0].rotation.x;
    }
    this.applyPoseHandles();
    if (g.phaseTime < (stageTimes[g.phase] || Infinity)) return;
    const next = { chairOut: 'stepBack', stepBack: 'stepAside', stepAside: 'turnOut', turnHome: 'returnAside', returnAside: 'returnHome', returnHome: 'chairIn' }[g.phase];
    if (next) { this.enterStage(next); return; }
    if (g.phase === 'turnOut') {
      if (g.cancelled) { this.enterStage('turnHome'); return; }
      if (g.retrieval) {
        const savedHome = this.homePosition;
        this.homePosition = g.clear;
        const waypoints = walkingRoute(g.clear, g.retrieval.destination);
        waypoints.forEach(point => { if (point.z >= 4 && point.z < 4.45) point.z = 4.45; });
        this.trip = new BookTrip(this, g.retrieval.destination, () => this.enterStage('turnHome'), { ...g.retrieval.options, waypoints });
        this.homePosition = savedHome;
        this.enterStage('trip');
      } else { this.startClip(g.name); this.enterStage('action'); }
      return;
    }
    if (g.phase === 'chairIn') {
      const onDone = !g.cancelled && g.retrieval?.onDone;
      const nextGesture = this.nextGesture; this.nextGesture = null;
      this.stopGesture();
      onDone?.();
      if (nextGesture) this.playGesture(nextGesture.name, nextGesture);
    }
  }

  applyPoseHandles() {
    this.head.rotation.x = THREE.MathUtils.clamp(this.head.rotation.x, -.10, .12);
    this.head.rotation.y = THREE.MathUtils.clamp(this.head.rotation.y, -.12, .12);
    this.arms.forEach((arm, index) => {
      arm.rotation.x = THREE.MathUtils.clamp(arm.rotation.x, -.65, .08);
      arm.rotation.z = index ? Math.max(.09, Math.min(.16, arm.rotation.z)) : Math.min(-.09, Math.max(-.16, arm.rotation.z));
    });
    this.legs.forEach(leg => { leg.rotation.x = THREE.MathUtils.clamp(leg.rotation.x, -.22, .22); });
    this.rotateBone('head', this.head.rotation);
    this.rotateBone('upper_arm.R', this.arms[0].rotation);
    this.rotateBone('upper_arm.L', this.arms[1].rotation);
    this.rotateBone('thigh.R', this.legs[0].rotation);
    this.rotateBone('thigh.L', this.legs[1].rotation);
  }

  update(delta) {
    this.elapsed += delta;
    this.stateTime += delta;
    if (this.trip && (!this.gesture || this.gesture.staged)) {
      if (!this.gesture?.staged) this.stopGesture();
      this.restoreBones();
      this.trip.update(delta);
      // At the desk the smaller body rests on the chair; when walking, bring
      // its feet back to the floor instead of preserving the seated offset.
      if (this.trip) this.rig.position.y -= this.walkHeightCorrection;
      else if (this.gesture?.staged) this.rig.position.y = -this.seatedFootHeight;
      this.applyPoseHandles();
    } else if (this.gesture?.staged) {
      this.updateStagedGesture(delta);
    } else if (this.gesture) {
      this.rig.position.y = this.trip?.kind === 'wander' ? -this.seatedFootHeight : 0; this.rig.rotation.x = 0;
      this.gesture.elapsed += delta;
      this.mixer.update(delta);
      if (this.gesture.elapsed >= this.gesture.duration) this.stopGesture();
    } else {
      this.restoreBones();
      const t = this.elapsed + this.phase;
      const pose = { ...this.playIdleAnimation(t), y: Math.sin(t * 1.7) * .004, tilt: 0,
        headX: this.state === 'working' ? .025 : this.state === 'thinking' ? -.025 : 0,
        headY: Math.sin(t * .5) * .035,
        left: this.state === 'working' ? -.20 + Math.sin(t * 8) * .025 : .02,
        right: this.state === 'working' ? -.20 - Math.sin(t * 8) * .025 : .02,
        leftZ: -.10, rightZ: .10 };
      const blend = 1 - Math.exp(-delta * 9);
      for (const key of Object.keys(this.pose)) this.pose[key] = THREE.MathUtils.lerp(this.pose[key], pose[key], blend);
      this.rig.position.y = this.pose.y; this.rig.rotation.x = this.pose.tilt;
      this.head.rotation.set(this.pose.headX, this.pose.headY, 0);
      this.arms[0].rotation.set(this.pose.left, 0, this.pose.leftZ);
      this.arms[1].rotation.set(this.pose.right, 0, this.pose.rightZ);
      this.legs.forEach(leg => leg.rotation.set(0, 0, 0));
      this.applyPoseHandles();
    }
    this.blendPose(delta);
    if (this.book.visible) {
      this.group.updateWorldMatrix(true, true);
      const hand = this.bones.get('handl')?.object;
      if (hand) {
        this.book.position.copy(this.rig.worldToLocal(hand.getWorldPosition(new THREE.Vector3()))).add(new THREE.Vector3(.07, -.06, .015));
        this.book.rotation.y = Math.PI / 2;
      }
    }
    this.ringMaterial.opacity = THREE.MathUtils.lerp(this.ringMaterial.opacity, this.selected ? .65 : this.highlighted ? .32 : 0, 1 - Math.exp(-delta * 9));
    // Animated vertices need fresh picking bounds after a gesture or leg swing.
    for (const mesh of this.skinMeshes) { mesh.boundingSphere = null; mesh.boundingBox = null; }
    if (this.state === 'completed' && !this.gesture && !this.trip && !this.completionSent && this.stateTime >= (this.clips.get('Wave')?.duration ?? 1.85)) {
      this.completionSent = true; this.onCelebrationEnd(this.id);
    }
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
    new Set(this.skinMeshes.map(mesh => mesh.skeleton)).forEach(skeleton => skeleton.dispose());
  }
}
