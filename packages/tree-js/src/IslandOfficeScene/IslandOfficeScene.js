import { KnowledgeWall } from '../world/KnowledgeWall.js';
import { Office } from '../world/Office.js';
import { IslandGround, ISLAND_CENTER_Z, ISLAND_RADIUS_X, ISLAND_RADIUS_Z } from './Island/IslandGround.js';
import { Beach } from './Island/Beach.js';
import { Ocean } from './Island/Ocean.js';
import { Decorations } from './Island/Decorations.js';
import { createPlanetGround, createPlanetLandscape } from './Island/Planet.js';
import { OfficeBuilding } from './Office/OfficeBuilding.js';

/** Add an island around the existing Office API; chat/state remain outside Three.js. */
export class IslandOfficeScene extends Office {
  constructor(scene, definitions, onCelebrationEnd, options = {}) {
    const { terrain = 'island', nightWater, ...officeOptions } = options;
    super(scene, definitions, onCelebrationEnd, { createLibrary: () => new KnowledgeWall(), coffeePosition: [-4.4, 0, 3.5], plantPosition: [-4.4, 5.4], ...officeOptions });
    if (terrain === 'planet') {
      this.group.name = 'Hackson Planet Office';
      this.ground = createPlanetGround();
      this.building = new OfficeBuilding({ planet: true });
      this.group.add(this.ground, createPlanetLandscape(), this.building);
      this.layout = Object.freeze({
        version: 2, type: 'planet-office', office: { minX: -5.7, maxX: 5.7, minZ: -5.5, maxZ: 6.9, floorY: 0 },
      });
      return;
    }
    this.group.name = 'Hackson Island Office';
    this.ground = new IslandGround();
    this.beach = new Beach();
    this.ocean = new Ocean({ night: nightWater });
    this.decorations = new Decorations();
    this.building = new OfficeBuilding();
    this.group.add(this.ocean, this.ground, this.beach, this.decorations, this.building);
    // Data-only interface for a future collider/MCP adapter. No physics engine starts here.
    this.layout = Object.freeze({
      version: 2, type: 'island-office', office: { minX: -5.7, maxX: 5.7, minZ: -5.5, maxZ: 6.9, floorY: 0 },
      coast: { radiusX: ISLAND_RADIUS_X, radiusZ: ISLAND_RADIUS_Z, centerZ: ISLAND_CENTER_Z }, oceanY: -.91,
    });
  }

  update(delta) {
    super.update(delta); this.ocean?.update(delta);
  }

  getSceneDescription() {
    return { ...this.layout, knowledgeWall: { categories: [...this.library.zones.keys()], destination: this.library.destination.toArray() }, agents: [...this.agents.values()].map(agent => ({ id: agent.id, position: agent.group.position.toArray() })) };
  }
}
