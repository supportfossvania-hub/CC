import assert from 'node:assert/strict';
import { advanceJourneys, journeyPosition, vehiclePoint } from '../src/sim/trafficMotion.js';

const route = Array.from({ length: 12 }, (_, x) => ({ x, y: 1 }));
const makeJourney = (elapsedSeconds = 0) => ({ route, elapsedSeconds, trafficRules: {
  side: 'right', originHoldSeconds: 1, destinationHoldSeconds: 2,
  homeHoldSeconds: 3, speedTilesPerSecond: .4,
} });

const parked = makeJourney(10000);
assert.equal(journeyPosition(parked).parkedHome, true, 'A completed car must remain parked, even long after its trip ends');
assert.equal(journeyPosition(makeJourney()).phase, 'origin', 'Cars should wait visibly at their origin');
const legacy = [{ route }, { route }];
for (let step = 0; step < 1200; step++) advanceJourneys(legacy, .1);
assert.ok(legacy.every(journey => journeyPosition(journey).parkedHome), 'Overlapping legacy starts must not freeze forever');
const saved = makeJourney(8.25);
assert.deepEqual(journeyPosition(JSON.parse(JSON.stringify(saved))), journeyPosition(saved), 'Save/reload must preserve position');
const beforePause = saved.elapsedSeconds;
advanceJourneys([saved], 0);
assert.equal(saved.elapsedSeconds, beforePause, 'Pause must freeze movement');
const intersection = makeJourney(6.2);
intersection.navigation = { plannedStops: [2] };
assert.equal(journeyPosition(intersection).waiting, true, 'A planned intersection must actually stop the car');
assert.equal(journeyPosition(intersection, 7).waiting, false, 'Cars must resume after their intersection stop');

for (const reverse of [false, true]) {
  const leader = makeJourney(6), follower = makeJourney(2);
  if (reverse) {
    leader.route = [...route].reverse();
    follower.route = [...route].reverse();
  }
  leader.trafficRules.speedTilesPerSecond = .3;
  follower.trafficRules.speedTilesPerSecond = .6;
  for (let step = 0; step < 200; step++) {
    const prior = follower.elapsedSeconds;
    advanceJourneys([follower, leader], .1);
    assert.ok(follower.elapsedSeconds >= prior, 'Following must never teleport a car backwards');
    const a = journeyPosition(leader), b = journeyPosition(follower);
    if (!a.stopped && !b.stopped) {
      const pa = vehiclePoint(a), pb = vehiclePoint(b);
      assert.ok(Math.abs(pa.x - pb.x) >= .68 - 1e-9, 'Cars must keep separation across tile boundaries');
    }
  }
}
const horizontal = makeJourney(), vertical = makeJourney();
horizontal.route = Array.from({ length: 11 }, (_, x) => ({ x, y: 5 }));
vertical.route = Array.from({ length: 11 }, (_, y) => ({ x: 5, y }));
for (let step = 0; step < 2000; step++) advanceJourneys([horizontal, vertical], .05);
assert.equal(journeyPosition(horizontal).parkedHome, true, 'Crossing traffic must be able to finish its trip');
assert.equal(journeyPosition(vertical).parkedHome, true, 'Crossing traffic must not remain gridlocked');
console.log('Traffic motion: parking, reload, pause, stops, crossings, and both-direction following passed.');
