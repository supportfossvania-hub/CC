import assert from "node:assert/strict";
import { FIRST_NAMES, LAST_NAMES } from "../src/core/names.js";
import { BUILDING_TYPES, ZONES } from "../src/core/constants.js";
import { deserializeWorld, serializeWorld } from "../src/core/serialize.js";
import { getDevelopmentBrief } from "../src/sim/developmentBrief.js";
import { recomputeStats } from "../src/sim/createWorld.js";
import { applyToolToTile, createFreshWorld, stepWorld } from "../src/sim/systems.js";
import { createPopulatedFixture } from "./populatedFixture.mjs";

assert.ok(FIRST_NAMES.length >= 90, "First-name pool is too small");
assert.ok(LAST_NAMES.length >= 90, "Surname pool is too small");

const construction = createFreshWorld(4401);
applyToolToTile(construction, 29, 20, ZONES.RESIDENTIAL_LOW);
stepWorld(construction, 5);
const site = construction.map.tiles[20][29];
assert.equal(site.buildingId, null, "Development started before the weekly update");
assert.equal(getDevelopmentBrief(construction, site).opinions.length, 0, "Vacant zoning received fake resident opinions");
stepWorld(construction, 1);
const plannedHome = construction.buildings[site.buildingId];
assert.ok(plannedHome?.underConstruction, "New building skipped construction");
assert.equal(plannedHome.type, BUILDING_TYPES.HOUSE);
assert.equal(plannedHome.householdIds.length, 0, "Residents moved into unfinished construction");
assert.equal(getDevelopmentBrief(construction, site).opinions.length, 0, "Construction received occupant opinions");
const savedConstruction = deserializeWorld(serializeWorld(construction));
assert.equal(savedConstruction.buildings[site.buildingId].constructionDaysRemaining, plannedHome.constructionDaysRemaining);
stepWorld(construction, plannedHome.constructionDaysRemaining);
assert.equal(plannedHome.underConstruction, false);
assert.ok(construction.stats.population > 0, "Completed housing did not accept actual residents");
assert.equal(construction.stats.population, Object.values(construction.citizens).filter((citizen) => citizen.alive).length);
assert.ok(Object.values(construction.citizens).every((citizen) => citizen.townOfResidence === construction.city.name));
const residentNames = Object.fromEntries(Object.values(construction.citizens).map((citizen) => [citizen.id, `${citizen.firstName} ${citizen.lastName}`]));
const loadedResidents = deserializeWorld(serializeWorld(construction));
for (const [id, name] of Object.entries(residentNames)) assert.equal(`${loadedResidents.citizens[id].firstName} ${loadedResidents.citizens[id].lastName}`, name);
stepWorld(construction, 110);
assert.equal(construction.stats.population, 0, "Departed residents remained in active population");
assert.equal(Object.keys(construction.formerResidents).length, Object.keys(residentNames).length, "Move-out history was discarded");
assert.equal(site.buildingId, plannedHome.id, "Vacant housing property was deleted instead of retained for a future household");
assert.equal(plannedHome.householdIds.length, 0, "Vacant housing retained nonexistent occupants");
assert.equal(construction.utilities.waterDemand, 0, "Vacant housing consumed imported water");

const threshold = createFreshWorld(4402);
addResidents(threshold, 249);
assert.equal(threshold.stats.population, 249);
assert.match(applyToolToTile(threshold, 29, 20, ZONES.RESIDENTIAL_HIGH).message, /250 residents/);
addResidents(threshold, 1);
assert.equal(threshold.stats.population, 250);
assert.equal(applyToolToTile(threshold, 29, 20, ZONES.RESIDENTIAL_HIGH).changed, true);
assert.equal(applyToolToTile(threshold, 28, 20, "policeStation").changed, true);
addResidents(threshold, 1);
assert.equal(threshold.stats.population, 251);
assert.equal(threshold.stats.occupiedHomes, 0, "Unhoused resident fixtures were incorrectly counted as occupied housing");
assert.equal(applyToolToTile(threshold, 30, 20, ZONES.RESIDENTIAL_HIGH).changed, true);

const owners = createPopulatedFixture();
assert.ok(owners.utilities.waterCapacity > owners.utilities.importedWaterDemand, "Occupied properties did not use treated local water capacity");
assert.ok(owners.utilities.lastMonthResidentFees > 0, "Occupied households did not record actual utility-fee revenue");
for (const business of Object.values(owners.businesses)) {
  const local = owners.citizens[business.ownerId];
  const external = owners.externalOwners.find((owner) => owner.id === business.ownerId);
  assert.ok(local || external, `Business ${business.name} has no persistent owner`);
  assert.equal(Boolean(external), Boolean(business.ownerExternal));
}
const fullNames = Object.values(owners.citizens).map((citizen) => `${citizen.firstName} ${citizen.lastName}`);
assert.equal(new Set(fullNames).size, fullNames.length, "Unrelated residents received duplicate full names");
for (const business of Object.values(owners.businesses).filter((candidate) => candidate.zone === ZONES.COMMERCIAL)) {
  assert.ok(business.employees.some((id) => owners.citizens[id]?.alive), `${business.name} opened without any local workforce`);
}
const loadedTraffic = deserializeWorld(serializeWorld(owners));
assert.ok(owners.traffic?.journeys?.length > 0, "Resident traffic did not generate any real home-to-work journeys");
assert.equal(new Set(owners.traffic.journeys.map(journey => journey.residentId)).size, owners.traffic.journeys.length, "Each vehicle must have a distinct resident driver");
assert.ok(owners.traffic.journeys.every(journey => owners.citizens[journey.residentId]?.age >= 18), "Children cannot drive resident vehicles");
assert.ok(owners.traffic.journeys.every((journey) => owners.citizens[journey.id]?.alive), "Traffic journey does not belong to a living resident");
assert.ok(owners.traffic.journeys.every((journey) => journey.destinationBuildingId ? owners.buildings[journey.destinationBuildingId] : journey.destinationPoint), "Traffic journey has no real destination");
assert.ok(owners.traffic.journeys.every((journey) => journey.trafficRules?.side === "right" && journey.trafficRules.stopIndexes.length >= 2), "Traffic journey did not receive lane and stop rules");
assert.ok(owners.traffic.journeys.every((journey) => journey.route.every((point) => owners.map.tiles[point.y]?.[point.x]?.zone === ZONES.ROAD)), "Traffic journey left the road network");
assert.deepEqual(loadedTraffic.traffic.journeys, owners.traffic.journeys, "Saved traffic routes did not survive reload");

