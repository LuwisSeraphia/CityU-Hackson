import * as THREE from 'three';
import { illustrationPalette, PaintedMaterials } from './PaintedMaterials.js';
import { PaintedPostprocessing } from './PaintedPostprocessing.js';

export class IllustratedOffice {
  constructor(manager, office) {
    this.manager = manager;
    this.office = office;
    this.materials = new PaintedMaterials();
    this.lighting = manager.scene.children
      .filter(light => light.isHemisphereLight || light.isDirectionalLight)
      .map(light => ({ light, color: light.color.clone(), ground: light.groundColor?.clone(), intensity: light.intensity }));
    this.sky = manager.scene.getObjectByName('Deep space');
    this.background = manager.scene.background;
    this.toneMapping = manager.renderer.toneMapping;
    this.exposure = manager.renderer.toneMappingExposure;
    this.enabled = false;
  }

  setEnabled(enabled) {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    const { manager, office } = this;
    if (this.sky) this.sky.visible = !enabled;
    manager.scene.background = enabled && this.background ? new THREE.Color(illustrationPalette.sky) : this.background;
    manager.renderer.toneMapping = enabled ? THREE.NeutralToneMapping : this.toneMapping;
    manager.renderer.toneMappingExposure = enabled ? 1 : this.exposure;
    for (const [index, { light, color, ground, intensity }] of this.lighting.entries()) {
      light.color.set(enabled ? ['#fff4dc', '#fff0cc', illustrationPalette.mint][index] : color);
      if (ground) light.groundColor.set(enabled ? '#87ada3' : ground);
      light.intensity = enabled ? [.95, 1.65, .36][index] : intensity;
    }

    if (enabled) {
      this.materials.apply(office.group, office.ground);
      this.post ??= new PaintedPostprocessing(manager.renderer, manager.scene, manager.camera, [
        office.building, office.library, ...[...office.agents.values()].map(agent => agent.model ?? agent.group),
        manager.scene.getObjectByName('Planet trees and rocks'),
      ].filter(Boolean));
      this.resize();
    } else {
      this.materials.restore();
      this.post?.dispose();
      this.post = null;
    }
  }

  resize() {
    const { clientWidth, clientHeight } = this.manager.container;
    if (clientWidth && clientHeight) this.post?.resize(clientWidth, clientHeight, this.manager.renderer.getPixelRatio());
  }

  render() {
    if (!this.enabled) return false;
    // The wall changes its backing colors and emissive highlights during picking.
    for (const zone of this.office.library.zones.values()) {
      for (const source of [zone.accent, zone.backing]) {
        const painted = this.materials.cache.get(source);
        if (!painted) continue;
        painted.color.copy(source.color);
        painted.emissive.copy(source.emissive);
        painted.emissiveIntensity = source.emissiveIntensity;
      }
    }
    this.post.render();
    return true;
  }

  dispose() {
    this.setEnabled(false);
    this.materials.dispose();
  }
}
