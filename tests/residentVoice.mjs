import assert from "node:assert/strict";
import { buildRoleRequest, fallbackRoleResponse, isAcceptableRoleResponse } from "../src/sim/roleplay.js";
import { residentSiteOpinion } from "../src/sim/residentVoice.js";
import { refreshDevelopmentInsight } from "../src/sim/developmentBrief.js";
import { createPopulatedFixture } from "./populatedFixture.mjs";
import { BUILDING_TYPES } from "../src/core/constants.js";

const world = createPopulatedFixture();
// This fixture tests reliable utilities and a satisfied household. Noise has
// its own regression test and must not introduce a real complaint here.
for (const building of Object.values(world.buildings)) {
  if (building.type === BUILDING_TYPES.FACTORY) building.x += 100;
}
const employed = Object.values(world.citizens).filter((citizen) => citizen.alive && citizen.lifeStage === "adult" && citizen.businessId && citizen.homeBuildingId);
const settled = employed[0];
const affected = employed.find((citizen) => citizen.homeBuildingId !== settled.homeBuildingId);
assert.ok(settled && affected, "Voice test needs two employed residents in different homes");

settled.age = 48;
settled.happiness = 86;
settled.voiceProfile = { style: "formal", optimism: 82, directness: 45, slangAffinity: 5, verbosity: 62 };
const settledHome = world.buildings[settled.homeBuildingId];
Object.assign(settledHome, { hasPower: true, hasWater: true, hasSewage: true });
const settledHousehold = world.households[settled.householdId];
settledHousehold.savings = 12000;
settledHousehold.monthlyExpenses = 1200;

affected.age = 24;
affected.happiness = 34;
affected.voiceProfile = { style: "energetic", optimism: 58, directness: 80, slangAffinity: 95, verbosity: 58 };
const affectedHome = world.buildings[affected.homeBuildingId];
Object.assign(affectedHome, { hasPower: false, hasWater: true, hasSewage: true });
const affectedHousehold = world.households[affected.householdId];
affectedHousehold.savings = 9000;
affectedHousehold.monthlyExpenses = 1200;

const settledRequest = buildRoleRequest(world, "citizen", settled.id, "How have utilities been at home?");
const affectedRequest = buildRoleRequest(world, "citizen", affected.id, "How have utilities been at home?");
const settledReply = fallbackRoleResponse(world, settledRequest);
const affectedReply = fallbackRoleResponse(world, affectedRequest);
assert.match(settledReply, /working|dependable/i, "Satisfied resident did not acknowledge reliable service");
assert.doesNotMatch(settledReply, /unreliable|no power|outage/i, "Unaffected resident invented an outage");
assert.match(affectedReply, /power|electricity|unreliable/i, "Affected resident ignored their home outage");
assert.doesNotMatch(affectedReply, /^(Honestly|Look|Not gonna lie|Yeah),/i, "Direct resident answer added a personality flourish");
assert.notEqual(settledReply, affectedReply, "Contrasting residents produced the same voice");
assert.doesNotMatch(`${settledReply} ${affectedReply}`, /I care about|fix the basics|what matters/i);

const settledTile = world.map.tiles[settledHome.y][settledHome.x];
const affectedTile = world.map.tiles[affectedHome.y][affectedHome.x];
world.crime.recentIncidents = [];
const settledOpinion = residentSiteOpinion(world, settled, settledTile, settledHome, .7, "the site is operating under stable local conditions");
const affectedOpinion = residentSiteOpinion(world, affected, affectedTile, affectedHome, .7, "the connected electricity network has no safe capacity for another building");
assert.match(settledOpinion, /working|satisfied|don't have a problem|reliable/i, "House report forced negativity onto a satisfied resident");
assert.match(affectedOpinion, /power|electric|unreliable|failing/i, "House report omitted a personally experienced issue");

const sharedBuilding = Object.values(world.buildings).find((building) => {
  if (building.kind !== "residential") return false;
  const eligible = building.householdIds.flatMap((id) => world.households[id]?.members ?? []).filter((id) => world.citizens[id]?.age >= 13);
  return eligible.length >= 2;
});
assert.ok(sharedBuilding, "Shared-point test needs a home with two speaking residents");
sharedBuilding.hasPower = false;
const fallbackBusiness = Object.values(world.businesses)[0];
for (const householdId of sharedBuilding.householdIds) {
  const household = world.households[householdId];
  household.savings = 10000;
  household.monthlyExpenses = 1000;
  for (const citizenId of household.members) {
    const citizen = world.citizens[citizenId];
    if (citizen?.lifeStage === "adult" && !citizen.businessId) citizen.businessId = fallbackBusiness.id;
  }
}
const sharedTile = world.map.tiles[sharedBuilding.y][sharedBuilding.x];
const sharedBrief = refreshDevelopmentInsight(world, sharedTile, true);
const unchangedRevision = sharedBrief.revision;
const unchangedTexts = sharedBrief.opinions.map((opinion) => opinion.text);
const repeatedBrief = refreshDevelopmentInsight(world, sharedTile, true);
assert.equal(repeatedBrief.revision, unchangedRevision, "Unchanged inspection data regenerated a resident report");
assert.deepEqual(repeatedBrief.opinions.map((opinion) => opinion.text), unchangedTexts, "Unchanged inspection data rewrote resident opinions");
sharedBuilding.hasWater = false;
const changedBrief = refreshDevelopmentInsight(world, sharedTile, true);
assert.ok(changedBrief.revision > unchangedRevision, "A changed site condition did not update the inspection record");
sharedBuilding.hasWater = true;
assert.equal(sharedBrief.opinions.length, 2);
assert.equal(sharedBrief.opinions[0].point, "Power reliability");
assert.equal(sharedBrief.opinions[1].point, "Power reliability");
assert.notEqual(sharedBrief.opinions[0].text, sharedBrief.opinions[1].text, "Residents copied the same wording for a shared point");
for (const opinion of sharedBrief.opinions) {
  assert.ok(opinion.text.length <= 120, "Inspection comment is too long");
  assert.ok((opinion.text.match(/[.!?]/g) ?? []).length <= 1, "Inspection comment contains multiple sentences");
}

assert.match(settledRequest.prompt, /neutral and direct/i);
assert.match(buildRoleRequest(world, "citizen", settled.id).question, /What's wrong with this town\?/i);
assert.equal(isAcceptableRoleResponse("As an AI, I can summarize resident concerns."), false);
assert.equal(isAcceptableRoleResponse("This is one point. This is another point. This is a third point."), false);
assert.equal(isAcceptableRoleResponse(settledReply), true);

console.log(JSON.stringify({ settledReply, affectedReply, settledOpinion, affectedOpinion }));
