import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { surfaceQuaternion, vec } from '../planet/SurfaceCoordinates.js';
/** Picking, placement preview and gizmo edits all resolve into world commands. */
export class InteractionSystem {
  constructor(world,{onSelect=()=>{},onSurface=()=>{},onError=()=>{}}={}) {
    this.world=world;this.onSelect=onSelect;this.onSurface=onSurface;this.onError=onError;this.assetId=null;
    const r=world.render;this.canvas=r.renderer.domElement;this.ray=new THREE.Raycaster();this.pointer=new THREE.Vector2();
    this.ghost=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),new THREE.MeshBasicMaterial({color:'#477be8',transparent:true,opacity:.32,depthWrite:false}));this.ghost.visible=false;r.scene.add(this.ghost);
    this.proxy=new THREE.Object3D();r.scene.add(this.proxy);this.gizmo=new TransformControls(r.camera,this.canvas);this.gizmo.setSpace('local');r.scene.add(this.gizmo.getHelper());
    this.gizmo.addEventListener('dragging-changed',event=>{r.controls.enabled=!event.value;if(!event.value)this.commit();});
    this.down=event=>{this.start=[event.clientX,event.clientY];};
    this.move=event=>{const hit=this.hit(event);this.surface=hit.surface;if(this.assetId&&hit.surface){const info=world.assets.info(this.assetId),s=hit.surface;this.ghost.visible=true;this.ghost.scale.set(...info.size);this.ghost.position.copy(vec(s.position)).addScaledVector(vec(s.normal),info.size[1]/2+.1);this.ghost.quaternion.copy(surfaceQuaternion(vec(s.normal)));}else this.ghost.visible=false;};
    this.up=event=>{if(this.gizmo.dragging||this.gizmo.axis||!this.start||Math.hypot(event.clientX-this.start[0],event.clientY-this.start[1])>5)return;const hit=this.hit(event);if(this.assetId&&hit.surface)this.place(hit.surface);else if(hit.id)this.select(hit.id);else if(hit.surface){this.select(null);this.onSurface(hit.surface);}};
    this.canvas.addEventListener('pointerdown',this.down);this.canvas.addEventListener('pointermove',this.move);this.canvas.addEventListener('pointerup',this.up);
    this.unsubscribe=world.events.subscribe(e=>{if(e.type==='command:executed'||e.type==='world:loaded')this.refresh();});
  }
  hit(event){const rect=this.canvas.getBoundingClientRect();this.pointer.set((event.clientX-rect.left)/rect.width*2-1,-(event.clientY-rect.top)/rect.height*2+1);this.ray.setFromCamera(this.pointer,this.world.render.camera);const hits=this.ray.intersectObjects([...this.world.render.visuals.values()].map(v=>v.group),true),surface=this.world.planet.raycast(this.ray.ray.origin.toArray(),this.ray.ray.direction.toArray());const first=hits.find(h=>!surface||h.distance<vec(surface.position).distanceTo(this.ray.ray.origin)+.2);return {surface,id:first?.object.userData.entityId};}
  select(id){this.world.selection=id;this.refresh();this.onSelect(id);}
  refresh(){const e=this.world.state.entities.find(e=>e.id===this.world.selection);this.gizmo.detach();if(e&&!e.parentId&&!this.assetId){const t=this.world.entities.worldTransform(e);this.proxy.position.set(...t.position);this.proxy.quaternion.set(...t.rotation);this.proxy.scale.set(...t.scale);this.gizmo.attach(this.proxy);}}
  setAsset(id){this.assetId=id;this.ghost.visible=false;this.refresh();}
  setMode(mode){this.gizmo.setMode(mode);this.setAsset(null);}
  async place(s){const assetId=this.assetId,info=this.world.assets.info(assetId),surface={latitude:s.latitude,longitude:s.longitude};let name='create_entity',args={assetId,name:info.label,surfaceAnchor:{...surface,altitude:info.size[1]/2+.1},rigidBody:{type:['ball','box'].includes(assetId)?'dynamic':'fixed'}};if(info.kind==='building'){name='place_building';args={assetId,name:info.label,surface};}if(assetId==='liukanshan'){name='spawn_character';args={name:info.label,surface};}try{const result=await this.world.commands.execute({name,args});this.select(result.data.id);}catch(error){this.onError(error);}}
  async commit(){const e=this.world.state.entities.find(e=>e.id===this.world.selection);if(!e)return;try{if(e.surfaceAnchor&&this.gizmo.mode==='translate'){const surface=this.world.planet.coordinates(this.proxy.position.toArray());await this.world.commands.execute({name:'place_on_surface',args:{entityId:e.id,surface:{...surface,heading:e.surfaceAnchor.heading}}});}else await this.world.commands.execute({name:'set_transform',args:{entityId:e.id,transform:{position:this.proxy.position.toArray(),rotation:this.proxy.quaternion.toArray(),scale:this.proxy.scale.toArray()}}});}catch(error){this.onError(error);}this.refresh();}
  dispose(){this.unsubscribe();this.canvas.removeEventListener('pointerdown',this.down);this.canvas.removeEventListener('pointermove',this.move);this.canvas.removeEventListener('pointerup',this.up);this.gizmo.dispose();this.gizmo.getHelper().removeFromParent();this.proxy.removeFromParent();this.ghost.removeFromParent();this.ghost.geometry.dispose();this.ghost.material.dispose();}
}
