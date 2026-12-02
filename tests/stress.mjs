import assert from "node:assert/strict";
import { createRng } from "../src/core/random.js";
import { ZONES } from "../src/core/constants.js";
import { establishBusiness, findFounder, rollEntrepreneurPotential } from "../src/sim/businesses.js";
import { applyToolToTile, buyCityUpgrade, claimMayorGoal, createFreshWorld, getToolCost, stepWorld } from "../src/sim/systems.js";
import { recomputeStats } from "../src/sim/createWorld.js";
import { deserializeWorld, serializeWorld } from "../src/core/serialize.js";

const rollRng = createRng(42);
let eligibleRolls = 0;
for (let index = 0; index < 100000; index += 1) if (rollEntrepreneurPotential(rollRng)) eligibleRolls += 1;
assert.ok(eligibleRolls > 9700 && eligibleRolls < 10300, `10% founder gate drifted: ${eligibleRolls}`);

const world = createFreshWorld(20260826);
const rng = createRng(11);
for (let index = 1; index <= 5000; index += 1) world.citizens[`citizen-${index}`] = makeCitizen(index, rng);

let businessesBuilt = 0;
while (businessesBuilt < 250) {
  const founder = findFounder(world, rng);
  if (!founder) break;
  const zone = businessesBuilt % 2 ? ZONES.COMMERCIAL : ZONES.INDUSTRIAL;
  const building = makeBuilding(businessesBuilt + 1, zone);
  world.buildings[building.id] = building;
  world.businesses[building.businessId] = establishBusiness(world, building, zone, founder, rng);
  businessesBuilt += 1;
}
assert.ok(businessesBuilt > 100, `Too few qualified founders: ${businessesBuilt}`);
assertBusinessInvariants(world);

const progression = createFreshWorld(44);
progression.city.roadTilesBuilt = 8;
assert.equal(claimMayorGoal(progression, "street-plan").changed, true);
progression.stats.population = 10;
assert.equal(claimMayorGoal(progression, "welcome-ten").changed, true);
progression.utilities.powerCapacity = 900;
progression.utilities.waterCapacity = 750;
assert.equal(claimMayorGoal(progression, "utility-ready").changed, true);
progression.businesses["business-test"] = { id: "business-test" };
assert.equal(claimMayorGoal(progression, "main-street").changed, true);
progression.day = 31;
progression.stats.netMonthlyCashFlow = 1;
assert.equal(claimMayorGoal(progression, "balanced-books").changed, true);
progression.stats.population = 100;
assert.equal(claimMayorGoal(progression, "town-century").changed, true);
assert.equal(progression.progression.totalRewards, 168000);
assert.equal(buyCityUpgrade(progression, "road-crew").changed, true);
assert.equal(getToolCost(progression, ZONES.ROAD), 96);
const roadFunds = progression.city.funds;
assert.equal(applyToolToTile(progression, 27, 20, ZONES.ROAD).changed, true);
assert.equal(roadFunds - progression.city.funds, 96);
assert.equal(deserializeWorld(serializeWorld(progression)).progression.purchasedUpgrades.includes("road-crew"), true);

const loaded = deserializeWorld(serializeWorld(world));
stepWorld(loaded, 360);
assert.ok(Object.keys(loaded.businesses).length > 100, "Stress fixture lost too many businesses");
assertBusinessInvariants(loaded);

const commercial = makeTaxWorld(ZONES.COMMERCIAL);
const industrial = makeTaxWorld(ZONES.INDUSTRIAL);
stepWorld(commercial, 1);
stepWorld(industrial, 1);
assert.ok(commercial.city.dailyRevenue > 0, "Commercial tax missing");
assert.equal(industrial.city.dailyRevenue, 0, "Industrial business incorrectly taxed");

console.log(JSON.stringify({ eligibleRolls, businessesBuilt, businessesAfterYear: Object.keys(loaded.businesses).length }));

function makeCitizen(index, random) {
  return {
    id: `citizen-${index}`, firstName: `Resident${index % 83}`, lastName: `Family${index % 127}`,
    age: 22 + index % 43, education: index % 11, health: 55 + index % 44, happiness: 40 + index % 60,
    ambition: 20 + index % 81, sociability: 20 + index % 80, cash: 250 + index % 3000,
    householdId: null, homeBuildingId: null, workplaceId: null, businessId: null, alive: true,
    lifeStage: "adult", partnerId: null, childrenIds: [], eventLog: [],
    entrepreneurPotential: rollEntrepreneurPotential(random), businessOwnedId: null, civicOccupation: null,
  };
}

function makeBuilding(index, zone) {
  return {
    id: `building-${index}`, businessId: `business-${index}`, x: index % 64, y: Math.floor(index / 64),
    kind: "workplace", type: zone === ZONES.INDUSTRIAL ? "factory" : "shop", zone, householdIds: [], capacity: 0,
    hasPower: true, hasWater: true, utilityGraceDays: 1000, utilityOutageDays: 0,
  };
}

function assertBusinessInvariants(target) {
  const names = Object.values(target.businesses).map((business) => business.name.toLowerCase());
  assert.equal(new Set(names).size, names.length, "Duplicate business name");
  for (const business of Object.values(target.businesses)) {
    const owner = target.citizens[business.ownerId];
    assert.ok(owner?.alive, `Missing living owner for ${business.id}`);
    assert.equal(owner.businessOwnedId, business.id);
    assert.ok(business.employees.includes(owner.id));
  }
}

function makeTaxWorld(zone) {
  const target = createFreshWorld(77);
  const founder = makeCitizen(1, createRng(1));
  founder.firstName = "Jack";
  founder.lastName = "Morris";
  founder.entrepreneurPotential = true;
  founder.ambition = 90;
  founder.education = 7;
  target.citizens[founder.id] = founder;
  const building = makeBuilding(1, zone);
  target.buildings[building.id] = building;
  target.businesses[building.businessId] = establishBusiness(target, building, zone, founder, createRng(8));
  recomputeStats(target);
  return target;
}
