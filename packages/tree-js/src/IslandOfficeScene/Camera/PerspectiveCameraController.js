import * as THREE from 'three';

/** Compact diorama camera. OrbitControls owns input; this class owns framing. */
export class PerspectiveCameraController {
  constructor({ planet = false, curvedHorizon = false } = {}) {
    this.shallowOrbit = planet || curvedHorizon;
    this.camera = new THREE.PerspectiveCamera(40, 1, .1, this.shallowOrbit ? 220 : 180);
    this.target = new THREE.Vector3(0, .6, .7);
    this.homeDirection = new THREE.Vector3(12, planet ? 11 : curvedHorizon ? 15 : 19, 29).normalize();
    this.baseDistance = planet ? 32 : 44;
    this.camera.position.copy(this.target).addScaledVector(this.homeDirection, this.baseDistance);
    this.camera.lookAt(this.target);
  }

  resize(width, height) {
    this.camera.aspect = width / Math.max(height, 1);
    // Increase vertical FOV on portrait windows so the island still fits horizontally.
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(40) / 2) / Math.min(1, this.camera.aspect)));
    this.camera.updateProjectionMatrix();
  }

  configureControls(controls) {
    controls.target.copy(this.target);
    controls.enableDamping = true;
    controls.dampingFactor = .075;
    controls.minDistance = 15;
    controls.maxDistance = Math.max(49, this.baseDistance + 14);
    controls.minPolarAngle = Math.PI / 5.8;
    controls.maxPolarAngle = Math.PI / (this.shallowOrbit ? 2.12 : 2.75);
    controls.minAzimuthAngle = -.65;
    controls.maxAzimuthAngle = 1.3;
    controls.screenSpacePanning = false;
    controls.zoomSpeed = .65;
    controls.rotateSpeed = .45;
    controls.panSpeed = .6;
    // Shift the camera by the same amount as a clamped target, preserving zoom.
    this.constrain = () => {
      const old = controls.target.clone();
      controls.target.x = THREE.MathUtils.clamp(old.x, -5, 5);
      controls.target.y = THREE.MathUtils.clamp(old.y, -.1, 2.5);
      controls.target.z = THREE.MathUtils.clamp(old.z, -4.5, 5.5);
      this.camera.position.add(controls.target.clone().sub(old));
    };
    controls.addEventListener('change', this.constrain);
  }
}
