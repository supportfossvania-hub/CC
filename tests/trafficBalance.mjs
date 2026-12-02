import assert from "node:assert/strict";
import { createPopulatedFixture } from "./populatedFixture.mjs";
import { updateTraffic } from "../src/sim/traffic.js";

const world = createPopulatedFixture();

const residents = Object.values(world.citizens);
const runAt = (population, hour) => {
  for (const [index, resident] of residents.entries()) {
    resident.alive = index < population;
    delete resident.nextTripDay;
    delete resident.lastTripSlot;
    delete resident.lastWorkTripDay;
  }
  world.timeOfDayHours = hour;
  world.traffic = { version: 1, journeys: [], lastUpdatedDay: 0 };
  updateTraffic(world);
  return world.traffic.journeys.length;
};

const tinyTown = runAt(12, 8);
const smallTown = runAt(80, 8);
const commute = runAt(360, 8);
const commuteJourneys = structuredClone(world.traffic.journeys);
const night = runAt(360, 2);

assert.ok(tinyTown <= 12, "A tiny town cannot have more drivers than residents");
assert.ok(smallTown <= commute, "Traffic should scale with demand instead of ignoring population");
assert.ok(night <= commute, "Night traffic should be lower than commute-hour traffic");
const reserved = new Set();
for (const journey of commuteJourneys) {
  const reserve = (from, to, side, target) => {
    const direction = side === 'left' ? -1 : 1;
    const curb = to.x !== from.x ? ((to.x-from.x)*direction > 0 ? 'south' : 'north') : ((to.y-from.y)*direction > 0 ? 'west' : 'east');
    const key = `${target.x},${target.y}:${curb}`;
    assert.ok(!reserved.has(key), `Two cars reserved the same physical curb: ${key}`);
    reserved.add(key);
  };
  reserve(journey.route[0], journey.route[1], journey.trafficRules.originParkingSide, journey.route[0]);
  reserve(journey.route.at(-2), journey.route.at(-1), journey.trafficRules.parkingSide, journey.route.at(-1));
}
assert.ok(commute < residents.filter(resident => resident.alive && resident.age >= 18).length, "Residents should not all leave together");

for (const [index, resident] of residents.entries()) resident.alive = index < 40;
world.timeOfDayHours = 9;
const sampleRoute = world.traffic.journeys[0]?.route ?? [{ x: 25, y: 16 }, { x: 26, y: 16 }];
world.traffic = {
  version: 1,
  lastUpdatedDay: world.day,
  journeys: Array.from({ length: 50 }, (_, index) => ({
    id: residents[index % residents.length].id,
    residentId: residents[index % residents.length].id,
    route: sampleRoute,
    trafficRules: { side: "right", stopIndexes: [0, 1] },
  })),
};
updateTraffic(world);
assert.equal(new Set(world.traffic.journeys.map(journey => journey.residentId)).size, world.traffic.journeys.length, "Legacy saves must not duplicate a resident's vehicle");
assert.ok(world.traffic.journeys.every(journey => world.citizens[journey.residentId]?.alive), "Legacy traffic must belong to living residents");

for (const resident of residents) {
  resident.alive = true;
  resident.age = 12;
}
world.timeOfDayHours = 12;
world.traffic = { version: 2, journeys: [], lastSpawnDay: 0 };
updateTraffic(world);
assert.equal(world.traffic.journeys.length, 0, "Children must not start driving trips");

for (const resident of residents) resident.age = 35;
world.timeOfDayHours = 2;
world.traffic = { version: 2, journeys: [], lastSpawnDay: 0 };
updateTraffic(world);
assert.equal(world.traffic.journeys.length, 0, "Ordinary work and shopping trips must not start overnight");

const returningResident = residents[0];
world.timeOfDayHours = 12;
world.traffic = { version: 2, journeys: [{ residentId: returningResident.id, route: sampleRoute, readyForCleanup: true }], lastSpawnDay: 0 };
updateTraffic(world);
assert.ok(returningResident.nextTripDay >= world.day + 60 / 1440, "Returning residents need time at home before another trip");
assert.ok(!world.traffic.journeys.some(journey => journey.residentId === returningResident.id), "A completed trip must not immediately restart");
const lastCheck = world.traffic.lastSpawnDay;
world.pendingDayProgress += 16 / 1440;
updateTraffic(world);
assert.ok(world.traffic.lastSpawnDay > lastCheck, "Departure checks must run within a day, not only when the date changes");
world.timeOfDayHours = 2;
const restDeadline = world.day - .1;
returningResident.nextTripDay = restDeadline;
world.traffic = { version: 3, journeys: [{ residentId: returningResident.id, route: sampleRoute, readyForCleanup: true, homeRestUntil: restDeadline }], lastSpawnDay: 0 };
updateTraffic(world);
assert.equal(returningResident.nextTripDay, restDeadline, "Panning away must not restart a resident's rest period");

console.log(JSON.stringify({ tinyTown, smallTown, commute, night }));