const mixedDevelopment = createFreshWorld(4410);
assert.equal(applyToolToTile(mixedDevelopment, 29, 20, ZONES.RESIDENTIAL_LOW).changed, true);
assert.equal(applyToolToTile(mixedDevelopment, 30, 20, ZONES.COMMERCIAL).changed, true);
assert.equal(applyToolToTile(mixedDevelopment, 31, 20, ZONES.INDUSTRIAL).changed, true);
assert.equal(getDevelopmentBrief(mixedDevelopment, mixedDevelopment.map.tiles[20][30]).outlook, "Stalled", "A city with no customers incorrectly promised immediate commercial development");
stepWorld(mixedDevelopment, 6);
const mixedSites = [29, 30, 31].map((x) => mixedDevelopment.map.tiles[20][x]);
assert.ok(mixedSites[0].buildingId && mixedSites[2].buildingId, "Starter housing or industry failed to enter construction at the weekly review");
assert.equal(mixedSites[1].buildingId, null, "Commercial construction started before the city had customers");
stepWorld(mixedDevelopment, 15);
assert.ok(mixedSites[1].buildingId, "Commercial zoning did not react to the arrival of actual residents");
assert.deepEqual(mixedSites.map((tile) => mixedDevelopment.buildings[tile.buildingId].type), [BUILDING_TYPES.HOUSE, BUILDING_TYPES.SHOP, BUILDING_TYPES.FACTORY]);
assert.ok(mixedDevelopment.buildings[mixedSites[1].buildingId].underConstruction, "Commercial development skipped its visible construction state");
stepWorld(mixedDevelopment, 15);
assert.ok(mixedSites.every((tile) => !mixedDevelopment.buildings[tile.buildingId].underConstruction), "A construction site failed to complete on schedule");
stepWorld(mixedDevelopment, 1);
const mixedHome = mixedDevelopment.buildings[mixedSites[0].buildingId];
const nearbyHomeResidents = mixedHome.householdIds
  .flatMap((householdId) => mixedDevelopment.households[householdId]?.members ?? [])
  .map((citizenId) => mixedDevelopment.citizens[citizenId])
  .filter(Boolean);
assert.ok(nearbyHomeResidents.some((citizen) => /factories are too loud|Factory noise/.test(citizen.currentConcern)), "Residents near a factory did not complain about industrial noise");
const mixedLoaded = deserializeWorld(serializeWorld(mixedDevelopment));
for (const tile of mixedSites.slice(1)) {
  const building = mixedLoaded.buildings[tile.buildingId];
  const business = mixedLoaded.businesses[building.businessId];
  assert.ok(business, `${building.type} lost its business after save/load`);
  assert.ok(mixedLoaded.citizens[business.ownerId] || mixedLoaded.externalOwners.some((owner) => owner.id === business.ownerId), `${business.name} lost its owner after save/load`);
}

function addResidents(world, count) {
  const start = Object.keys(world.citizens).length;
  for (let index = 0; index < count; index += 1) {
    const number = start + index;
    const id = world.idState.citizen.next();
    world.citizens[id] = {
      id,
      firstName: FIRST_NAMES[number % FIRST_NAMES.length],
      lastName: `${LAST_NAMES[Math.floor(number / FIRST_NAMES.length) % LAST_NAMES.length]}-${number}`,
      age: 30,
      education: 5,
      health: 80,
      happiness: 60,
      ambition: 50,
      sociability: 50,
      householdId: null,
      homeBuildingId: null,
      workplaceId: null,
      businessId: null,
      alive: true,
      lifeStage: "adult",
      cash: 500,
      partnerId: null,
      childrenIds: [],
      entrepreneurPotential: false,
      businessOwnedId: null,
      civicOccupation: null,
      interests: [],
      eventLog: ["Boundary fixture resident."],
      residentSinceDay: world.day,
      townOfResidence: world.city.name,
    };
  }
  recomputeStats(world);
}

console.log(JSON.stringify({ archivedResidents: Object.keys(construction.formerResidents).length, threshold: threshold.stats.population, businesses: Object.keys(owners.businesses).length, mixedDevelopment: mixedSites.length }));
