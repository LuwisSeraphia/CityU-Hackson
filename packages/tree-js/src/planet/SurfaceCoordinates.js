import * as THREE from 'three';
export const vec = value => new THREE.Vector3(...value);
export const array = value => [value.x, value.y, value.z];
export const clamp = (x, low, high) => Math.max(low, Math.min(high, x));
export function surfaceNormal(latitude, longitude) {
  const lat = THREE.MathUtils.degToRad(latitude), lon = THREE.MathUtils.degToRad(longitude);
  return new THREE.Vector3(Math.cos(lat)*Math.sin(lon), Math.sin(lat), Math.cos(lat)*Math.cos(lon)).normalize();
}
export function surfacePosition(planet, latitude, longitude, altitude = 0) {
  return surfaceNormal(latitude, longitude).multiplyScalar(planet.radius + altitude).add(vec(planet.center));
}
export function surfaceCoordinates(planet, position) {
  const p = position.clone().sub(vec(planet.center));
  if (p.lengthSq() < 1e-12) throw new Error('球心没有唯一的表面坐标');
  return { latitude: THREE.MathUtils.radToDeg(Math.asin(clamp(p.y/p.length(), -1, 1))), longitude: THREE.MathUtils.radToDeg(Math.atan2(p.x, p.z)), altitude: p.length()-planet.radius };
}
export function tangentFrame(up, heading = 0) {
  const reference = Math.abs(up.y) > .98 ? new THREE.Vector3(0,0,1) : new THREE.Vector3(0,1,0);
  const east = reference.clone().cross(up).normalize();
  const north = up.clone().cross(east).normalize();
  const rotation = new THREE.Quaternion().setFromAxisAngle(up, THREE.MathUtils.degToRad(heading));
  east.applyQuaternion(rotation); north.applyQuaternion(rotation);
  return { east, north, up: up.clone(), quaternion: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(east, up, north.clone().negate())) };
}
export function surfaceQuaternion(up, heading = 0) {
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0), up);
  return q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0), THREE.MathUtils.degToRad(heading)));
}
export function greatCircle(planet, from, to, step = .7) {
  const a = from.clone().sub(vec(planet.center)).normalize(), b = to.clone().sub(vec(planet.center)).normalize();
  const angle = Math.acos(clamp(a.dot(b), -1, 1));
  if (angle < 1e-8) return [from.clone(), to.clone()];
  let axis = a.clone().cross(b);
  if (axis.lengthSq() < 1e-10) axis = a.clone().cross(Math.abs(a.y)<.8 ? new THREE.Vector3(0,1,0) : new THREE.Vector3(1,0,0));
  axis.normalize();
  const count = Math.max(1, Math.ceil(angle*planet.radius/step));
  return Array.from({length:count+1}, (_,i) => a.clone().applyAxisAngle(axis, angle*i/count).multiplyScalar(planet.radius).add(vec(planet.center)));
}
export function surfaceRaycast(planet, origin, direction) {
  const ray = new THREE.Ray(origin, direction.clone().normalize());
  const hit = ray.intersectSphere(new THREE.Sphere(vec(planet.center), planet.radius), new THREE.Vector3());
  return hit ? { position:array(hit), normal:array(hit.clone().sub(vec(planet.center)).normalize()), ...surfaceCoordinates(planet,hit) } : null;
}
export function angularDistance(planet, a, b) {
  return Math.acos(clamp(a.clone().sub(vec(planet.center)).normalize().dot(b.clone().sub(vec(planet.center)).normalize()),-1,1))*planet.radius;
}
