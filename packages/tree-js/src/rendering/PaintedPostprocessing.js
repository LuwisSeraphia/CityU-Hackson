import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutlinePass } from 'three/addons/postprocessing/OutlinePass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { illustrationPalette } from './PaintedMaterials.js';

const inkOverlay = `
  varying vec2 vUv;
  uniform sampler2D maskTexture;
  uniform sampler2D edgeTexture1;
  uniform vec3 inkColor;
  uniform vec2 texelSize;
  void main() {
    float wobble = sin(vUv.y * 317.0) * .32 + sin(vUv.x * 571.0) * .18;
    float edge = texture2D(edgeTexture1, vUv + vec2(wobble, -wobble) * texelSize).r;
    float outside = texture2D(maskTexture, vUv).r;
    float paper = fract(sin(dot(floor(gl_FragCoord.xy * .5), vec2(12.9898, 78.233))) * 43758.5453);
    gl_FragColor = vec4(inkColor, clamp(edge * outside * .78, 0.0, .68) * (.72 + .25 * paper));
  }
`;

const paperFinish = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec4 sampleColor = texture2D(tDiffuse, vUv);
      float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
      float wash = sin(vUv.x * 39.0 + sin(vUv.y * 26.0)) * .007;
      vec3 tint = vec3(1.025, 1.005, .963);
      gl_FragColor = vec4(max(vec3(0.0), sampleColor.rgb * tint * (1.0 + wash + (noise - .5) * .037)), sampleColor.a);
    }
  `,
};

export class PaintedPostprocessing {
  constructor(renderer, scene, camera, silhouettes) {
    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene, camera));
    this.outline = new OutlinePass(new THREE.Vector2(1, 1), scene, camera, silhouettes);
    this.outline.downSampleRatio = 2;
    this.outline.edgeThickness = .9;
    this.outline.visibleEdgeColor.set(0xffffff);
    this.outline.hiddenEdgeColor.set(0x000000);
    this.outline.overlayMaterial.blending = THREE.NormalBlending;
    this.outline.overlayMaterial.fragmentShader = inkOverlay;
    Object.assign(this.outline.overlayMaterial.uniforms, {
      inkColor: { value: new THREE.Color(illustrationPalette.ink) },
      texelSize: { value: new THREE.Vector2(1, 1) },
    });
    this.composer.addPass(this.outline);
    this.finish = new ShaderPass(paperFinish);
    this.composer.addPass(this.finish);
    this.output = new OutputPass();
    this.composer.addPass(this.output);
  }

  resize(width, height, pixelRatio) {
    const ratio = Math.min(pixelRatio, 1.25, Math.sqrt(1680000 / (width * height)));
    if (this.pixelRatio !== ratio) {
      this.pixelRatio = ratio;
      this.composer.setPixelRatio(ratio);
    }
    this.composer.setSize(width, height);
    this.outline.overlayMaterial.uniforms.texelSize.value.set(1 / width, 1 / height);
  }

  render() { this.composer.render(); }

  dispose() {
    this.outline.dispose();
    this.finish.dispose();
    this.output.dispose();
    this.composer.dispose();
  }
}
