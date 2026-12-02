import assert from "node:assert/strict";
import { BUILDING_TYPES, ZONES, ZONE_COSTS } from "../src/core/constants.js";
import { recomputeStats } from "../src/sim/createWorld.js";
import { applyToolToTile, createFreshWorld, expandTownLimits, simulateMonthlyCrime, stepWorld } from "../src/sim/systems.js";
import { dispatchPolice } from "../src/sim/traffic.js";
import { createPopulatedFixture } from "./populatedFixture.mjs";

const routingWorld = createFreshWorld(712);
for (const zone of [ZONES.RESIDENTIAL, ZONES.COMMERCIAL, ZONES.INDUSTRIAL]) assert.equal(ZONE_COSTS[zone], 0, `${zone} designation is not free`);
const fundsBeforeFreeZone = routingWorld.city.funds;
assert.equal(applyToolToTile(routingWorld, 28, 20, ZONES.RESIDENTIAL).changed, true, "Free residential designation failed");
assert.equal(routingWorld.city.funds, fundsBeforeFreeZone, "Zoning designation charged the treasury");
assert.equal(applyToolToTile(routingWorld, 24, 24, "pipe").changed, false, "A disconnected pipe was accepted");
assert.equal(routingWorld.map.tiles[21][32].pipe, true, "The town entrance pipe is missing");
assert.equal(applyToolToTile(routingWorld, 31, 21, "pipe").changed, true, "The entrance pipe could not be extended");
assert.equal(applyToolToTile(routingWorld, 29, 20, BUILDING_TYPES.POWER_PLANT).changed, true, "Power station setup failed");
assert.equal(routingWorld.utilities.powerCapacity, 0, "An unconnected station supplied power");
assert.equal(applyToolToTile(routingWorld, 29, 21, "powerLine").changed, true, "A line could not start beside a station");
assert.ok(routingWorld.utilities.powerCapacity > 0, "Connected power line did not energize the network");
assert.equal(applyToolToTile(routingWorld, 24, 24, "powerLine").changed, false, "A disconnected power line was accepted");

const world = createPopulatedFixture();
assert.ok(world.utilities.waterCapacity >= 600, "Filter or treatment plant did not provide early water");
assert.ok(world.utilities.sewageCapacity >= 600, "Outfall or treatment plant did not provide early sewage");
assert.ok(world.utilities.powerCapacity > 0, "Local electricity generation is missing");
assert.ok(world.utilities.monthlyFees > 0, "Utility users do not generate service-fee revenue");

const contaminated = createPopulatedFixture();
for (const [id, building] of Object.entries(contaminated.buildings)) {
  if (building.type !== BUILDING_TYPES.ADVANCED_WATER_TREATMENT) continue;
  contaminated.map.tiles[building.y][building.x].buildingId = null;
  delete contaminated.buildings[id];
}
const beforeHealth = Object.fromEntries(Object.values(contaminated.citizens).filter((citizen) => citizen.alive).map((citizen) => [citizen.id, citizen.health]));
stepWorld(contaminated, 1);
assert.ok(contaminated.utilities.waterContamination > 0, "Shared outfall and intake did not contaminate drinking water");
const contaminatedResidents = Object.values(contaminated.buildings)
  .filter((building) => building.kind === "residential" && building.waterContaminated)
  .flatMap((building) => building.householdIds.flatMap((householdId) => contaminated.households[householdId]?.members ?? []))
  .map((citizenId) => contaminated.citizens[citizenId])
  .filter((citizen) => citizen?.alive && beforeHealth[citizen.id] !== undefined);
assert.ok(contaminatedResidents.length > 0, "Contaminated water did not reach any occupied connected home");
assert.ok(contaminatedResidents.some((citizen) => citizen.health < beforeHealth[citizen.id]), "Contaminated drinking water did not harm resident health");

for (const citizen of Object.values(world.citizens)) {
  citizen.happiness = 0;
  citizen.businessId = null;
}
recomputeStats(world);
simulateMonthlyCrime(world, { chance: () => true, int: () => 0 });
assert.equal(world.crime.murdersThisYear, 1, "Forced murder path did not register");
assert.equal(world.crime.recentIncidents[0].type, "murder", "Crime incident history lost murder type");
assert.ok(["regional", "local"].includes(world.crime.recentIncidents[0].response?.source), "Crime incident did not record police response handling");
assert.ok(Object.values(world.citizens).some((citizen) => citizen.criminalRecord?.length), "Named offender record was not stored");

const crimeBeforePolice = world.crime.rate;
const bounds = world.map.ownedBounds;
let policeSite = world.map.tiles.flat().find((tile) => tile.x >= bounds.minX && tile.x <= bounds.maxX && tile.y >= bounds.minY && tile.y <= bounds.maxY && tile.terrain !== "water" && tile.zone === ZONES.EMPTY && !tile.buildingId && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => world.map.tiles[tile.y + dy]?.[tile.x + dx]?.zone === ZONES.ROAD));
if (!policeSite) {
  policeSite = world.map.tiles.flat().find((tile) => tile.x >= bounds.minX && tile.x <= bounds.maxX && tile.y >= bounds.minY && tile.y <= bounds.maxY && tile.buildingId && world.buildings[tile.buildingId]?.kind !== "service");
  if (policeSite) applyToolToTile(world, policeSite.x, policeSite.y, "bulldoze");
}
assert.ok(policeSite, "No police test site was available");
assert.equal(applyToolToTile(world, policeSite.x, policeSite.y, BUILDING_TYPES.POLICE_STATION).changed, true, "Unlocked police station could not be built");
const localIncident = { id: "local-response-test", day: world.day, type: "property crime", location: { x: policeSite.x, y: policeSite.y }, requiresPolice: true };
assert.equal(dispatchPolice(world, localIncident).source, "local", "A built police station was not used for local dispatch");
assert.equal(localIncident.response.status, "dispatched", "Local police dispatch failed to leave a response route");
simulateMonthlyCrime(world, { chance: () => false, int: () => 0 });
assert.ok(world.crime.rate < crimeBeforePolice, "Police capacity did not lower crime pressure");

world.city.funds = 10000000;
for (let count = 0; count < 5; count += 1) assert.equal(expandTownLimits(world).changed, true);
assert.equal(world.map.width, 64, "Fixed map should not generate extra terrain");
console.log("progression, utility, and crime assertions passed");

function cheatPopulation(targetWorld, target) {
  const template = Object.values(targetWorld.citizens).find((citizen) => citizen.alive);
  let index = 1;
  while (Object.values(targetWorld.citizens).filter((citizen) => citizen.alive).length < target) {
    const id = `cheat-citizen-${index++}`;
    targetWorld.citizens[id] = { ...template, id, householdId: null, homeBuildingId: null, businessId: null, workplaceId: null, businessOwnedId: null, criminalRecord: [], eventLog: ["Added by progression test."] };
  }
  recomputeStats(targetWorld);
}
