import { BUILDING_TYPES, ZONES } from "../src/core/constants.js";
import { applyToolToTile, createFreshWorld, stepWorld } from "../src/sim/systems.js";

export function createPopulatedFixture() {
  const world = createFreshWorld(123);
  world.city.name = "Harborview";
  world.city.funds += 1000000;

  for (const y of [16, 20, 24]) {
    for (let x = 24; x <= 39; x += 1) applyToolToTile(world, x, y, ZONES.ROAD);
  }
  for (const x of [25, 30, 35, 39]) {
    for (let y = 14; y <= 27; y += 1) applyToolToTile(world, x, y, ZONES.ROAD);
  }

  // The test city uses its road corridors for two distinct, connected utility runs.
  for (const tile of world.map.tiles.flat()) {
    if (tile.zone === ZONES.ROAD) {
      tile.pipe = true;
      tile.powerLine = true;
    }
  }
  for (let x = 32; x <= 50; x += 1) world.map.tiles[6][x].pipe = true;
  addService(world, 50, 5, BUILDING_TYPES.BASIC_WATER_FILTER, 650);
  addService(world, 50, 7, BUILDING_TYPES.SEWAGE_OUTFALL, 700);
  addService(world, 50, 8, BUILDING_TYPES.ADVANCED_WATER_TREATMENT, 1800);
  applyToolToTile(world, 24, 15, BUILDING_TYPES.POWER_PLANT);
  for (let y = 14; y <= 27; y += 1) {
    for (let x = 24; x <= 39; x += 1) {
      const tile = world.map.tiles[y][x];
      if (tile.zone !== ZONES.EMPTY || !hasRoadNeighbor(world, x, y)) continue;
      const zone = (x + y) % 7 === 0 ? ZONES.COMMERCIAL : (x + y) % 9 === 0 ? ZONES.INDUSTRIAL : ZONES.RESIDENTIAL;
      applyToolToTile(world, x, y, zone);
    }
  }

  stepWorld(world, 360);
  world.speed = 0;
  return world;
}

function hasRoadNeighbor(world, x, y) {
  return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => world.map.tiles[y + dy]?.[x + dx]?.zone === ZONES.ROAD);
}

function addService(world, x, y, type, capacity) {
  const id = world.idState.building.next();
  world.buildings[id] = {
    id,
    kind: "service",
    type,
    x,
    y,
    zone: "service",
    condition: 100,
    capacity,
    householdIds: [],
    businessId: null,
    rentPerHousehold: 0,
    workers: 0,
    hasPower: true,
    hasWater: true,
    hasSewage: true,
    waterContaminated: false,
    utilityGraceDays: 0,
    utilityOutageDays: 0,
  };
  world.map.tiles[y][x].buildingId = id;
}
