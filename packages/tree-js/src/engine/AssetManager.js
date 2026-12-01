import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadRiggedModel } from '../world/loadRiggedModel.js';
import { Desk } from '../world/Desk.js';
import { LibraryWall } from '../world/LibraryWall.js';
import { WorldError } from './EventSystem.js';
export const ASSETS = {
  office:{label:'办公室',kind:'building',size:[3.4,2.4,3],color:'#9bbcff',function:'Agent 工作空间'},
  library:{label:'图书馆',kind:'building',size:[3.6,2.8,3],color:'#c6b5ef',function:'RAG 知识库'},
  laboratory:{label:'实验室',kind:'building',size:[3.2,2.7,3],color:'#99d5d7',function:'代码实验'},
  factory:{label:'工厂',kind:'building',size:[4,2.5,3],color:'#e7c09b',function:'自动化 Workflow'},
  tower:{label:'通信塔',kind:'building',size:[1.8,4,1.8],color:'#9bc7de',function:'外部 MCP 工具'},
  warehouse:{label:'仓库',kind:'building',size:[3.8,2,3],color:'#c2cbd3',function:'文件存储'},
  meeting:{label:'会议室',kind:'building',size:[3,2,3],color:'#e5b2c6',function:'多 Agent 协作'},
  residence:{label:'住所',kind:'building',size:[2.7,2.4,2.7],color:'#f0d69d',function:'个人空间'},
  garden:{label:'花园',kind:'building',size:[3,.3,3],color:'#8fbd9b',function:'装饰区域'},
  desk:{label:'办公桌',kind:'object',size:[2.7,2.3,2],color:'#f0f2f4'},
  chair:{label:'椅子',kind:'object',size:[.9,1.5,.9],color:'#c8d0db'},
  bookshelf:{label:'书架',kind:'object',size:[1,3.1,4.9],color:'#cbbbae'},
  plant:{label:'植物',kind:'object',size:[.8,1.4,.8],color:'#86ad91'},
  road:{label:'道路',kind:'road',size:[2,.08,1],color:'#c4c6c2'},
  ball:{label:'物理球',kind:'object',size:[1,1,1],color:'#eead82'},
  box:{label:'物理箱',kind:'object',size:[1,1,1],color:'#b5c9e9'},
  liukanshan:{label:'刘看山',kind:'character',size:[.7,1.6,.7],color:'#f6f6f4'},
};
const material = color => new THREE.MeshStandardMaterial({color,roughness:.78});
function box(size,color,position=[0,0,0]) {
  const m=new THREE.Mesh(new THREE.BoxGeometry(...size),material(color)); m.position.set(...position);m.castShadow=true;m.receiveShadow=true;return m;
}
export class AssetManager {
  constructor() { this.templates=new Map(); this.imported=new Map(); this.characterPromise=null; }
  info(id) { const info=ASSETS[id]||this.imported.get(id)?.info; if(!info) throw new WorldError('ASSET_NOT_FOUND',`资源不存在：${id}`); return info; }
  async import(id,url,name=id) {
    if(ASSETS[id]) throw new WorldError('ASSET_ID_RESERVED','不能覆盖内置资源');
    if(!/^(data:model\/gltf-binary;base64,|https?:\/\/|blob:)/.test(url)) throw new WorldError('ASSET_URL','只支持 GLB 的 data、blob 或 HTTP 地址');
    const gltf=await new GLTFLoader().loadAsync(url);
    const bounds=new THREE.Box3().setFromObject(gltf.scene),size=bounds.getSize(new THREE.Vector3());
    this.templates.set(id,gltf);this.imported.set(id,{id,url,info:{label:name,kind:'object',size:size.toArray(),color:'#c9d3df'}});
    return {assetId:id,size:size.toArray()};
  }
  async create(entity) {
    const info=this.info(entity.assetId), color=entity.material?.color||info.color;
    const group=new THREE.Group();group.userData.entityId=entity.id;
    let mixer=null,clips=[];
    if(entity.assetId==='liukanshan') {
      this.characterPromise ||= loadRiggedModel();
      const gltf=await this.characterPromise, model=clone(gltf.scene);
      const bounds=new THREE.Box3().setFromObject(model),h=bounds.max.y-bounds.min.y;
      model.scale.multiplyScalar(1.6/h);model.position.y=-.8-bounds.min.y*1.6/h;
      group.add(model);mixer=new THREE.AnimationMixer(model);clips=gltf.animations;
    } else if(this.templates.has(entity.assetId)) {
      const gltf=this.templates.get(entity.assetId),model=clone(gltf.scene);group.add(model);mixer=new THREE.AnimationMixer(model);clips=gltf.animations;
    } else if(info.kind==='building') {
      const [x,y,z]=info.size;group.add(box(info.size,color));
      group.add(box([x+.25,.18,z+.25],'#fafbfc',[0,y/2+.08,0]));
      group.add(box([.65,1.2,.06],'#536b83',[0,-y/2+.6,z/2+.035]));
      for(const dx of [-x*.3,x*.3]) group.add(box([.6,.6,.07],'#ebf5ff',[dx,y*.15,z/2+.04]));
      if(entity.foundation) group.add(box([x+.4,entity.foundation,z+.4],'#e7dfcf',[0,-y/2-entity.foundation/2,0]));
      if(entity.assetId==='tower'){const roof=new THREE.Mesh(new THREE.ConeGeometry(1,1.2,6),material('#f5f8ff'));roof.position.y=y/2+.5;group.add(roof);}
    } else if(entity.assetId==='ball') group.add(new THREE.Mesh(new THREE.SphereGeometry(.5,24,16),material(color)));
    else if(entity.assetId==='plant') {
      group.add(new THREE.Mesh(new THREE.CylinderGeometry(.22,.18,.4,12),material('#d8c3ac')));
      const foliage=new THREE.Mesh(new THREE.SphereGeometry(.5,16,12),material(color));foliage.position.y=.5;group.add(foliage);
    } else if(entity.assetId==='desk') { const desk=new Desk('#8baed0');desk.position.y=-1.15;group.add(desk); }
    else if(entity.assetId==='chair') { const desk=new Desk('#8baed0'), chair=desk.chair;chair.removeFromParent();chair.position.set(0,-.75,0);group.add(chair);desk.traverse(o=>o.geometry?.dispose()); }
    else if(entity.assetId==='bookshelf') { const shelf=new LibraryWall();shelf.position.set(0,-1.55,0);group.add(shelf); }
    else group.add(box(info.size,color));
    group.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;}if(o.isSkinnedMesh)o.frustumCulled=false;});
    return {group,mixer,clips};
  }
  manifest() { return [...this.imported.values()].map(({id,url,info})=>({id,url,name:info.label})); }
  async restore(manifest=[]) { for(const id of this.imported.keys())if(!manifest.some(record=>record.id===id)){this.imported.delete(id);this.templates.delete(id);} for(const record of manifest) if(!this.imported.has(record.id)) await this.import(record.id,record.url,record.name); }
}
