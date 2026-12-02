import assert from "node:assert/strict";
import { deserializeWorld, serializeWorld } from "../src/core/serialize.js";
import { getDevelopmentBrief, refreshDevelopmentInsight } from "../src/sim/developmentBrief.js";
import { createPopulatedFixture } from "./populatedFixture.mjs";

const world = createPopulatedFixture();
assert.ok(world.stats.population >= 100, `Expected a populated city, received ${world.stats.population}`);
assert.ok(world.stats.roadTiles >= 100);
assert.ok(world.utilities.powerCapacity > 0 && world.utilities.waterCapacity > 0);
assert.ok(Object.keys(world.households).length >= 40);
assert.ok(Object.keys(world.businesses).length >= 1);
for (const business of Object.values(world.businesses)) {
  assert.ok(world.citizens[business.ownerId] || world.externalOwners.some((owner) => owner.id === business.ownerId));
}
const citizen = Object.values(world.citizens).find((candidate) => candidate.alive && candidate.householdId);
assert.ok(citizen?.firstName && citizen?.lastName && citizen.eventLog.length);
assert.equal(citizen.interests.length, 3, "Citizens need a stable set of interests");
const insightTile = world.map.tiles.flat().find((tile) => tile.buildingId && tile.developmentInsight);
assert.ok(insightTile, "Built sites need a persistent development point");
const firstInsight = getDevelopmentBrief(world, insightTile);
assert.equal(getDevelopmentBrief(world, insightTile), firstInsight, "Inspecting a site regenerated its insight");
world.city.taxRate = Math.min(.24, world.city.taxRate + .08);
const revisedInsight = refreshDevelopmentInsight(world, insightTile);
assert.ok(revisedInsight.revision > firstInsight.revision, "A material condition change did not revise the site insight");
const loaded = deserializeWorld(serializeWorld(world));
assert.equal(loaded.stats.population, world.stats.population);
assert.equal(Object.keys(loaded.businesses).length, Object.keys(world.businesses).length);
assert.deepEqual(loaded.citizens[citizen.id].interests, citizen.interests);
assert.deepEqual(loaded.citizens[citizen.id].voiceProfile, citizen.voiceProfile);
assert.equal(loaded.map.tiles[insightTile.y][insightTile.x].developmentInsight.revision, revisedInsight.revision);
console.log(JSON.stringify({ population: world.stats.population, roads: world.stats.roadTiles, households: Object.keys(world.households).length, businesses: Object.keys(world.businesses).length }));
