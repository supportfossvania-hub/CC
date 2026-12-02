import assert from 'node:assert/strict';
import { ZONES, BUILDING_TYPES } from '../src/core/constants.js';
import { roadRoute, updateTraffic } from '../src/sim/traffic.js';
import { journeyPosition, vehiclePoint } from '../src/sim/trafficMotion.js';

function fixture(open) {
  return { seed: 91, day: 1, pendingDayProgress: .5, timeOfDayHours: 12,
    map: { width: 10, height: 3, tiles: Array.from({length:3}, (_, y) => Array.from({length:10}, (_, x) => ({ x,y,zone:y===1?ZONES.ROAD:ZONES.EMPTY }))) },
    buildings: { home: {id:'home',x:0,y:0}, shop: {id:'shop',x:9,y:0,type:BUILDING_TYPES.SHOP,businessId:'business'} },
    businesses: open ? { business: {id:'business',buildingId:'shop'} } : {},
    citizens: Object.fromEntries(Array.from({length:64}, (_, i) => [`resident-${i}`, {id:`resident-${i}`,firstName:`Resident ${i}`,lastName:`Family ${i}`,alive:true,age:30,homeBuildingId:'home'}])),
  };
}
const closed = fixture(false);
const route = roadRoute(closed, {x:0,y:1}, {x:9,y:1});
assert.deepEqual(route[0], {x:0,y:1});
assert.deepEqual(route.at(-1), {x:9,y:1});
for(let slot=48;slot<80;slot++) {
  closed.pendingDayProgress = slot/96;
  closed.timeOfDayHours = slot/4;
  updateTraffic(closed);
}
assert.equal(closed.traffic.journeys.length, 0, 'An empty shop must not attract shopping trips');
const open = fixture(true);
for(let slot=48;slot<60 && !open.traffic?.journeys.length;slot++) {
  open.pendingDayProgress=slot/96; open.timeOfDayHours=slot/4; updateTraffic(open);
}
assert.ok(open.traffic.journeys.length > 0, 'An operating shop should attract errands');
assert.ok(open.traffic.journeys.every(j => j.purpose === 'errand'));
const original = open.traffic.journeys[0];
original.elapsedSeconds = 10000;
original.homeRestUntil = 0;
const parked = vehiclePoint(journeyPosition(original), original.trafficRules);
let replacement;
for(let day=2;day<8 && !replacement;day++) {
  open.day=day;
  for(let slot=48;slot<80;slot++) {
    open.pendingDayProgress=slot/96; open.timeOfDayHours=slot/4; updateTraffic(open);
    const current=open.traffic.journeys.find(j=>j.id===original.id);
    if(current!==original) { replacement=current; break; }
  }
}
assert.ok(replacement, 'A resident should be able to reuse a car parked at home');
assert.deepEqual(vehiclePoint(journeyPosition(replacement), replacement.trafficRules), parked, 'A new trip must start at the occupied home curb');
console.log('Trip decisions: exact endpoints, operating shops, and home parking reuse passed.');
