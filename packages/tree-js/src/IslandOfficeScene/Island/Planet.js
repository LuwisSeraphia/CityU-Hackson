import * as THREE from 'three';

const radius = 96;
const groundOffset = -.17;
const rises = [
  [-13, -5, 1.45, 4.4], [11, -9, 2.1, 5.2], [-4, -16, 1.8, 5.8],
  [13, 5, .95, 3.8], [-11, 9, .85, 3.5], [1, 15, .7, 4.2],
];

function terrainRise(x, z) {
  const clearance = Math.max(Math.abs(x) - 6, Math.abs(z - .7) - 6.5);
  const edge = THREE.MathUtils.smoothstep(clearance, .2, 3);
  const hills = rises.reduce((sum, [cx, cz, height, width]) =>
    sum + height * Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / width ** 2), 0);
  return edge * (hills + .16 * Math.sin(x * .58 + z * .32) * Math.cos(z * .66));
}

function surfaceY(x, z) {
  return Math.sqrt(radius ** 2 - x ** 2 - z ** 2) - radius + groundOffset + terrainRise(x, z);
}

export function createPlanetGround() {
  const geometry = new THREE.SphereGeometry(radius, 160, 128);
  const positions = geometry.attributes.position;
  const colors = [];
  const slate = new THREE.Color('#526e89');
  const mist = new THREE.Color('#9ba7bd');
  const rose = new THREE.Color('#a492a6');
  const tint = new THREE.Color();
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const y = positions.getY(i);
    const z = positions.getZ(i);
    const rise = y > 0 ? terrainRise(x, z) : 0;
    positions.setY(i, y + rise);
    const wash = THREE.MathUtils.smoothstep(z + x * .42, -21, 20);
    const variation = .08 * Math.sin(x * .53 + z * .37) * Math.cos(z * .67);
    tint.copy(slate).lerp(mist, THREE.MathUtils.clamp(wash * .8 + .14 + variation, 0, 1));
    tint.lerp(rose, THREE.MathUtils.clamp(rise * .29, 0, .65));
    colors.push(tint.r, tint.g, tint.b);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const ground = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 1, emissive: '#40516b', emissiveIntensity: .22,
  }));
  ground.name = 'Planet surface';
  ground.position.y = groundOffset - radius;
  ground.receiveShadow = true;
  return ground;
}

export function createPlanetLandscape() {
  const landscape = new THREE.Group();
  landscape.name = 'Planet trees and rocks';
  const bark = new THREE.MeshStandardMaterial({ color: '#857581', roughness: 1 });
  const crownMaterials = ['#ddbbc6', '#a9bccb', '#8ea9a5', '#b99dac'].map(color =>
    new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading: true }));
  const stone = new THREE.MeshStandardMaterial({ color: '#897a8e', roughness: 1, flatShading: true });
  const canopy = new THREE.IcosahedronGeometry(1, 2);
  const boulder = new THREE.IcosahedronGeometry(1, 1);

  function branch(tree, start, tip, width) {
    const base = new THREE.Vector3(...start);
    const end = new THREE.Vector3(...tip);
    const direction = end.clone().sub(base);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(width * .56, width, direction.length(), 7), bark);
    mesh.position.copy(base).lerp(end, .5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
    mesh.castShadow = true;
    tree.add(mesh);
  }

  const trees = [
    [-9.2, 4.7, 1.05, 0], [9.4, -4.6, .96, 1], [-9.5, -7.3, .83, 2],
    [12.8, 4.2, .69, 3], [4.8, -11.5, .79, 0],
  ];
  for (const [x, z, scale, color] of trees) {
    const tree = new THREE.Group();
    tree.position.set(x, surfaceY(x, z) - .12, z);
    tree.rotation.y = x * .33;
    tree.scale.setScalar(scale);
    branch(tree, [0, 0, 0], [.18, 2.18, -.08], .19);
    for (const [tx, ty, tz, width] of [
      [-1.1, 2.36, .24, 1.15], [.05, 2.77, -.24, 1.47],
      [1.14, 2.44, .25, 1.02], [.2, 2.42, .83, .94],
    ]) {
      branch(tree, [.1, 1.42, 0], [tx, ty, tz], .09);
      const leaves = new THREE.Mesh(canopy, crownMaterials[color]);
      leaves.position.set(tx, ty + .15, tz);
      leaves.scale.set(width, .37 + width * .12, width * .74);
      leaves.rotation.y = tx;
      leaves.castShadow = true;
      leaves.receiveShadow = true;
      tree.add(leaves);
    }
    landscape.add(tree);
  }

  for (const [x, z, width, height] of [
    [-10.7, 7.3, .85, .58], [-11.8, 6.5, .52, .43], [9.1, 6.9, .65, .46],
    [11.9, -6.4, 1.1, .76], [12.6, -5.3, .63, .41], [-10.7, -9, .9, .67],
  ]) {
    const rock = new THREE.Mesh(boulder, stone);
    rock.position.set(x, surfaceY(x, z) + height * .23, z);
    rock.scale.set(width, height, width * .77);
    rock.rotation.y = x;
    rock.castShadow = true;
    rock.receiveShadow = true;
    landscape.add(rock);
  }
  return landscape;
}

export function createDeepSpace() {
  const group = new THREE.Group();
  group.name = 'Deep space';
  const sky = new THREE.Mesh(new THREE.SphereGeometry(121, 32, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: {
      darkness: { value: new THREE.Color('#4b5f87') },
      haze: { value: new THREE.Color('#657c9e') },
    },
    vertexShader: `
      varying vec3 direction;
      void main() {
        direction = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 darkness;
      uniform vec3 haze;
      varying vec3 direction;
      void main() {
        vec3 ray = normalize(direction);
        float band = exp(-7.0 * abs(ray.y + 0.13 + 0.17 * ray.x));
        gl_FragColor = vec4(mix(darkness, haze, band * 0.55), 1.0);
        #include <colorspace_fragment>
      }
    `,
  }));
  sky.renderOrder = -1;
  group.add(sky);

  const points = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < 1800; i++) {
    const y = 1 - (2 * i + 1) / 1800;
    const r = Math.sqrt(1 - y * y);
    const a = i * goldenAngle + Math.sin(i * 17.3) * .08;
    points.push(119 * r * Math.cos(a), 119 * y, 119 * r * Math.sin(a));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  group.add(new THREE.Points(geometry, new THREE.PointsMaterial({
    color: '#e4f0eb', size: .3, transparent: true, opacity: .65, depthWrite: false,
  })));
  return group;
}
