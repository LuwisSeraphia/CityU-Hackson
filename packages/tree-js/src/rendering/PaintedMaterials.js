import * as THREE from 'three';

export const illustrationPalette = {
  sky: '#65c1b9',
  mint: '#a5e2d2',
  grass: '#65a77c',
  cream: '#e7dfc1',
  yellow: '#efc45e',
  ink: '#343c3d',
};

export class PaintedMaterials {
  constructor() {
    this.tones = new THREE.DataTexture(new Uint8Array([110, 157, 207, 255]), 4, 1, THREE.RedFormat);
    this.tones.minFilter = this.tones.magFilter = THREE.NearestFilter;
    this.tones.needsUpdate = true;
    this.cache = new Map();
    this.meshes = new Map();
  }

  apply(root, terrain) {
    root.traverse(mesh => {
      if (!mesh.isMesh) return;
      const original = mesh.material;
      const convert = material => this.get(material, mesh === terrain);
      const painted = Array.isArray(original) ? original.map(convert) : convert(original);
      if (painted === original || (Array.isArray(original) && painted.every((material, i) => material === original[i]))) return;
      this.meshes.set(mesh, original);
      mesh.material = painted;
    });
  }

  get(original, shore) {
    // Canvas-backed signs, screen graphics, glass and alpha decals retain their original shaders.
    if (!original.isMeshStandardMaterial || original.transparent || original.transmission > 0) return original;
    if (this.cache.has(original)) return this.cache.get(original);
    const color = original.color.clone();
    if (!original.map) {
      const hex = color.getHexString();
      if (hex === 'ae8b95') color.set(illustrationPalette.yellow);
      if (['f9f9f6', 'f6f2e8', 'e6cdd1'].includes(hex)) color.set(illustrationPalette.cream);
    }
    const material = new THREE.MeshToonMaterial({
      color, gradientMap: this.tones, map: original.map,
      alphaMap: original.alphaMap, alphaTest: original.alphaTest, side: original.side,
      vertexColors: original.vertexColors && !shore,
      emissive: original.emissive, emissiveMap: original.emissiveMap, emissiveIntensity: original.emissiveIntensity,
    });
    if (shore) this.addCoast(material);
    this.cache.set(original, material);
    return material;
  }

  addCoast(material) {
    const { mint, grass, cream } = illustrationPalette;
    material.color.set(0xffffff);
    material.emissive.set('#4f796e');
    material.emissiveIntensity = .22;
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, {
        sandColor: { value: new THREE.Color(cream) },
        meadowColor: { value: new THREE.Color(grass) },
        seaColor: { value: new THREE.Color('#408783') },
        foamColor: { value: new THREE.Color(mint) },
      });
      shader.vertexShader = 'varying vec2 coastPosition;\n' + shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n coastPosition = position.xz;');
      shader.fragmentShader = `
        varying vec2 coastPosition;
        uniform vec3 sandColor, meadowColor, seaColor, foamColor;
      ` + shader.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        float x = coastPosition.x;
        float z = coastPosition.y;
        float coast = z + 8.9 - .024 * x * x + 1.4 * sin(x * .17) + .5 * cos(x * .41);
        float field = .66 + .12 * sin(x * .48 + z * .21) * cos(z * .37);
        vec3 land = mix(sandColor, meadowColor, smoothstep(0.0, 6.2, coast) * field);
        float ripple = pow(max(0.0, cos(coast * 5.0 + sin(x * .52))), 9.0);
        vec3 water = mix(seaColor, foamColor, .08 + ripple * .095);
        float surf = 1.0 - smoothstep(.02, .5, abs(coast + .45));
        diffuseColor.rgb *= mix(mix(water, foamColor, surf * .52), land, smoothstep(-.25, .32, coast));
      `);
    };
    material.customProgramCacheKey = () => 'painted-coast';
  }

  restore() {
    for (const [mesh, original] of this.meshes) mesh.material = original;
    this.meshes.clear();
  }

  dispose() {
    this.restore();
    this.cache.forEach(material => material.dispose());
    this.cache.clear();
    this.tones.dispose();
  }
}
