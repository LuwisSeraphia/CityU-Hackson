import RAPIER from '@dimforge/rapier3d-compat';
import { WorldError } from '../engine/EventSystem.js';
export { RAPIER };
let initialized;
export async function initPhysics() { initialized ||= RAPIER.init(); await initialized; }
const object3 = a => ({x:a[0],y:a[1],z:a[2]});
const quat = a => ({x:a[0],y:a[1],z:a[2],w:a[3]});
export class PhysicsSystem {
  constructor(world) {
    this.world=world;this.bodies=new Map();this.forces=new Map();this.handles=new Map();
    this.scene=new RAPIER.World({x:0,y:0,z:0});this.scene.timestep=1/60;
    this.events=new RAPIER.EventQueue(true);this.planet=null;this.rebuildPlanet();
  }
  rebuildPlanet() {
    if(this.planet) this.scene.removeRigidBody(this.planet);
    const p=this.world.state.planet;
    this.planet=this.scene.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(...p.center));
    this.scene.createCollider(RAPIER.ColliderDesc.ball(p.radius).setFriction(.8).setRestitution(.15),this.planet);
  }
  descriptor(c,scale) {
    const s=scale.map(Math.abs),size=c.size||[1,1,1];let d;
    if(c.type==='sphere') d=RAPIER.ColliderDesc.ball((c.radius??.5)*Math.max(...s));
    else if(c.type==='capsule') d=RAPIER.ColliderDesc.capsule((c.halfHeight??.45)*s[1],(c.radius??.35)*Math.max(s[0],s[2]));
    else if(c.type==='cylinder') d=RAPIER.ColliderDesc.cylinder((c.halfHeight??.5)*s[1],(c.radius??.5)*Math.max(s[0],s[2]));
    else if(c.type==='convex') {if(!c.vertices||c.vertices.length<12||c.vertices.length%3)throw new WorldError('INVALID_COLLIDER','凸包需要至少四个三维顶点');d=RAPIER.ColliderDesc.convexHull(new Float32Array(c.vertices.map((x,i)=>x*s[i%3])));}
    else d=RAPIER.ColliderDesc.cuboid(size[0]*s[0]/2,size[1]*s[1]/2,size[2]*s[2]/2);
    if(!d) throw new WorldError('INVALID_COLLIDER','无法构建凸包碰撞体');
    if(c.position) d.setTranslation(...c.position.map((x,i)=>x*s[i]));
    if(c.rotation) d.setRotation(quat(c.rotation));
    return d.setSensor(!!c.sensor).setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
  }
  add(e) {
    this.remove(e.id);if(!e.rigidBody) return;
    const t=this.world.entities.worldTransform(e),p=e.rigidBody;
    const desc=p.type==='dynamic'?RAPIER.RigidBodyDesc.dynamic():p.type==='kinematic'?RAPIER.RigidBodyDesc.kinematicPositionBased():RAPIER.RigidBodyDesc.fixed();
    desc.setTranslation(...t.position).setRotation(quat(t.rotation));
    if(p.type==='dynamic') desc.setCcdEnabled(true);
    const body=this.scene.createRigidBody(desc),shapes=p.collider?.type==='compound'?p.collider.children:[p.collider||{type:'box',size:[1,1,1]}];
    if(!shapes?.length)throw new WorldError('INVALID_COLLIDER','Compound 需要至少一个子碰撞体');
    const colliders=shapes.map(shape=>{
      const d=this.descriptor(shape,t.scale).setFriction(p.friction??.65).setRestitution(p.restitution??.2).setMass((p.mass??1)/shapes.length);
      const c=this.scene.createCollider(d,body);this.handles.set(c.handle,e.id);return c;
    });
    let controller=null;
    if(e.character) {controller=this.scene.createCharacterController(.025);controller.setApplyImpulsesToDynamicBodies(true);controller.setMaxSlopeClimbAngle(1.1);controller.setMinSlopeSlideAngle(1.3);}
    if(e.velocity && body.isDynamic()) body.setLinvel(object3(e.velocity),true);
    if(e.angularVelocity && body.isDynamic()) body.setAngvel(object3(e.angularVelocity),true);
    this.bodies.set(e.id,{body,colliders,controller});
  }
  remove(id) {
    const old=this.bodies.get(id);if(!old)return;
    if(old.controller)this.scene.removeCharacterController(old.controller);
    old.colliders.forEach(c=>this.handles.delete(c.handle));this.scene.removeRigidBody(old.body);this.bodies.delete(id);this.forces.delete(id);
  }
  body(id) {const entry=this.bodies.get(id);if(!entry)throw new WorldError('BODY_NOT_FOUND','实体没有刚体');return entry.body;}
  step() {
    this.scene.step(this.events);
    this.events.drainCollisionEvents((a,b,started)=>this.world.events.emit(started?'collision:start':'collision:end',{entities:[this.handles.get(a)||'planet',this.handles.get(b)||'planet']}));
    this.sync();
  }
  sync() {
    for(const [id,{body}] of this.bodies) {
      if(body.isFixed())continue;
      const e=this.world.entities.get(id),p=body.translation(),q=body.rotation(),v=body.linvel(),av=body.angvel();
      e.transform.position=[p.x,p.y,p.z];e.transform.rotation=[q.x,q.y,q.z,q.w];e.velocity=[v.x,v.y,v.z];e.angularVelocity=[av.x,av.y,av.z];
      if(e.surfaceAnchor) Object.assign(e.surfaceAnchor,this.world.planet.coordinates(e.transform.position));
    }
  }
  raycast(origin,direction,maxDistance=200) {
    const hit=this.scene.castRayAndGetNormal(new RAPIER.Ray(object3(origin),object3(direction)),maxDistance,true);
    return hit?{entityId:this.handles.get(hit.collider.handle)||'planet',distance:hit.timeOfImpact,normal:[hit.normal.x,hit.normal.y,hit.normal.z]}:null;
  }
  contacts(id) {
    const entry=this.bodies.get(id);if(!entry)throw new WorldError('BODY_NOT_FOUND','实体没有刚体');
    const hits=new Set();entry.colliders.forEach(c=>this.scene.contactPairsWith(c,o=>hits.add(this.handles.get(o.handle)||'planet')));return [...hits];
  }
  dispose() {this.events.free();this.scene.free();}
}
