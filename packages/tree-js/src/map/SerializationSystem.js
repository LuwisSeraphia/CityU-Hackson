import { copy, WorldError } from '../engine/EventSystem.js';
import { validate } from '../commands/validation.js';
export function validateState(state) {
  if(state?.schemaVersion!==1 || !state.worldId || !Number.isInteger(state.revision) || state.revision<0 || !Array.isArray(state.entities) || state.entities.length>500 || !state.map || !Array.isArray(state.map.zones))throw new WorldError('INVALID_WORLD','地图版本、标识或实体列表无效');
  validate({type:'object',properties:{radius:{type:'number',minimum:5,maximum:100},center:{$ref:'#/$defs/vec3'},gravity:{type:'number',minimum:0,maximum:100},gravityEnabled:{type:'boolean'}},required:['radius','center','gravity','gravityEnabled']},state.planet,'planet');
  const ids=new Set();
  for(const e of state.entities){
    if(!e.id||ids.has(e.id)||!e.assetId)throw new WorldError('INVALID_WORLD','实体 ID 重复或缺少资源');ids.add(e.id);
    validate({$ref:'#/$defs/transform'},e.transform,'transform');
    if(!e.transform.position||!e.transform.rotation||!e.transform.scale)throw new WorldError('INVALID_WORLD','实体变换不完整');
    const norm=Math.hypot(...e.transform.rotation);if(Math.abs(norm-1)>.005)throw new WorldError('INVALID_ROTATION','四元数必须归一化');
    if(e.surfaceAnchor)validate({$ref:'#/$defs/anchor'},e.surfaceAnchor);
    if(e.rigidBody)validate({$ref:'#/$defs/rigidBody'},e.rigidBody);
    if(e.character && e.rigidBody?.type!=='kinematic')throw new WorldError('INVALID_CHARACTER','角色需要 Kinematic 刚体');
  }
  for(const e of state.entities){let parent=e.parentId;const seen=new Set([e.id]);while(parent){if(seen.has(parent)||!ids.has(parent))throw new WorldError('PARENT_CYCLE','父子关系无效');seen.add(parent);parent=state.entities.find(x=>x.id===parent).parentId;}}
  for(const z of state.map.zones)if(z.entityId&&!ids.has(z.entityId))throw new WorldError('INVALID_ZONE','区域绑定实体不存在');
  const check=value=>{if(typeof value==='number'&&!Number.isFinite(value))throw new WorldError('INVALID_WORLD','地图含有非有限数值');if(value&&typeof value==='object')Object.values(value).forEach(check);};check(state);
  return state;
}
export class SerializationSystem {
  constructor(world){this.world=world;}
  snapshot(){this.world.physics.sync();return copy({...this.world.state,assets:this.world.assets.manifest()});}
  async save(key=this.world.state.worldId) {
    const state=this.snapshot();
    if(typeof indexedDB==='undefined'){localStorage.setItem(`hackson-world:${key}`,JSON.stringify(state));return state;}
    const db=await this.database();await new Promise((resolve,reject)=>{const tx=db.transaction('maps','readwrite');tx.objectStore('maps').put(state,key);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});db.close();return state;
  }
  async load(key) {
    let state;
    if(typeof indexedDB==='undefined')state=JSON.parse(localStorage.getItem(`hackson-world:${key}`)||'null');
    else{const db=await this.database();state=await new Promise((resolve,reject)=>{const request=db.transaction('maps').objectStore('maps').get(key);request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});db.close();}
    if(!state)throw new WorldError('MAP_NOT_FOUND','没有找到已保存地图');return state;
  }
  database(){return new Promise((resolve,reject)=>{const request=indexedDB.open('hackson-planet',1);request.onupgradeneeded=()=>request.result.createObjectStore('maps');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});}
}
