import { surfacePosition, surfaceNormal, surfaceQuaternion, array, vec, surfaceCoordinates, surfaceRaycast } from './SurfaceCoordinates.js';
export class PlanetSystem {
  constructor(world) { this.world = world; }
  get config() { return this.world.state.planet; }
  anchor(entity, anchor) {
    const up=surfaceNormal(anchor.latitude,anchor.longitude);
    entity.surfaceAnchor={latitude:anchor.latitude,longitude:anchor.longitude,altitude:anchor.altitude??0,heading:anchor.heading??0};
    entity.transform.position=array(surfacePosition(this.config,anchor.latitude,anchor.longitude,anchor.altitude??0));
    entity.transform.rotation=surfaceQuaternion(up,anchor.heading??0).toArray();
    return entity;
  }
  position(args) { return {position:array(surfacePosition(this.config,args.latitude,args.longitude,args.altitude)),normal:array(surfaceNormal(args.latitude,args.longitude)),...args}; }
  normal(position) { return array(vec(position).sub(vec(this.config.center)).normalize()); }
  coordinates(position) { return surfaceCoordinates(this.config,vec(position)); }
  raycast(origin,direction) { return surfaceRaycast(this.config,vec(origin),vec(direction)); }
  reanchor() {
    for(const e of this.world.state.entities) {
      if(e.surfaceAnchor) this.anchor(e,e.surfaceAnchor);
    }
  }
}
export class GravitySystem {
  constructor(physics, planet) { this.physics=physics; this.planet=planet; }
  step(dt) {
    const p=this.planet.config;
    for(const [id,entry] of this.physics.bodies) {
      const e=this.physics.world.entities.get(id), body=entry.body;
      if(!body.isDynamic()) continue;
      body.resetForces(false);
      if(p.gravityEnabled && (e.rigidBody.gravityScale??1)!==0) {
        const force=vec(p.center).sub(vec([body.translation().x,body.translation().y,body.translation().z])).normalize().multiplyScalar(body.mass()*p.gravity*(e.rigidBody.gravityScale??1));
        body.addForce(force,false);
      }
      const external=this.physics.forces.get(id);
      if(external) {
        body.addForce({x:external.force[0],y:external.force[1],z:external.force[2]},true);
        external.remaining-=dt; if(external.remaining<=0) this.physics.forces.delete(id);
      }
    }
  }
}
