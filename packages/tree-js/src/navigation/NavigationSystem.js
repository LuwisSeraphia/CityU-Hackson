import * as THREE from 'three';
import { vec, array, greatCircle, angularDistance, surfaceQuaternion } from '../planet/SurfaceCoordinates.js';
import { WorldError } from '../engine/EventSystem.js';
export class NavigationSystem {
  constructor(world){this.world=world;}
  obstacles(except) {
    return this.world.state.entities.filter(e=>e.id!==except && e.kind!=='road' && e.rigidBody?.type==='fixed' && !e.rigidBody.collider?.sensor).map(e=>({id:e.id,position:vec(this.world.entities.worldTransform(e).position),radius:Math.hypot(this.world.assets.info(e.assetId).size[0]*e.transform.scale[0],this.world.assets.info(e.assetId).size[2]*e.transform.scale[2])/2+.65}));
  }
  path(from,to,except) {
    const p=this.world.state.planet,obstacles=this.obstacles(except);
    const valid=points=>points.every(point=>obstacles.every(o=>angularDistance(p,point,o.position)>o.radius));
    const direct=greatCircle(p,from,to);
    if(valid(direct))return {status:'ready',points:direct.map(array)};
    // Local detours around footprint discs; final authority is Rapier's KCC.
    for(const obstacle of obstacles) {
      if(direct.every(point=>angularDistance(p,point,obstacle.position)>obstacle.radius))continue;
      const up=obstacle.position.clone().sub(vec(p.center)).normalize();
      let side=from.clone().sub(vec(p.center)).cross(to.clone().sub(vec(p.center))).normalize();
      if(side.lengthSq()<.01)side=up.clone().cross(new THREE.Vector3(1,0,0)).normalize();
      const candidates=[];
      for(const sign of [-1,1]) for(const factor of [1.5,2.2,3.2]) {
        const middle=up.clone().multiplyScalar(Math.cos(obstacle.radius*factor/p.radius)).addScaledVector(side,sign*Math.sin(obstacle.radius*factor/p.radius)).normalize().multiplyScalar(p.radius).add(vec(p.center));
        const points=[...greatCircle(p,from,middle),...greatCircle(p,middle,to).slice(1)];
        if(valid(points))candidates.push(points);
      }
      if(candidates.length){candidates.sort((a,b)=>a.length-b.length);return {status:'ready',points:candidates[0].map(array)};}
    }
    return {status:'blocked',points:[],reason:'局部避障未找到安全路线，请移动障碍物或更换目标'};
  }
  move(e,target,speed=2) {
    if(!e.character)throw new WorldError('NOT_CHARACTER','实体不是角色');
    const route=this.path(vec(e.transform.position),target,e.id);
    e.character.path=route.points;e.character.pathIndex=0;e.character.target=array(target);e.character.targetSurface=this.world.planet.coordinates(target.toArray());e.character.speed=speed;e.character.state=route.status==='ready'?'Walk':'Idle';
    e.character.navigationStatus=route.status;e.character.stalled=0;e.character.navRevision=this.world.state.map.navigationRevision;
    return {entityId:e.id,status:route.status==='ready'?'moving':'blocked',target:array(target),path:route.points,reason:route.reason};
  }
  invalidate(){for(const e of this.world.state.entities)if(e.character?.target)this.move(e,vec(this.world.planet.position(e.character.targetSurface).position),e.character.speed);}
  step(dt) {
    const p=this.world.state.planet;
    for(const e of this.world.state.entities.filter(e=>e.character)) {
      const entry=this.world.physics.bodies.get(e.id);if(!entry)continue;
      const position=vec(e.transform.position),up=position.clone().sub(vec(p.center)).normalize(),c=e.character;
      let desired=new THREE.Vector3(),facing=null;
      if(c.path?.length && c.navigationStatus==='ready') {
        let target=vec(c.path[c.pathIndex]);
        while(position.clone().sub(vec(p.center)).normalize().angleTo(target.clone().sub(vec(p.center)).normalize())*p.radius<.35 && c.pathIndex<c.path.length-1)target=vec(c.path[++c.pathIndex]);
        const delta=target.clone().sub(position);delta.addScaledVector(up,-delta.dot(up));
        if(delta.length()<.32 && c.pathIndex===c.path.length-1) {
          c.path=[];c.target=null;c.state='Idle';c.navigationStatus='arrived';this.world.events.emit('character:arrived',{entityId:e.id,position:e.transform.position});
        } else {facing=delta.normalize();desired.copy(facing).multiplyScalar((c.speed||2)*dt);}
      }
      desired.addScaledVector(up,-.12); // Local gravity/snap for a kinematic capsule.
      entry.controller.setUp({x:up.x,y:up.y,z:up.z});
      entry.controller.computeColliderMovement(entry.colliders[0],{x:desired.x,y:desired.y,z:desired.z});
      const movement=entry.controller.computedMovement(),next=position.clone().add(new THREE.Vector3(movement.x,movement.y,movement.z));
      // Analytic support for the spherical floor also resolves newly spawned
      // KCCs before Rapier's broad phase has seen their first fixed step.
      const minimumRadius=p.radius+.825;
      if(next.distanceTo(vec(p.center))<minimumRadius)next.sub(vec(p.center)).normalize().multiplyScalar(minimumRadius).add(vec(p.center));
      const nextUp=next.clone().sub(vec(p.center)).normalize();
      let q=surfaceQuaternion(nextUp,e.surfaceAnchor?.heading||0);
      if(facing) {
        const z=facing.clone(),x=nextUp.clone().cross(z).normalize();z.copy(x).cross(nextUp).normalize();
        q=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x,nextUp,z));
        const tangentMovement=new THREE.Vector3(movement.x,movement.y,movement.z).projectOnPlane(up).length();
        c.stalled=tangentMovement<dt*(c.speed||2)*.15?(c.stalled||0)+dt:0;
        if(c.stalled>1) {c.navigationStatus='blocked';c.state='Idle';this.world.events.emit('character:blocked',{entityId:e.id,reason:'碰撞阻止前进，等待地图修改或新目标'});}
      }
      entry.body.setNextKinematicTranslation({x:next.x,y:next.y,z:next.z});entry.body.setNextKinematicRotation({x:q.x,y:q.y,z:q.z,w:q.w});
    }
  }
}
