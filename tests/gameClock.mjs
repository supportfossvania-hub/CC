import assert from 'node:assert/strict';
import { createFreshWorld, stepWorld } from '../src/sim/systems.js';
import { formatGameDate } from '../src/core/utils.js';
import { serializeWorld, deserializeWorld } from '../src/core/serialize.js';

const world = createFreshWorld(823);
stepWorld(world, 1 / 1440);
assert.match(formatGameDate(world), /8:01 AM$/, 'The first minute must appear without a floating-point delay');
stepWorld(world, 958 / 1440);
assert.equal(world.day, 1);
assert.match(formatGameDate(world), /11:59 PM$/);
const loaded = deserializeWorld(serializeWorld(world));
stepWorld(loaded, 1 / 1440);
assert.equal(loaded.day, 2, 'The calendar must advance at midnight');
assert.match(formatGameDate(loaded), /12:00 AM$/);
stepWorld(loaded, .5);
assert.match(formatGameDate(loaded), /12:00 PM$/);
console.log('Clock: minute display, midnight, noon, and reload passed.');
