import * as THREE from 'three';
import { WorldError, copy, uid } from './EventSystem.js';
export class EntityManager {
  constructor(state) { this.state = state; }
  get(id) { const e = this.state.entities.find(e => e.id === id); if (!e) throw new WorldError('ENTITY_NOT_FOUND', `实体不存在：${id}`); return e; }
  list(filter = {}) { return this.state.entities.filter(e => (!filter.kind || e.kind===filter.kind) && (!filter.name || e.name.includes(filter.name))).map(copy); }
  add(input) {
    if (this.state.entities.length >= 500) throw new WorldError('ENTITY_LIMIT','第一版最多支持 500 个实体');
    const id = input.id || uid(); if (this.state.entities.some(e=>e.id===id)) throw new WorldError('ID_CONFLICT', `实体 ID 已存在：${id}`);
    const entity = { id, name: input.name || input.assetId || 'Object', kind:'object', assetId:'box', transform:{position:[0,35,0],rotation:[0,0,0,1],scale:[1,1,1]}, ...copy(input) };
    this.state.entities.push(entity); return entity;
  }
  descendants(id) { return this.state.entities.filter(e=>e.parentId===id).flatMap(e=>[e.id,...this.descendants(e.id)]); }
  remove(id) { this.get(id); const ids = new Set([id,...this.descendants(id)]); this.state.entities = this.state.entities.filter(e=>!ids.has(e.id)); return [...ids]; }
  matrix(entity) {
    const t=entity.transform, local=new THREE.Matrix4().compose(new THREE.Vector3(...t.position),new THREE.Quaternion(...t.rotation),new THREE.Vector3(...t.scale));
    return entity.parentId ? this.matrix(this.get(entity.parentId)).multiply(local) : local;
  }
  worldTransform(entity) {
    const p=new THREE.Vector3(),q=new THREE.Quaternion(),s=new THREE.Vector3(); this.matrix(entity).decompose(p,q,s);
    return {position:p.toArray(),rotation:q.toArray(),scale:s.toArray()};
  }
  attach(id, parentId) {
    const e=this.get(id); if (id===parentId || this.descendants(id).includes(parentId)) throw new WorldError('PARENT_CYCLE','不能建立循环父子关系');
    if (e.rigidBody?.type==='dynamic' || e.character) throw new WorldError('PHYSICS_PARENT','动态刚体和角色必须位于世界根节点');
    const matrix=this.matrix(e); if(parentId) matrix.premultiply(this.matrix(this.get(parentId)).invert());
    const p=new THREE.Vector3(),q=new THREE.Quaternion(),s=new THREE.Vector3(); matrix.decompose(p,q,s);
    e.transform={position:p.toArray(),rotation:q.toArray(),scale:s.toArray()}; delete e.surfaceAnchor;
    if(parentId) e.parentId=parentId; else delete e.parentId;
    return e;
  }
}
