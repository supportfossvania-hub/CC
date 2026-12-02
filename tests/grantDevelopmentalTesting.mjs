import fs from "node:fs/promises";
import path from "node:path";
import { FIRST_NAMES, LAST_NAMES } from "../src/core/names.js";
import { deserializeWorld, serializeWorld } from "../src/core/serialize.js";
import { recomputeStats } from "../src/sim/createWorld.js";
import { createFreshWorld } from "../src/sim/systems.js";
import { CITY_UPGRADES } from "../src/core/constants.js";

const appData = path.join(process.env.HOME, "Library", "Application Support", "civic-consequences");
const savePath = path.join(appData, "civic-consequences-developmental-testing.city");
await fs.mkdir(appData, { recursive: true });

let world;
try {
  world = deserializeWorld(await fs.readFile(savePath, "utf8"));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
  world = createFreshWorld(134651);
}

world.city.name = "Developmental Testing";
grantResidents(world, 2500);
world.city.funds = 1_000_000_000_000;
world.progression.peakPopulation = 1_000_000;
world.city.expansionLevel = 12;
world.progression.purchasedUpgrades = CITY_UPGRADES.map((upgrade) => upgrade.id);
world.testing = {
  mode: "developmental-sandbox",
  lockResidentMoveOuts: true,
  syntheticResidentRegistry: {
    count: 1_000_000_000,
    seed: 134651,
    format: "deterministic-name-registry-v1",
    note: "One billion named sandbox residents are generated deterministically on demand; 2,500 remain fully simulated objects for responsive simulation.",
  },
};
recomputeStats(world);
world.history.unshift({ day: world.day, type: "milestone", message: "Development testing grant: land access, town upgrades, protected residents, and $1 trillion treasury access enabled." });
await fs.writeFile(savePath, serializeWorld(world), "utf8");
console.log(`Developmental Testing granted ${world.stats.population} residents and civic unlocks.`);

function grantResidents(target, count) {
  const template = Object.values(target.citizens).find((citizen) => citizen.alive) ?? {
    age: 31, lifeStage: "adult", health: 75, happiness: 65, cash: 1800, education: 2, ambition: 52,
    interests: ["local jobs"], eventLog: ["Added for development testing."], criminalRecord: [],
  };
  let index = Object.keys(target.citizens).length;
  while (Object.values(target.citizens).filter((citizen) => citizen.alive).length < count) {
    const id = `development-grant-${index + 1}`;
    target.citizens[id] = {
      ...template,
      id,
      firstName: FIRST_NAMES[index % FIRST_NAMES.length],
      lastName: LAST_NAMES[Math.floor(index / FIRST_NAMES.length) % LAST_NAMES.length],
      householdId: null,
      homeBuildingId: null,
      businessId: null,
      workplaceId: null,
      businessOwnedId: null,
      civicOccupation: null,
      movedOutDay: null,
      alive: true,
      eventLog: ["Added for development testing."],
      criminalRecord: [],
    };
    index += 1;
  }
}
