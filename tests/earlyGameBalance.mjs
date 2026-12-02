import assert from "node:assert/strict";
import { ZONES } from "../src/core/constants.js";
import { deserializeWorld, serializeWorld } from "../src/core/serialize.js";
import { applyToolToTile, createFreshWorld, stepWorld } from "../src/sim/systems.js";

const idle = createFreshWorld(90210);
for (let x = 10; x < 40; x += 1) applyToolToTile(idle, x, 30, ZONES.ROAD);
const idleFunds = idle.city.funds;
stepWorld(idle, 1 / 1440);
assert.equal(idle.day, 1, "One in-game minute advanced a full calendar day");
assert.equal(Math.round(idle.timeOfDayHours * 60), 481, "One in-game minute did not advance the displayed clock");
stepWorld(idle, 90);
assert.ok(idleFunds - idle.city.funds < 15000, "An empty starter town drains cash too quickly");
assert.equal(idle.city.lastMonthRevenue, 0, "An empty town generated revenue without residents");
assert.equal(idle.utilities.lastMonthResidentFees, 0, "An empty town charged resident utility fees");
assert.equal(idle.utilities.lastMonthImportCost, 0, "An unused entrance pipe generated import costs");

const growing = createFreshWorld(90211);
applyToolToTile(growing, 28, 20, "powerPlant");
for (let x = 29; x <= 35; x += 1) applyToolToTile(growing, x, 20, "powerLine");
applyToolToTile(growing, 32, 21, "powerLine");
applyToolToTile(growing, 32, 22, "powerLine");
// Start at the real lakeshore beside x35, then bring the combined main back
// through the starter streets instead of relying on an invisible import pipe.
for (let x = 35; x >= 28; x -= 1) applyToolToTile(growing, x, 21, "pipe");
for (let x = 31; x >= 28; x -= 1) applyToolToTile(growing, x, 22, "powerLine");
for (let x = 33; x <= 35; x += 1) applyToolToTile(growing, x, 22, "powerLine");
for (let x = 28; x <= 35; x += 1) {
  if (x === 28) continue;
  applyToolToTile(growing, x, 20, ZONES.RESIDENTIAL);
  applyToolToTile(growing, x, 22, x % 3 === 0 ? ZONES.INDUSTRIAL : ZONES.COMMERCIAL);
}
stepWorld(growing, 180);
assert.ok(growing.stats.population >= 20, `Starter zoning failed to attract residents: ${growing.stats.population}`);
assert.ok(Object.keys(growing.businesses).length >= 1, "The starter economy never opened a workplace");
assert.ok(Object.values(growing.businesses).some((business) => business.ownerExternal), "No highway-linked outside owner entered the market");
assert.ok(growing.city.funds > 295000, `Starter economy lost too much cash: ${Math.round(growing.city.funds)}`);
assert.equal(growing.regionalTowns.length, 4);
assert.equal(new Set(growing.regionalTowns.map((town) => town.name)).size, 4);
const loaded = deserializeWorld(serializeWorld(growing));
assert.deepEqual(loaded.regionalTowns, growing.regionalTowns);

const layers = createFreshWorld(90212);
assert.equal(applyToolToTile(layers, 30, 21, "sidewalkRoad").changed, false, "Removed tools must be rejected");
const legacyRoad = layers.map.tiles.flat().find(tile => tile.zone === ZONES.ROAD && !tile.locked);
legacyRoad.roadType = "sidewalk";
const migrated = deserializeWorld(serializeWorld(layers));
assert.equal(migrated.map.tiles[legacyRoad.y][legacyRoad.x].roadType, "twoLane", "Old sidewalk streets must remain connected as normal roads");
legacyRoad.zone = "sidewalkRoad";
layers.selectedTool = "sidewalkRoad";
const olderSave = deserializeWorld(serializeWorld(layers));
assert.equal(olderSave.map.tiles[legacyRoad.y][legacyRoad.x].zone, ZONES.ROAD, "Legacy sidewalk zones must remain roads");
assert.equal(olderSave.selectedTool, "inspect", "A removed tool must not remain selected after loading");
legacyRoad.zone = ZONES.ROAD;
legacyRoad.roadType = "twoLane";
assert.equal(applyToolToTile(layers, 29, 20, ZONES.RESIDENTIAL).changed, true);
const tile = layers.map.tiles[20][29];
tile.pipe = true;
tile.powerLine = true;
assert.equal(applyToolToTile(layers, 29, 20, "bulldoze").changed, true);
assert.equal(tile.zone, ZONES.EMPTY);
assert.equal(tile.pipe, true, "Zone bulldozer removed plumbing");
assert.equal(tile.powerLine, true, "Zone bulldozer removed electricity");
assert.equal(applyToolToTile(layers, 29, 20, "bulldozePower").changed, true);
assert.equal(tile.pipe, true, "Electricity bulldozer removed plumbing");
assert.equal(tile.powerLine, false);
assert.equal(applyToolToTile(layers, 29, 20, "bulldozePipe").changed, true);
assert.equal(tile.pipe, false);

console.log(JSON.stringify({
  idleLoss: Math.round(idleFunds - idle.city.funds),
  population: growing.stats.population,
  businesses: Object.keys(growing.businesses).length,
  funds: Math.round(growing.city.funds),
  regionalTowns: growing.regionalTowns.map((town) => town.name),
}));
