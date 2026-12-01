import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { vec } from '../planet/SurfaceCoordinates.js';
/** Orbit in a local Y-up frame, then project to the real world camera.
 * OrbitControls caches its initial up axis, so changing camera.up alone is
 * insufficient. A separate camera keeps the controls on their public API.
 */
export class PlanetCameraRig {
  constructor(camera,canvas){
    this.camera=camera;this.orbitCamera=camera.clone();this.origin=new THREE.Vector3();this.rotation=new THREE.Quaternion();this.up=new THREE.Vector3(0,1,0);this.local=false;
    this.controls=new OrbitControls(this.orbitCamera,canvas);this.controls.enableDamping=true;this.controls.minDistance=3;this.controls.maxDistance=400;
    this.controls.maxPolarAngle=Math.PI*.49;
  }
  frame(origin,up){
    const nextUp=up.clone().normalize();
    if(this.local)this.rotation.premultiply(new THREE.Quaternion().setFromUnitVectors(this.up,nextUp));
    else this.rotation.setFromUnitVectors(new THREE.Vector3(0,1,0),nextUp);
    this.rotation.normalize();this.up.copy(nextUp);this.origin.copy(origin);this.local=true;
  }
  focusSurface(position,center,follow=false){
    this.controls.maxPolarAngle=Math.PI*.49;this.local=false;this.frame(position,position.clone().sub(center).normalize());
    this.controls.target.set(0,0,0);this.orbitCamera.position.set(0,follow?3.8:5,follow?8:10);this.controls.update();this.sync();
  }
  focusGlobal(planet){
    this.controls.maxPolarAngle=Math.PI;this.local=false;this.origin.set(...planet.center);this.rotation.identity();this.up.set(0,1,0);this.controls.target.set(0,0,0);
    const distance=planet.radius/Math.sin(THREE.MathUtils.degToRad(this.camera.fov/2))/Math.min(1,this.camera.aspect)*1.17;
    this.orbitCamera.position.copy(new THREE.Vector3(1,.8,1.2).normalize().multiplyScalar(distance));this.controls.update();this.sync();
  }
  sync(){
    this.camera.position.copy(this.orbitCamera.position).applyQuaternion(this.rotation).add(this.origin);
    this.camera.up.copy(this.up);this.camera.quaternion.copy(this.rotation).multiply(this.orbitCamera.quaternion);this.camera.updateMatrixWorld();
  }
  update(followPosition,planet){
    if(followPosition){if(!this.local)this.focusSurface(vec(followPosition),vec(planet.center),true);else this.frame(vec(followPosition),vec(followPosition).sub(vec(planet.center)).normalize());}
    this.controls.update();this.sync();
  }
  dispose(){this.controls.dispose();}
}
