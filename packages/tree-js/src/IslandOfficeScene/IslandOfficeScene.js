import { Office } from '../world/Office.js';
import { IslandGround } from './Island/IslandGround.js';
import { Beach } from './Island/Beach.js';
import { Ocean } from './Island/Ocean.js';
import { Decorations } from './Island/Decorations.js';
import { OfficeBuilding } from './Office/OfficeBuilding.js';

/** Add an island around the existing Office API; chat/state remain outside Three.js. */
export class IslandOfficeScene extends Office {
  constructor(scene, definitions, onCelebrationEnd, options = {}) {
    super(scene, definitions, onCelebrationEnd, options);
    this.group.name = 'Hackson Island Office';
    this.ground = new IslandGround();
    this.beach = new Beach();
    this.ocean = new Ocean();
    this.decorations = new Decorations();
    this.building = new OfficeBuilding();
    // Open shelving exposes the existing books from the coastal camera angle.
    this.library.backPanel.visible = false;
    this.group.add(this.ocean, this.ground, this.beach, this.decorations, this.building);
    // Data-only interface for a future collider/MCP adapter. No physics engine starts here.
    this.layout = Object.freeze({
      version: 1, type: 'island-office', office: { minX: -5.7, maxX: 5.7, minZ: -5.5, maxZ: 6.9, floorY: 0 },
      coast: { radiusX: 11.8, radiusZ: 11.2, centerZ: .7 }, oceanY: -.91,
    });
  }

  update(delta) {
    super.update(delta); this.ocean.update(delta);
  }

  getSceneDescription() {
    return { ...this.layout, agents: [...this.agents.values()].map(agent => ({ id: agent.id, position: agent.group.position.toArray() })) };
  }
}
