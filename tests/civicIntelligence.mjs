import assert from "node:assert/strict";
import { createPopulatedFixture } from "./populatedFixture.mjs";
import { respondToCivicMandate } from "../src/sim/civicIntelligence.js";
import { stepWorld } from "../src/sim/systems.js";

const world = createPopulatedFixture();
assert.ok(world.civicIntelligence.mandate, "Monthly resident agents did not create a mandate");
assert.equal(world.civicIntelligence.topIssues.length, 3, "Civic issue ranking is incomplete");
assert.ok(world.civicIntelligence.approval >= 5 && world.civicIntelligence.approval <= 95, "Approval is out of bounds");

const fundsBefore = world.city.funds;
const approvalBefore = world.civicIntelligence.approval;
const firstMandateId = world.civicIntelligence.mandate.id;
const outcome = respondToCivicMandate(world, "target");
assert.equal(outcome.changed, true, "Targeted civic response failed");
assert.ok(world.city.funds < fundsBefore, "Civic response did not cost city funds");
assert.ok(world.civicIntelligence.approval > approvalBefore, "Civic response did not affect approval");
assert.ok(world.civicIntelligence.mandate.resolvedDay, "Mandate was not resolved");

stepWorld(world, 60);
assert.notEqual(world.civicIntelligence.mandate.id, firstMandateId, "Resident agents did not form a new monthly mandate");
console.log("civic intelligence assertions passed");
