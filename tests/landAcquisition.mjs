import assert from "node:assert/strict";
import { canBuyPlot, canSurveySector, ensureLandRegistry, getMapSectorSize } from "../src/core/land.js";
import { createFreshWorld } from "../src/sim/systems.js";
import { getExpansionCost, purchaseLandPlot, surveyLandSector } from "../src/sim/systems.js";

const world = createFreshWorld(24680);
world.city.funds = 5_000_000;
const land = ensureLandRegistry(world.map);
const initialOwned = land.ownedPlots.length;
const dimensions = getMapSectorSize(world.map);

const surveyTarget = [];
for (let y = 0; y < dimensions.height; y += 1) for (let x = 0; x < dimensions.width; x += 1) if (canSurveySector(world.map, x, y)) surveyTarget.push(x, y);
assert.ok(surveyTarget.length >= 2, "A fresh town needs at least one adjacent district to survey");
assert.equal(surveyLandSector(world, surveyTarget[0], surveyTarget[1]).changed, true, "Adjacent district survey failed");

let plotTarget = null;
for (let y = 0; y < Math.ceil(world.map.height / land.plotTiles); y += 1) {
  for (let x = 0; x < Math.ceil(world.map.width / land.plotTiles); x += 1) {
    if (canBuyPlot(world.map, x, y)) { plotTarget = [x, y]; break; }
  }
  if (plotTarget) break;
}
assert.ok(plotTarget, "No dry adjacent plot became available after survey");
const firstPrice = getExpansionCost(world);
assert.equal(purchaseLandPlot(world, ...plotTarget).changed, true, "Adjacent plot purchase failed");
assert.equal(land.ownedPlots.length, initialOwned + 1, "Plot purchase did not change authoritative ownership");
assert.ok(getExpansionCost(world) > firstPrice, "The next plot did not become more expensive");
console.log(JSON.stringify({ initialOwned, acquiredPlots: world.city.expansionLevel, nextPlotCost: getExpansionCost(world) }));
