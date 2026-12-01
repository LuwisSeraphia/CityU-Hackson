import * as THREE from 'three';
import { PlanetCameraRig } from '../editor/PlanetCameraRig.js';
import { vec } from '../planet/SurfaceCoordinates.js';
export class RenderSystem {
  constructor(world,container) {
    this.world=world;this.container=container;this.scene=new THREE.Scene();this.scene.background=new THREE.Color('#edf2f7');
    this.camera=new THREE.PerspectiveCamera(42,1,.1,1000);this.camera.position.set(58,43,66);
    this.renderer=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});this.renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.6));this.renderer.toneMapping=THREE.ACESFilmicToneMapping;this.renderer.toneMappingExposure=.8;this.renderer.shadowMap.enabled=true;this.renderer.shadowMap.type=THREE.PCFSoftShadowMap;
    this.renderer.domElement.setAttribute('aria-label','Hackson Planet 星球编辑视图');container.append(this.renderer.domElement);
    this.cameraRig=new PlanetCameraRig(this.camera,this.renderer.domElement);this.controls=this.cameraRig.controls;
    this.scene.add(new THREE.HemisphereLight('#ffffff','#809c8c',2.6));
    const light=new THREE.DirectionalLight('#fff5df',3.2);light.position.set(45,80,45);light.castShadow=true;light.shadow.mapSize.set(2048,2048);Object.assign(light.shadow.camera,{left:-55,right:55,top:55,bottom:-55,far:250});light.shadow.normalBias=.08;this.scene.add(light);
    this.planetMesh=null;this.visuals=new Map();this.selection=new THREE.BoxHelper(new THREE.Object3D(),'#386bdc');this.selection.visible=false;this.scene.add(this.selection);
    this.debug=new THREE.LineSegments(new THREE.BufferGeometry(),new THREE.LineBasicMaterial({vertexColors:true,depthTest:false}));this.debug.visible=false;this.debug.renderOrder=100;this.scene.add(this.debug);
    this.resizeObserver=new ResizeObserver(()=>this.resize());this.resizeObserver.observe(container);this.resize();this.rebuildPlanet();this.focus();
  }
  resize(){const w=this.container.clientWidth,h=this.container.clientHeight;if(!w||!h)return;this.camera.aspect=w/h;this.camera.updateProjectionMatrix();this.renderer.setSize(w,h);}
  rebuildPlanet(){
    if(this.planetMesh){this.planetMesh.geometry.dispose();this.planetMesh.material.dispose();this.planetMesh.removeFromParent();}
    const p=this.world.state.planet;
    this.planetMesh=new THREE.Mesh(new THREE.SphereGeometry(p.radius,96,64),new THREE.MeshStandardMaterial({color:'#b5d7b5',roughness:.95}));this.planetMesh.position.set(...p.center);this.planetMesh.receiveShadow=true;this.planetMesh.userData.planet=true;this.scene.add(this.planetMesh);
    this.cameraRig.focusGlobal(p);
  }
  async add(e){this.remove(e.id);const visual=await this.world.assets.create(e);this.visuals.set(e.id,visual);this.scene.add(visual.group);visual.group.traverse(o=>{o.userData.entityId=e.id;});}
  remove(id){const v=this.visuals.get(id);if(!v)return;v.mixer?.stopAllAction();v.mixer?.uncacheRoot(v.group);v.group.removeFromParent();this.visuals.delete(id);}
  sync(){
    for(const e of this.world.state.entities){const v=this.visuals.get(e.id);if(!v)continue;const t=this.world.entities.worldTransform(e);v.group.position.set(...t.position);v.group.quaternion.set(...t.rotation);v.group.scale.set(...t.scale);}
    const selected=this.visuals.get(this.world.selection);this.selection.visible=!!selected;if(selected)this.selection.setFromObject(selected.group);
  }
  render(delta=0){
    this.world.animation?.update(delta);this.sync();
    const followed=this.world.state.entities.find(e=>e.id===this.world.follow);
    if(this.world.follow&&!followed)this.world.follow=null;
    this.cameraRig.update(followed?.transform.position,this.world.state.planet);
    if(this.debug.visible){const d=this.world.physics.scene.debugRender();this.debug.geometry.dispose();this.debug.geometry=new THREE.BufferGeometry();this.debug.geometry.setAttribute('position',new THREE.BufferAttribute(d.vertices,3));this.debug.geometry.setAttribute('color',new THREE.BufferAttribute(d.colors,4));}
    this.renderer.render(this.scene,this.camera);
  }
  focus(id){
    this.world.follow=null;
    const p=this.world.state.planet;
    if(!id){this.cameraRig.focusGlobal(p);return;}
    const e=this.world.entities.get(id),at=vec(this.world.entities.worldTransform(e).position);
    this.cameraRig.focusSurface(at,vec(p.center));
  }

  capture(){this.render(0);return this.renderer.domElement.toDataURL('image/png');}
  dispose(){this.resizeObserver.disconnect();this.cameraRig.dispose();const geometries=new Set(),materials=new Set(),textures=new Set();this.scene.traverse(o=>{if(o.geometry)geometries.add(o.geometry);for(const m of o.material?(Array.isArray(o.material)?o.material:[o.material]):[]){materials.add(m);Object.values(m).forEach(v=>{if(v?.isTexture)textures.add(v);});}});geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());this.renderer.dispose();this.renderer.domElement.remove();}
}
export class AnimationSystem {
  constructor(world){this.world=world;this.time=0;}
  update(delta){
    this.time+=delta;
    for(const e of this.world.state.entities){const v=this.world.render?.visuals.get(e.id);if(!v?.mixer||!e.character)continue;
      const requested=e.character.animation||e.character.state,clipName=['Nod','Think','Talk'].includes(requested)?'Nod':['Wave','Interact'].includes(requested)?'Wave':null;
      if(v.active!==clipName){v.mixer.stopAllAction();v.active=clipName;const clip=v.clips.find(c=>c.name===clipName);if(clip)v.mixer.clipAction(clip).reset().play();}
      v.mixer.update(delta);
      if(!clipName){if(!v.restBones){v.restBones=new Map();v.group.traverse(o=>{if(o.isBone)v.restBones.set(o,{q:o.quaternion.clone(),p:o.position.clone()});});}
        for(const [bone,rest] of v.restBones){bone.quaternion.copy(rest.q);if(['Walk','Run'].includes(e.character.state)&&/thigh/i.test(bone.name))bone.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),Math.sin(this.time*9+(/L/.test(bone.name)?0:Math.PI))*.22));}
      }
      v.group.traverse(o=>{if(o.isSkinnedMesh){o.boundingSphere=null;o.boundingBox=null;}});
    }
  }
}
