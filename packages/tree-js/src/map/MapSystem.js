import { WorldError, uid, copy } from '../engine/EventSystem.js';
export class MapSystem {
  constructor(world){this.world=world;}
  zone(args) {
    const zone={id:args.id||uid(),name:args.name,type:args.type,surface:copy(args.surface),radius:args.radius||3,entityId:args.entityId||null,capabilityStatus:'demo'};
    if(this.world.state.map.zones.some(z=>z.id===zone.id))throw new WorldError('ID_CONFLICT','区域 ID 已存在');
    this.world.state.map.zones.push(zone);return zone;
  }
  update(args){const z=this.world.state.map.zones.find(z=>z.id===args.id);if(!z)throw new WorldError('ZONE_NOT_FOUND','区域不存在');Object.assign(z,copy(args));return z;}
  invalidate() {this.world.state.map.version++;this.world.state.map.navigationRevision++;this.world.navigation?.invalidate();}
}
export class TerrainSystem {
  constructor(world){this.world=world;}
  get geometry(){return {type:'smooth-sphere',radius:this.world.state.planet.radius};}
  flatten(){throw new WorldError('NOT_IMPLEMENTED','第一版使用平面地基；未实现局部地形平坦化');}
}
