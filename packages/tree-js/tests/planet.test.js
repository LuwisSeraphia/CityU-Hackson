import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { WorldManager, surfacePosition, surfaceCoordinates, surfaceNormal, surfaceQuaternion, greatCircle } from '../src/engine/index.js';
const command=(world,name,args={})=>world.commands.execute({name,args});
test('planet surface coordinates, arbitrary centers and antipodal paths',()=>{
  const p={radius:30,center:[3,-2,7]};
  for(const [lat,lon] of [[90,0],[-90,0],[0,180],[35,-110]]) {
    const position=surfacePosition(p,lat,lon,2),a=surfaceCoordinates(p,position);
    assert.ok(Math.abs(a.latitude-lat)<1e-5);assert.ok(Math.abs(a.altitude-2)<1e-5);
    const up=new THREE.Vector3(0,1,0).applyQuaternion(surfaceQuaternion(surfaceNormal(lat,lon)));
    assert.ok(up.distanceTo(surfaceNormal(lat,lon))<1e-6);
  }
  const points=greatCircle(p,surfacePosition(p,0,0),surfacePosition(p,0,180));
  assert.ok(points.length>100);for(const point of points)assert.ok(Math.abs(point.distanceTo(new THREE.Vector3(...p.center))-30)<1e-6);
});
test('Rapier radial gravity, backside collision, stack and paused impulses',async()=>{
  const world=await WorldManager.create({worldId:'physics-test'});
  try {
    const entities=[];
    for(const surface of [{latitude:70,longitude:0,altitude:5},{latitude:-70,longitude:180,altitude:5},{latitude:0,longitude:120,altitude:5}])entities.push((await command(world,'create_entity',{assetId:'ball',surfaceAnchor:surface})).data);
    for(let i=0;i<240;i++)world.update(1/60);
    for(const e of entities){const actual=world.entities.get(e.id);assert.ok(Math.abs(new THREE.Vector3(...actual.transform.position).length()-30.5)<.15,JSON.stringify(actual.transform.position));}
    await command(world,'pause_simulation');const old=world.entities.get(entities[0].id).transform.position.slice();world.update(1);assert.deepEqual(world.entities.get(entities[0].id).transform.position,old);
    await command(world,'set_planet_gravity',{strength:1.635});assert.equal(world.state.planet.gravity,1.635);
    await command(world,'resume_simulation');await command(world,'apply_impulse',{entityId:entities[0].id,impulse:[3,0,0]});
    for(let i=0;i<90;i++)world.update(1/60);assert.ok(new THREE.Vector3(...world.entities.get(entities[0].id).transform.position).distanceTo(new THREE.Vector3(...old))>.5);
  }finally{world.dispose();}
});
test('one command system, atomic edits, idempotency, undo and saved entity hierarchy',async()=>{
  const world=await WorldManager.create({worldId:'map-test'});
  try{
    const office=(await command(world,'place_building',{id:'office-a',assetId:'office',name:'北方办公室',surface:{latitude:50,longitude:0}})).data;
    const revision=world.state.revision;
    await assert.rejects(command(world,'place_building',{assetId:'library',surface:{latitude:50,longitude:0}}),{code:'BUILDING_OVERLAP'});
    assert.equal(world.state.entities.length,1);assert.equal(world.state.revision,revision);
    const c={name:'create_entity',commandId:'stable-command',expectedRevision:revision,args:{assetId:'plant',surfaceAnchor:{latitude:0,longitude:90},rigidBody:{type:'fixed'}}};
    const result=await world.commands.execute(c);assert.equal((await world.commands.execute(c)).replayed,true);assert.equal(world.state.entities.length,2);
    await assert.rejects(world.commands.execute({...c,args:{assetId:'box'}}),{code:'IDEMPOTENCY_CONFLICT'});
    await command(world,'undo');assert.equal(world.state.entities.length,1);await command(world,'redo');assert.equal(world.state.entities.length,2);
    await command(world,'attach_entity',{entityId:result.data.id,parentId:office.id});
    await assert.rejects(command(world,'attach_entity',{entityId:office.id,parentId:result.data.id}),{code:'PARENT_CYCLE'});
    const saved=(await command(world,'save_world')).data;await command(world,'reset_world');assert.equal(world.state.entities.length,0);await command(world,'load_world',{state:saved});
    assert.equal(world.entities.get(result.data.id).parentId,office.id);assert.equal(world.state.map.zones.length,1);
    const before=world.serialization.snapshot();await assert.rejects(command(world,'update_map',{remove:[office.id],upsert:[{assetId:'unknown'}]}));assert.equal(world.state.entities.length,before.entities.length);
    await assert.rejects(command(world,'set_planet_gravity',{strength:Infinity}),{code:'INVALID_ARGUMENT'});
  }finally{world.dispose();}
});
test('kinematic character crosses sphere and navigation changes survive map edits',async()=>{
  const world=await WorldManager.create({worldId:'nav-test'});
  try{
    const actor=(await command(world,'spawn_character',{id:'kanshan',surface:{latitude:0,longitude:0}})).data;
    await command(world,'move_character',{entityId:actor.id,surface:{latitude:0,longitude:30},speed:5});
    for(let i=0;i<450;i++)world.update(1/60);
    const actual=world.entities.get(actor.id),up=new THREE.Vector3(...actual.transform.position).normalize(),modelUp=new THREE.Vector3(0,1,0).applyQuaternion(new THREE.Quaternion(...actual.transform.rotation));
    assert.ok(modelUp.dot(up)>.99);assert.ok(new THREE.Vector3(...actual.transform.position).length()>30.5);
    assert.equal(actual.character.navigationStatus,'arrived',JSON.stringify(actual.character));
  }finally{world.dispose();}
});
test('stacked bodies contact; local map changes rebuild colliders and preserve unaffected bodies',async()=>{
  const world=await WorldManager.create();try{
    const boxes=[];for(let i=0;i<3;i++)boxes.push((await command(world,'create_entity',{assetId:'box',surfaceAnchor:{latitude:90,longitude:0,altitude:.52+i*1.01},rigidBody:{type:'dynamic',friction:1,restitution:0}})).data);
    for(let i=0;i<300;i++)world.update(1/60);
    const heights=boxes.map(e=>world.planet.coordinates(world.entities.get(e.id).transform.position).altitude).sort((a,b)=>a-b);
    assert.ok(heights[0]>.45&&heights[2]>2.3,JSON.stringify(heights));assert.ok(world.physics.contacts(boxes[0].id).includes(boxes[1].id));
    const untouched=world.physics.body(boxes[2].id);
    const office=(await command(world,'place_building',{assetId:'office',surface:{latitude:0,longitude:0}})).data,oldDepth=office.foundation;
    await command(world,'scale_entity',{entityId:office.id,scale:[1.4,1,1.4]});assert.ok(world.entities.get(office.id).foundation>oldDepth);
    assert.equal(world.physics.bodies.get(office.id).colliders.length,2);assert.equal(world.physics.body(boxes[2].id),untouched);
    await command(world,'update_map',{upsert:[{id:office.id,assetId:'office',name:'改名',transform:{scale:[1.2,1,1.2]}}]});assert.equal(world.entities.get(office.id).name,'改名');assert.ok(world.entities.get(office.id).transform.position.length===3);
    await assert.rejects(command(world,'add_collider',{entityId:boxes[0].id,collider:{type:'compound'}}),{code:'INVALID_COLLIDER'});
  }finally{world.dispose();}
});
test('office-to-library surface path actually arrives and wall collision prevents penetration',async()=>{
  const world=await WorldManager.create();try{
    await command(world, 'place_building', { assetId: 'office', surface: { latitude: 45, longitude: 35 } });
    const { data: library } = await command(world, 'place_building', { assetId: 'library', surface: { latitude: 37, longitude: 69 } });
    const { data: actor } = await command(world, 'spawn_character', { surface: { latitude: 45, longitude: 49 } });
    assert.equal((await command(world,'move_character',{entityId:actor.id,targetEntityId:library.id,speed:4})).data.status,'moving');
    for(let i=0;i<1200;i++)world.update(1/60);assert.equal(world.entities.get(actor.id).character.navigationStatus,'arrived');
    await command(world,'reset_world');const c=(await command(world,'spawn_character',{surface:{latitude:0,longitude:0}})).data;
    const wall=(await command(world,'create_entity',{assetId:'box',surfaceAnchor:{latitude:0,longitude:5,altitude:1.5},transform:{scale:[.5,3,5]},rigidBody:{type:'fixed'}})).data;
    // Deliberately bypass route planning to test the real KCC, not a path visual.
    const character=world.entities.get(c.id).character;character.path=[surfacePosition(world.state.planet,0,12).toArray()];character.pathIndex=0;character.navigationStatus='ready';character.speed=4;
    for(let i=0;i<300;i++)world.update(1/60);
    assert.equal(character.navigationStatus,'blocked');assert.ok(world.entities.get(c.id).surfaceAnchor.longitude<5);
    assert.ok(world.physics.body(wall.id).isFixed());
  }finally{world.dispose();}
});
test('local camera keeps radial up vertical and tangent horizon horizontal on all hemispheres',async()=>{
  const {PlanetCameraRig}=await import('../src/editor/PlanetCameraRig.js');
  const camera=new THREE.PerspectiveCamera(42,1.5,.1,1000),canvas={style:{},getRootNode:()=>({addEventListener(){},removeEventListener(){}}),addEventListener(){},removeEventListener(){}};
  const rig=new PlanetCameraRig(camera,canvas),planet={radius:30,center:[3,-2,7]};
  try{
    for(const [lat,lon] of [[42,46],[0,180],[-70,120],[90,0]]){
      const position=surfacePosition(planet,lat,lon,.825);rig.focusSurface(position,new THREE.Vector3(...planet.center));rig.update(position.toArray(),planet);
      const up=surfaceNormal(lat,lon),viewUp=up.clone().applyQuaternion(camera.quaternion.clone().invert());assert.ok(Math.abs(viewUp.x)<1e-6);assert.ok(viewUp.y>.8);
      const right=new THREE.Vector3(1,0,0).applyQuaternion(camera.quaternion);assert.ok(Math.abs(right.dot(up))<1e-6);
      assert.ok(camera.position.distanceTo(new THREE.Vector3(...planet.center))>planet.radius);
    }
    rig.focusGlobal(planet);assert.deepEqual(camera.up.toArray(),[0,1,0]);
  }finally{rig.dispose();}
});
