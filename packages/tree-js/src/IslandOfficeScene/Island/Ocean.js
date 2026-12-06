import * as THREE from 'three';
import { radialSurface, ISLAND_CENTER_Z, ISLAND_RADIUS_X, ISLAND_RADIUS_Z, COASTAL_PLANET_RADIUS } from './IslandGround.js';

/** A single opaque water surface and two lightweight, animated foam ribbons. */
export class Ocean extends THREE.Group {
  constructor({ night = false } = {}) {
    super(); this.name = 'Turquoise ocean'; this.time = { value: 0 };
    const geometry = new THREE.SphereGeometry(COASTAL_PLANET_RADIUS, 144, 112);
    const position = geometry.attributes.position, colors = [];
    const shallow = new THREE.Color(night ? '#2a5663' : '#73d5c7');
    const deep = new THREE.Color(night ? '#153441' : '#2aa7b2');
    for (let i = 0; i < position.count; i++) {
      const radius = Math.hypot(position.getX(i) / ISLAND_RADIUS_X, (position.getZ(i) - ISLAND_CENTER_Z) / ISLAND_RADIUS_Z);
      const t = THREE.MathUtils.smoothstep(radius, .95, 2.8);
      const color = shallow.clone().lerp(deep, t);
      colors.push(color.r, color.g, color.b);
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const water = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .34, metalness: .08, transparent: night, depthWrite: !night });
    water.onBeforeCompile = shader => {
      shader.uniforms.islandTime = this.time;
      shader.vertexShader = 'uniform float islandTime;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed.y += sin(position.x * .6 + islandTime * .6) * .025 + cos(position.z * .48 - islandTime * .4) * .025;`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        float ripple = sin(vViewPosition.x * 1.8 + vViewPosition.z * 1.1) * sin(vViewPosition.z * .65);
        diffuseColor.rgb += ripple * .012;`);
      if (night) {
        const waterOffset = 'varying vec2 vIslandWaterOffset;\n';
        const waterCenter = 'vec2(0.0, ' + ISLAND_CENTER_Z + ')';
        const coastRadii = 'vec2(' + ISLAND_RADIUS_X + ', ' + ISLAND_RADIUS_Z + ')';
        shader.vertexShader = waterOffset + shader.vertexShader;
        shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
          '#include <begin_vertex>\nvIslandWaterOffset = (position.xz - ' + waterCenter + ') / ' + coastRadii + ';');
        shader.fragmentShader = waterOffset + shader.fragmentShader;
        shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>',
          '#include <color_fragment>\ndiffuseColor.a *= 1.0 - .92 * smoothstep(1.08, 1.85, length(vIslandWaterOffset));');
      }
    };
    water.customProgramCacheKey = () => night ? 'island-ocean-night' : 'island-ocean-v1';
    const surface = new THREE.Mesh(geometry, water);
    surface.name = 'Ocean water'; surface.position.y = -.91 - COASTAL_PLANET_RADIUS; surface.receiveShadow = true;
    surface.renderOrder = -1;
    this.add(surface);
    this.foam = [];
    for (const [radius, opacity] of [[.985, .5], [1.06, .21]]) {
      const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
      const ribbon = new THREE.Mesh(radialSurface([[radius, -.845, '#f5fff3'], [radius + .009, -.845, '#d5f4e6']]), material);
      ribbon.name = 'Shore foam'; this.add(ribbon); this.foam.push(ribbon);
    }
  }

  update(delta) {
    this.time.value = (this.time.value + delta) % 10000;
    this.foam.forEach((foam, i) => {
      const scale = 1 + Math.sin(this.time.value * .6 + i * 2) * .009;
      foam.scale.set(scale, 1, scale);
      foam.material.opacity = (i ? .18 : .44) + Math.sin(this.time.value * .6 + i) * .08;
    });
  }
}
