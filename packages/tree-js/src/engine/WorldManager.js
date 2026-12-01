import * as THREE from 'three';
import { EntityManager } from './EntityManager.js';
import { EventSystem, WorldError, copy, uid } from './EventSystem.js';
import { AssetManager, ASSETS } from './AssetManager.js';
import { PlanetSystem, GravitySystem } from '../planet/PlanetSystem.js';
import { vec, array, angularDistance, surfacePosition, greatCircle } from '../planet/SurfaceCoordinates.js';
import { PhysicsSystem, initPhysics, RAPIER } from '../physics/PhysicsSystem.js';
import { MapSystem, TerrainSystem } from '../map/MapSystem.js';
import { SerializationSystem, validateState } from '../map/SerializationSystem.js';
import { CommandSystem } from '../commands/CommandSystem.js';
import { NavigationSystem } from '../navigation/NavigationSystem.js';
import { RenderSystem, AnimationSystem } from './RenderSystem.js';
export function emptyWorld(worldId='planet-local') {
  return {schemaVersion:1,worldId,revision:0,planet:{name:'我的小小星球',radius:30,center:[0,0,0],gravity:9.81,gravityEnabled:true},map:{id:uid(),name:'空白星球',version:1,navigationRevision:1,zones:[],terrain:{type:'smooth-sphere'}},entities:[],joints:[],paused:false,assets:[]};
}
export class WorldManager {
  static async create(options={}) {await initPhysics();return new WorldManager(options);}
  constructor({worldId='planet-local',container=null}={}) {
    this.state=emptyWorld(worldId);this.events=new EventSystem();this.assets=new AssetManager();this.entities=new EntityManager(this.state);
    this.planet=new PlanetSystem(this);this.physics=new PhysicsSystem(this);this.gravity=new GravitySystem(this.physics,this.planet);
    this.navigation=new NavigationSystem(this);this.map=new MapSystem(this);this.terrain=new TerrainSystem(this);this.serialization=new SerializationSystem(this);this.commands=new CommandSystem(this);
    this.selection=null;this.follow=null;this.accumulator=0;this.disposed=false;
    this.animation=new AnimationSystem(this);this.render=container?new RenderSystem(this,container):null;
  }
  update(delta) {
    if(this.disposed)return;
    if(!this.state.paused){this.accumulator+=Math.min(delta,.15);let steps=0;while(this.accumulator>=1/60&&steps++<9){this.gravity.step(1/60);this.navigation.step(1/60);this.physics.step();this.accumulator-=1/60;}}
    this.render?.render(delta);
  }
  start(){if(!this.render||this.frame)return;let previous=performance.now();const tick=now=>{if(this.disposed)return;this.update(Math.min((now-previous)/1000,.15));previous=now;this.frame=requestAnimationFrame(tick);};this.frame=requestAnimationFrame(tick);}
  async reconcile(ids,removed=[],planetChanged=false) {
    for(const id of removed){this.physics.remove(id);this.render?.remove(id);}
    if(planetChanged){this.physics.rebuildPlanet();this.render?.rebuildPlanet();}
    const changed=new Set(ids.flatMap(id=>[id,...this.entities.descendants(id)]));
    for(const id of changed){const e=this.entities.get(id);this.physics.add(e);if(this.render)await this.render.add(e);}
    this.rebuildJoints();this.physics.scene.propagateModifiedBodyPositionsToColliders();this.render?.sync();
  }
  async loadState(input) {
    const state=copy(validateState(input));await this.assets.restore(state.assets||[]);
    for(const e of state.entities)this.assets.info(e.assetId);
    this.physics.dispose();if(this.render)for(const id of [...this.render.visuals.keys()])this.render.remove(id);
    this.state=state;this.entities.state=state;this.physics=new PhysicsSystem(this);this.gravity=new GravitySystem(this.physics,this.planet);this.accumulator=0;
    this.render?.rebuildPlanet();
    for(const e of state.entities){this.physics.add(e);if(this.render)await this.render.add(e);}
    for(const joint of state.joints||[])this.addJoint(joint,false);
    this.physics.scene.propagateModifiedBodyPositionsToColliders();this.render?.sync();this.selection=null;this.follow=null;
    this.events.emit('world:loaded',{worldId:state.worldId,revision:state.revision});
  }
  ensurePlacement(e) {
    if(e.kind!=='building')return;
    const size=this.assets.info(e.assetId).size, radius=Math.hypot(size[0]*e.transform.scale[0],size[2]*e.transform.scale[2])/2+.2;
    for(const other of this.state.entities.filter(x=>x.id!==e.id&&x.kind==='building')) {
      const o=this.assets.info(other.assetId).size,otherRadius=Math.hypot(o[0]*other.transform.scale[0],o[2]*other.transform.scale[2])/2+.2;
      if(angularDistance(this.state.planet,vec(e.transform.position),vec(other.transform.position))<radius+otherRadius)throw new WorldError('BUILDING_OVERLAP',`建筑与 ${other.name} 重叠`);
    }
  }
  foundation(e) {
    if(e.kind!=='building')return;
    const size=this.assets.info(e.assetId).size,scale=e.transform.scale,R=this.state.planet.radius;
    const footprint=Math.hypot(size[0]*scale[0],size[2]*scale[2])/2+.2;
    if(footprint>=R*.7)throw new WorldError('FOUNDATION_TOO_LARGE','建筑尺寸超出当前星球可用地基范围');
    const depth=R-Math.sqrt(R*R-footprint*footprint)+.15;
    e.foundation=depth/scale[1];
    e.rigidBody.collider={type:'compound',children:[{type:'box',size},{type:'box',size:[size[0]+.4,e.foundation,size[2]+.4],position:[0,-size[1]/2-e.foundation/2,0]}]};
    if(e.surfaceAnchor)this.planet.anchor(e,{...e.surfaceAnchor,altitude:depth+size[1]*scale[1]/2});
    const zone=this.state.map.zones.find(z=>z.entityId===e.id);if(zone){zone.surface=copy(e.surfaceAnchor);zone.radius=footprint;}
  }
  normalizeTransform(e) {
    const q=new THREE.Quaternion(...e.transform.rotation);if(q.lengthSq()<.01)throw new WorldError('INVALID_ROTATION','四元数不能为零');e.transform.rotation=q.normalize().toArray();
    if(e.parentId&&(e.rigidBody?.type==='dynamic'||e.character))throw new WorldError('PHYSICS_PARENT','动态物体和角色不能附着到父实体');
    if(e.parentId)this.entities.get(e.parentId);
  }
  async createEntity(args,building=false,character=false) {
    const info=this.assets.info(args.assetId||'liukanshan');
    if(building&&info.kind!=='building')throw new WorldError('NOT_BUILDING','请选择建筑资源');
    const collider=character?{type:'capsule',radius:.35,halfHeight:.45}:args.assetId==='ball'?{type:'sphere',radius:.5}:{type:'box',size:info.size};
    const e=this.entities.add({...args,assetId:args.assetId||'liukanshan',kind:character?'character':building?'building':args.kind||info.kind,
      transform:{position:[0,35,0],rotation:[0,0,0,1],scale:[1,1,1],...args.transform},
      rigidBody:{type:character?'kinematic':building?'fixed':'dynamic',mass:1,gravityScale:1,friction:.65,restitution:.2,collider,...args.rigidBody},
    });
    if(character)e.character={state:'Idle',speed:2,path:[],navigationStatus:'idle'};
    let anchor=args.surfaceAnchor||args.surface;
    delete e.surface;
    if(anchor)this.planet.anchor(e,{...anchor,altitude:anchor.altitude??(character?.8:info.size[1]/2+.05)});
    else if(!args.transform?.position)this.planet.anchor(e,{latitude:40,longitude:0,altitude:5});
    this.foundation(e);this.normalizeTransform(e);this.ensurePlacement(e);
    if(building)this.map.zone({name:e.name,type:e.assetId,surface:e.surfaceAnchor,radius:Math.hypot(info.size[0],info.size[2])/2,entityId:e.id});
    await this.reconcile([e.id]);this.map.invalidate();return copy(e);
  }
  rebuildJoints(){
    const joints=[];this.physics.scene.impulseJoints.forEach(j=>joints.push(j));
    for(const joint of joints)this.physics.scene.removeImpulseJoint(joint,true);
    for(const joint of this.state.joints||[])this.addJoint(joint,false);
  }
  addJoint(a,persist=true){
    const joint={id:a.id||uid(),entityId:a.entityId,otherId:a.otherId,anchor:a.anchor,otherAnchor:a.otherAnchor};
    this.physics.scene.createImpulseJoint(RAPIER.JointData.spherical({x:a.anchor[0],y:a.anchor[1],z:a.anchor[2]},{x:a.otherAnchor[0],y:a.otherAnchor[1],z:a.otherAnchor[2]}),this.physics.body(a.entityId),this.physics.body(a.otherId),true);
    if(persist)this.state.joints.push(joint);return joint;
  }
  async dispatch(name,a) {
    const entity=()=>this.entities.get(a.entityId);
    if(name==='get_world_state'||name==='save_world'||name==='save_map')return this.serialization.snapshot();
    if(name==='get_planet_info')return copy(this.state.planet);
    if(name==='get_map')return {...copy(this.state.map),layers:{planet:copy(this.state.planet),terrain:copy(this.state.map.terrain),buildings:this.entities.list({kind:'building'}),objects:this.entities.list({kind:'object'}),characters:this.entities.list({kind:'character'}),roads:this.entities.list({kind:'road'}),physics:this.state.entities.filter(e=>e.rigidBody).map(e=>({entityId:e.id,...copy(e.rigidBody)})),navigation:{revision:this.state.map.navigationRevision}}};
    if(name==='list_entities')return this.entities.list(a);
    if(name==='get_entity')return copy(entity());
    if(name==='capture_scene'){if(!this.render)throw new WorldError('NO_RENDERER','当前世界实例没有渲染器');return {mimeType:'image/png',dataUrl:this.render.capture()};}
    if(name==='load_world'||name==='load_map'){if(a.state.worldId!==this.state.worldId)throw new WorldError('WORLD_ID_MISMATCH','导入快照的 World ID 不匹配');await this.loadState(a.state);return {loaded:true};}
    if(name==='reset_world'){await this.loadState(emptyWorld(this.state.worldId));return {reset:true};}
    if(name==='create_planet') {Object.assign(this.state.planet,a);this.planet.reanchor();for(const e of this.state.entities){this.foundation(e);this.ensurePlacement(e);}await this.reconcile(this.state.entities.map(e=>e.id),[],true);this.map.invalidate();return copy(this.state.planet);}
    if(name==='set_planet_gravity'){this.state.planet.gravity=a.strength;this.state.planet.gravityEnabled=a.enabled??a.strength>0;for(const entry of this.physics.bodies.values())entry.body.wakeUp();return copy(this.state.planet);}
    if(name==='get_surface_position'||name==='get_surface_normal')return this.planet.position(a);
    if(name==='get_surface_path')return this.navigation.path(surfacePosition(this.state.planet,a.from.latitude,a.from.longitude),surfacePosition(this.state.planet,a.to.latitude,a.to.longitude));
    if(name==='create_entity')return this.createEntity(a);
    if(name==='place_building')return this.createEntity({...a,surfaceAnchor:a.surface},true);
    if(name==='spawn_character')return this.createEntity({...a,assetId:'liukanshan',surfaceAnchor:{...a.surface,altitude:.82}},false,true);
    if(name==='import_model')return this.assets.import(a.assetId,a.url,a.name);
    if(name==='delete_entity'||name==='remove_building') {
      const removed=this.entities.remove(a.entityId);this.state.map.zones=this.state.map.zones.filter(z=>!removed.includes(z.entityId));this.state.joints=this.state.joints.filter(j=>!removed.includes(j.entityId)&&!removed.includes(j.otherId));await this.reconcile([],removed);this.map.invalidate();return {removed};
    }
    if(name==='duplicate_entity') {const original=copy(entity());delete original.id;original.name+=' 副本';if(original.surfaceAnchor)original.surfaceAnchor.longitude+=8;else original.transform.position[0]+=2;return this.createEntity(original,original.kind==='building',!!original.character);}
    if(['place_on_surface','move_entity','rotate_entity','scale_entity','set_transform','update_entity','attach_entity','detach_entity','add_rigid_body','add_collider','set_mass','set_friction','set_restitution'].includes(name)) {
      const e=entity();
      if(name==='place_on_surface')this.planet.anchor(e,a.surface);
      if(name==='move_entity'){e.transform.position=copy(a.position);if(e.surfaceAnchor)Object.assign(e.surfaceAnchor,this.planet.coordinates(a.position));}
      if(name==='rotate_entity')e.transform.rotation=copy(a.rotation);
      if(name==='scale_entity')e.transform.scale=copy(a.scale);
      if(name==='set_transform'){Object.assign(e.transform,copy(a.transform));if(a.transform.position&&e.surfaceAnchor)Object.assign(e.surfaceAnchor,this.planet.coordinates(a.transform.position));}
      if(name==='update_entity')for(const key of ['name','material','agentBinding'])if(a[key])e[key]=copy(a[key]);
      if(name==='attach_entity'||name==='detach_entity')this.entities.attach(e.id,a.parentId);
      if(name==='add_rigid_body')e.rigidBody=copy(a.rigidBody);
      if(e.character&&e.rigidBody?.type!=='kinematic')throw new WorldError('INVALID_CHARACTER','角色必须使用 Kinematic 刚体');
      if(['add_collider','set_mass','set_friction','set_restitution'].includes(name)){if(!e.rigidBody)throw new WorldError('BODY_NOT_FOUND','实体没有刚体');const key=name.slice(4);e.rigidBody[key]=copy(a[key]);}
      this.foundation(e);this.normalizeTransform(e);this.ensurePlacement(e);await this.reconcile([e.id]);this.map.invalidate();return copy(e);
    }
    if(name==='update_map') {
      const removed=[];for(const id of a.remove||[])removed.push(...this.entities.remove(id));
      this.state.map.zones=this.state.map.zones.filter(z=>!removed.includes(z.entityId));
      for(const input of a.upsert||[]) {
        if(input.id&&this.state.entities.some(e=>e.id===input.id)){const e=this.entities.get(input.id);Object.assign(e,{...copy(input),transform:{...e.transform,...copy(input.transform||{})}});this.normalizeTransform(e);if(input.surfaceAnchor)this.planet.anchor(e,input.surfaceAnchor);this.foundation(e);this.ensurePlacement(e);await this.reconcile([e.id]);}
        else await this.createEntity(input,input.kind==='building',input.kind==='character');
      }
      if(a.name)this.state.map.name=a.name;await this.reconcile([],removed);this.map.invalidate();return copy(this.state.map);
    }
    if(name==='create_road') {
      const from=this.entities.get(a.fromEntityId),to=this.entities.get(a.toEntityId),points=greatCircle(this.state.planet,vec(from.transform.position),vec(to.transform.position),1.5),ids=[];
      // Short tangent platforms follow curvature; endpoint sections stop outside foundations.
      for(let i=1;i<points.length-1;i++) {
        const point=points[i];if([from,to].some(e=>angularDistance(this.state.planet,point,vec(e.transform.position))<Math.hypot(...[this.assets.info(e.assetId).size[0],this.assets.info(e.assetId).size[2]])/2+.8))continue;
        const surface={...this.planet.coordinates(point),altitude:.08};
        const e=await this.createEntity({assetId:'road',kind:'road',name:a.name||'连接道路',surfaceAnchor:surface,rigidBody:{type:'fixed'},transform:{scale:[.65,1,a.width||1]}});
        ids.push(e.id);
      }
      return {created:ids,capabilityStatus:'decoration',message:'道路为沿球面排列的短平台，不改变寻路权重'};
    }
    if(name==='create_zone')return this.map.zone(a);
    if(name==='update_zone'||name==='expand_zone')return this.map.update(a);
    if(name==='delete_zone'){const old=this.state.map.zones.find(z=>z.id===a.id);if(!old)throw new WorldError('ZONE_NOT_FOUND','区域不存在');this.state.map.zones=this.state.map.zones.filter(z=>z.id!==a.id);return {deleted:a.id};}
    if(name==='rebuild_navigation'){this.map.invalidate();return {navigationRevision:this.state.map.navigationRevision};}
    if(name==='apply_impulse'){const body=this.physics.body(a.entityId);if(!body.isDynamic())throw new WorldError('NOT_DYNAMIC','冲量仅适用于动态刚体');body.applyImpulse({x:a.impulse[0],y:a.impulse[1],z:a.impulse[2]},true);this.physics.sync();return {applied:true,velocity:entity().velocity};}
    if(name==='apply_force'){const body=this.physics.body(a.entityId);if(!body.isDynamic())throw new WorldError('NOT_DYNAMIC','力仅适用于动态刚体');this.physics.forces.set(a.entityId,{force:a.force,remaining:a.duration||1/60});body.wakeUp();return {scheduled:true,duration:a.duration||1/60};}
    if(name==='get_velocity'){const v=this.physics.body(a.entityId).linvel();return [v.x,v.y,v.z];}
    if(name==='get_contacts')return this.physics.contacts(a.entityId);
    if(name==='raycast'){if(Math.hypot(...a.direction)<.0001)throw new WorldError('INVALID_RAY','射线方向不能为零');return this.physics.raycast(a.origin,array(vec(a.direction).normalize()),a.maxDistance);}
    if(name==='pause_simulation'||name==='resume_simulation'){this.state.paused=name==='pause_simulation';return {paused:this.state.paused};}
    if(name==='add_joint')return this.addJoint(a);
    if(name==='move_character'||name==='move_along_surface') {
      let surface=a.surface;
      if(a.targetEntityId){const target=this.entities.get(a.targetEntityId),size=this.assets.info(target.assetId).size;surface={...this.planet.coordinates(this.entities.worldTransform(target).position),altitude:0};surface.longitude+=THREE.MathUtils.radToDeg((size[0]/2+1.5)/this.state.planet.radius/Math.max(.2,Math.cos(THREE.MathUtils.degToRad(surface.latitude))));}
      if(!surface)throw new WorldError('TARGET_REQUIRED','请指定球面坐标或目标实体');
      return this.navigation.move(entity(),surfacePosition(this.state.planet,surface.latitude,surface.longitude),a.speed||2);
    }
    if(['play_animation','stop_animation','set_character_state'].includes(name)) {const e=entity();if(!e.character)throw new WorldError('NOT_CHARACTER','实体不是角色');e.character.animation=name==='stop_animation'?'Idle':a.state;return {entityId:e.id,animation:e.character.animation,visualOnly:true};}
    if(name==='interact_with'){const e=entity(),target=this.entities.get(a.targetEntityId);if(angularDistance(this.state.planet,vec(e.transform.position),vec(target.transform.position))>6)throw new WorldError('OUT_OF_REACH','角色距离目标过远');this.events.emit('entity:interact',{entityId:e.id,targetEntityId:target.id,capabilityStatus:'demo'});return {capabilityStatus:'demo',message:'交互事件已触发；建筑功能尚未连接真实能力'};}
    throw new WorldError('NOT_IMPLEMENTED',`指令未实现：${name}`);
  }
  dispose(){this.disposed=true;if(this.frame)cancelAnimationFrame(this.frame);this.render?.dispose();this.physics.dispose();}
}
