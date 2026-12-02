import assert from "node:assert/strict";
import { ZONES } from "../src/core/constants.js";
import { recomputeStats } from "../src/sim/createWorld.js";
import { applyToolToTile, createFreshWorld } from "../src/sim/systems.js";

const world = createFreshWorld(8851);
const site = { x: 29, y: 20 };

setPopulation(world, 249);
assert.equal(world.demand.residentialHigh, 0, "High-density demand began before its unlock");
assert.match(applyToolToTile(world, site.x, site.y, ZONES.RESIDENTIAL_HIGH).message, /250 residents/);
setPopulation(world, 250);
world.demand.residentialHigh = .6;
assert.equal(applyToolToTile(world, site.x, site.y, ZONES.RESIDENTIAL_HIGH).changed, true, "High density did not unlock at 250");
setPopulation(world, 251);
assert.equal(world.stats.population, 251, "High density boundary population was unstable");

console.log("unlock boundary assertions passed");

function setPopulation(target, count) {
  target.citizens = {};
  for (let index = 0; index < count; index += 1) {
    target.citizens[`unlock-${index}`] = {
      id: `unlock-${index}`, firstName: `Resident${index}`, lastName: "Fixture", age: 31, lifeStage: "adult", alive: true,
      health: 75, happiness: 65, cash: 1000, education: 2, ambition: 50, interests: [], eventLog: [], criminalRecord: [],
      householdId: null, homeBuildingId: null, businessId: null, workplaceId: null, businessOwnedId: null,
    };
  }
  recomputeStats(target);
}
