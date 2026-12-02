import assert from "node:assert/strict";
import { serializeWorld, deserializeWorld } from "../src/core/serialize.js";
import { createFreshWorld } from "../src/sim/systems.js";

function terrainSignature(world) {
  return world.map.tiles.flat().map((tile) => tile.terrain === "water" ? "~" : ".").join("");
}

const seed = 184467;
const first = createFreshWorld(seed);
const second = createFreshWorld(seed);
const differentSeed = createFreshWorld(seed + 1);
const waterTiles = first.map.tiles.flat().filter((tile) => tile.terrain === "water");

assert.equal(first.map.generatorVersion, 6, "New maps must record their terrain generator version");
assert.equal(terrainSignature(first), terrainSignature(second), "The same seed must generate the same terrain");
assert.notEqual(terrainSignature(first), terrainSignature(differentSeed), "Different seeds should not share the same terrain");
assert.ok(waterTiles.length >= 210 && waterTiles.length <= 700, `Water coverage is outside the generator budget: ${waterTiles.length}`);
assert.ok(waterTiles.some((tile) => tile.x === 0 || tile.y === 0 || tile.x === first.map.width - 1 || tile.y === first.map.height - 1), "The main water source must connect to a map edge");
assert.ok(waterTiles.some((tile) => (
  tile.x >= first.map.ownedBounds.minX - 2 && tile.x <= first.map.ownedBounds.maxX + 2
  && tile.y >= first.map.ownedBounds.minY - 2 && tile.y <= first.map.ownedBounds.maxY + 2
)), "The starting land needs a nearby water source for plumbing");

// The initial district remains buildable. The regional highway may bridge water
// beyond it, so it never cuts the generated coastline into fake dry land.
for (let y = 3; y <= 31; y += 1) {
  for (let x = 20; x <= 43; x += 1) {
    assert.equal(first.map.tiles[y][x].terrain, "land", `Starter tile ${x},${y} generated as water`);
  }
}
assert.equal(first.map.tiles[6][32].terrain, "land", "The regional entrance must meet dry starter land");

const loaded = deserializeWorld(serializeWorld(first));
assert.equal(terrainSignature(loaded), terrainSignature(first), "Save/load changed generated terrain");
assert.equal(loaded.map.generatorVersion, 6, "Save/load lost the generator version");

const blankLegacySave = createFreshWorld(seed);
blankLegacySave.map.generatorVersion = 5;
blankLegacySave.map.terrainPlan.version = 5;
const upgradedBlankSave = deserializeWorld(serializeWorld(blankLegacySave));
assert.equal(upgradedBlankSave.map.generatorVersion, 6, "Empty legacy saves did not receive the improved terrain");
assert.equal(terrainSignature(upgradedBlankSave), terrainSignature(first), "Empty legacy terrain upgrade changed the save seed result");

function connectedWaterCount(world) {
  const { width, height, tiles } = world.map;
  const start = tiles.flat().find((tile) => tile.terrain === "water");
  const queue = [start];
  const visited = new Set([`${start.x},${start.y}`]);
  while (queue.length) {
    const tile = queue.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const next = tiles[tile.y + dy]?.[tile.x + dx];
      if (!next || next.terrain !== "water" || visited.has(`${next.x},${next.y}`)) continue;
      visited.add(`${next.x},${next.y}`);
      queue.push(next);
    }
  }
  assert.ok([...visited].some((coordinate) => {
    const [x, y] = coordinate.split(",").map(Number);
    return x === 0 || y === 0 || x === width - 1 || y === height - 1;
  }), "Water must remain connected to a map edge");
  return visited.size;
}

const profiles = new Set();
for (let sampleSeed = 1; sampleSeed <= 96; sampleSeed += 1) {
  const sample = createFreshWorld(sampleSeed);
  const sampleWater = sample.map.tiles.flat().filter((tile) => tile.terrain === "water");
  profiles.add(sample.map.terrainPlan.profile);
  assert.ok(sampleWater.length >= 210 && sampleWater.length <= 700, `Seed ${sampleSeed} has invalid water coverage`);
  assert.equal(connectedWaterCount(sample), sampleWater.length, `Seed ${sampleSeed} produced disconnected water`);
  assert.ok(sampleWater.some((tile) => tile.x >= 44 && tile.x <= 52 && tile.y >= 10 && tile.y <= 34), `Seed ${sampleSeed} has no usable starter shoreline`);
}
assert.ok(profiles.size >= 3, "Seed sampling did not produce all terrain archetypes");

console.log(JSON.stringify({
  generatorVersion: first.map.generatorVersion,
  waterTiles: waterTiles.length,
  mapTiles: first.map.width * first.map.height,
  profiles: [...profiles],
}));
