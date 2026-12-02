import {
  INITIAL_SEED,
  MAP_HEIGHT,
  MAP_WIDTH,
  START_DAY,
  STARTING_FUNDS,
  START_YEAR,
  TOWN_NAME_PARTS,
  ZONES,
} from "../core/constants.js";
import { FIRST_NAMES, LAST_NAMES } from "../core/names.js";
import { createRng } from "../core/random.js";
import { clamp, createIdFactory } from "../core/utils.js";
import { ensureLandRegistry } from "../core/land.js";

export function createNewWorld(seed = INITIAL_SEED) {
  const rng = createRng(seed);
  const regionalRng = createRng((seed ^ 0x5f3759df) >>> 0);
  const townName = generateTownName(rng);
  const regionalTowns = generateRegionalTowns(regionalRng, townName);
  const ids = {
    citizen: createIdFactory("citizen"),
    household: createIdFactory("household"),
    building: createIdFactory("building"),
    business: createIdFactory("business"),
  };

  const world = {
    seed,
    day: START_DAY,
    timeOfDayHours: 8,
    pendingDayProgress: 8 / 24,
    year: START_YEAR,
    rngState: rng.state(),
    speed: 1,
    selectedTool: "inspect",
    hoveredTile: null,
    selectedTile: null,
    selectedEntity: null,
    map: createMap(seed),
    citizens: {},
    formerResidents: {},
    households: {},
    buildings: {},
    businesses: {},
    regionalTowns,
    externalOwners: generateExternalOwners(regionalRng, regionalTowns),
    utilities: {
      powerCapacity: 0,
      waterCapacity: 0,
      waterContamination: 0,
      powerDemand: 0,
      waterDemand: 0,
      poweredBuildings: 0,
      wateredBuildings: 0,
      sewageCapacity: 0,
      sewageDemand: 0,
      sewageBuildings: 0,
      monthlyFees: 0,
      importedWaterDemand: 0,
      importedSewageDemand: 0,
      dailyImportCost: 0,
      currentMonthImportCost: 0,
      lastMonthImportCost: 0,
      currentMonthResidentFees: 0,
      lastMonthResidentFees: 0,
      lastMonthBusinessFees: 0,
      currentMonthBusinessFees: 0,
      utilityRateMarkup: .05,
      powerRateMarkup: .05,
      waterRateMarkup: .05,
      sewageRateMarkup: .05,
    },
    government: {
      status: "Municipal Settlement",
    },
    civicGroups: [
      { id: "settlers-council", name: "Settlers Council", role: "residents", priority: "Affordable homes, reliable utilities, and fair taxes" },
      { id: "main-street-alliance", name: "Main Street Business Alliance", role: "business owners", priority: "Customers, road access, and sustainable operating costs" },
      { id: "workers-forum", name: "Workers and Families Forum", role: "workers", priority: "Secure jobs, manageable commutes, and healthy neighborhoods" },
    ],
    civicIntelligence: {
      approval: 55,
      businessConfidence: 50,
      topIssues: [],
      mandate: null,
      history: [],
    },
    policyOutcomes: {
      safety: 82,
      publicHealth: 78,
    },
    crime: {
      rate: 4,
      unresolved: 0,
      incidentsThisYear: 0,
      murdersThisYear: 0,
      policeCapacity: 0,
      recentIncidents: [],
      incidentArchive: [],
    },
    traffic: {
      version: 2,
      journeys: [],
      lastSpawnDay: 0,
    },
    progression: {
      claimedGoals: [],
      purchasedUpgrades: [],
      unlocksAnnounced: [],
      totalRewards: 0,
      peakPopulation: 0,
    },
    demand: {
      residential: 0.9,
      residentialLow: 0.9,
      residentialHigh: 0,
      commercial: 0.34,
      industrial: 0.42,
    },
    testing: null,
    city: {
      name: townName,
      funds: STARTING_FUNDS,
      // Legacy aliases remain while downstream systems migrate.
      taxRate: 0.012,
      commerceTaxRate: 0.025,
      propertyTaxMillage: 12,
      salesTaxRate: 2.5,
      salesTaxAuthority: true,
      taxableSalesBase: 0,
      lastMonthPropertyTax: 0,
      lastMonthSalesTax: 0,
      accruedPropertyTax: 0,
      accruedSalesTax: 0,
      creditScore: 72,
      loans: [],
      nextLoanId: 1,
      treasuryHistory: [],
      dailyRevenue: 0,
      dailyExpenses: 0,
      lastMonthRevenue: 0,
      lastMonthExpenses: 0,
      lastMonthResidentTax: 0,
      lastMonthCommerceTax: 0,
      accruedResidentTax: 0,
      accruedCommerceTax: 0,
      accruedRevenue: 0,
      accruedExpenses: 0,
      expansionLevel: 0,
      roadTilesBuilt: 0,
      reputation: {
        powerExpectation: 1,
        waterExpectation: 1,
        safetyExpectation: 1,
        sustainedPowerShortfallDays: 0,
        sustainedWaterShortfallDays: 0,
        sustainedSafetyShortfallDays: 0,
      },
    },
    settings: {
      infiniteMoney: false,
      unlockEverything: false,
      lockResidentMoveOuts: false,
    },
    stats: {
      population: 0,
      housingCapacity: 0,
      occupiedHomes: 0,
      jobs: 0,
      employedCitizens: 0,
      workingAgeCitizens: 0,
      unemploymentRate: 0,
      homeless: 0,
      averageHappiness: 0,
      medianWealth: 0,
      totalDebt: 0,
      monthlyDebtService: 0,
      netMonthlyCashFlow: 0,
      roadTiles: 0,
      birthsThisYear: 0,
      deathsThisYear: 0,
      businessOwners: 0,
      externalBusinessOwners: 0,
    },
    history: [],
    idState: ids,
  };

  carveStarterRoads(world.map);
  recomputeStats(world);
  world.rngState = rng.state();
  return world;
}

function createMap(seed) {
  const terrainPlan = createTerrainPlan(seed);
  const terrain = generateTerrain(terrainPlan);
  const tiles = [];
  for (let y = 0; y < MAP_HEIGHT; y += 1) {
    const row = [];
    for (let x = 0; x < MAP_WIDTH; x += 1) {
      row.push({ x, y, zone: ZONES.EMPTY, roadType: null, buildingId: null, locked: false, desirability: .5, landValue: .5, terrain: terrain[y][x].terrain, waterKind: terrain[y][x].waterKind, crimeRisk: 0, powerLine: false, undergroundCable: false, pipe: false, zonedDay: null, developmentInsight: null });
    }
    tiles.push(row);
  }
  const map = {
    width: MAP_WIDTH,
    height: MAP_HEIGHT,
    generatorVersion: 6,
    terrainPlan,
    tiles,
    // A compact first district leaves visible, purchasable plots around it.
    ownedBounds: { minX: 16, maxX: 47, minY: 12, maxY: 31 },
    utilityEntrance: { x: 32, y: 6 },
  };
  ensureLandRegistry(map);
  return map;
}

// Fixed-point seeded terrain: no platform APIs, time, or random global state.
// Every coordinate samples the same global shoreline function, so future chunks
// can be generated independently without discontinuities at their borders.
function generateTerrain(plan) {
  const terrain = Array.from({ length: MAP_HEIGHT }, (_, y) => Array.from({ length: MAP_WIDTH }, (_, x) => terrainSampleForMap(plan, x, y)));
  // Preserve a dry, connected starter district and the arterial entrance.
  for (let y = 3; y <= 31; y += 1) for (let x = 20; x <= 43; x += 1) terrain[y][x] = { terrain: "land", waterKind: null };
  return terrain;
}

function createTerrainPlan(seed) {
  // Topology comes first. Noise only perturbs a coastline that already has a
  // valid water source, buildable starter district, and navigable shore.
  const profiles = ["sheltered-bay", "estuary", "headland-coast"];
  for (let attempt = 0; attempt < 18; attempt += 1) {
    const planSeed = (seed + Math.imul(attempt + 1, 0x9e3779b9)) >>> 0;
    const plan = {
      seed,
      profile: profiles[Math.floor(hashNoise(11, 7, planSeed) * profiles.length)],
      coastX: 49 + Math.floor(hashNoise(23, 31, planSeed) * 5),
      harbourY: 15 + Math.floor(hashNoise(17, 29, planSeed) * 13),
      harbourDepth: 4 + Math.floor(hashNoise(41, 19, planSeed) * 5),
      headlandY: 8 + Math.floor(hashNoise(37, 41, planSeed) * 24),
      headlandWidth: 5 + Math.floor(hashNoise(13, 53, planSeed) * 6),
      riverSourceX: 45 + Math.floor(hashNoise(59, 61, planSeed) * 7),
      phase: hashNoise(71, 73, planSeed) * Math.PI * 2,
      variationSeed: planSeed,
      version: 6,
    };
    if (planSupportsStarter(plan)) return plan;
  }
  return {
    seed, profile: "sheltered-bay", coastX: 51, harbourY: 23, harbourDepth: 6,
    headlandY: 10, headlandWidth: 7, riverSourceX: 49, phase: 0, variationSeed: seed, version: 6,
  };
}

function planSupportsStarter(plan) {
  const samples = [];
  let nearbyWater = false;
  for (let y = 0; y < MAP_HEIGHT; y += 1) {
    for (let x = 0; x < MAP_WIDTH; x += 1) {
      const water = terrainSampleForMap(plan, x, y).terrain === "water";
      samples.push(water);
      if (water && x >= 44 && x <= 52 && y >= 10 && y <= 34) nearbyWater = true;
    }
  }
  const waterCount = samples.filter(Boolean).length;
  return nearbyWater
    && waterCount >= 210
    && waterCount <= 700
    && connectedEdgeWater(plan, samples, waterCount);
}

function connectedEdgeWater(plan, samples, waterCount) {
  const index = samples.findIndex((water, position) => water && (position % MAP_WIDTH === MAP_WIDTH - 1 || Math.floor(position / MAP_WIDTH) === 0 || Math.floor(position / MAP_WIDTH) === MAP_HEIGHT - 1));
  if (index < 0) return false;
  const visited = new Set([index]);
  const queue = [index];
  while (queue.length) {
    const point = queue.shift();
    const x = point % MAP_WIDTH;
    const y = Math.floor(point / MAP_WIDTH);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, next = ny * MAP_WIDTH + nx;
      if (nx < 0 || ny < 0 || nx >= MAP_WIDTH || ny >= MAP_HEIGHT || !samples[next] || visited.has(next)) continue;
      visited.add(next); queue.push(next);
    }
  }
  return visited.size === waterCount;
}

function terrainSample(plan, x, y) {
  const coast = coastlineAt(plan, y);
  const sea = x >= coast;
  if (sea) return { terrain: "water", waterKind: "coast" };
  // The estuary begins below the protected regional highway. This keeps its
  // channel connected to the sea instead of letting a mandatory road cut it in two.
  if (plan.profile === "estuary" && y >= 8 && y <= plan.harbourY) {
    const progress = (y - 8) / Math.max(1, plan.harbourY - 8);
    const riverCentre = lerp(plan.riverSourceX, coastlineAt(plan, plan.harbourY) - 1, progress)
      + (fractalValueNoise(y * .06, 0, plan.variationSeed ^ 0xc2b2ae35) - .5) * 2.4;
    const riverWidth = 1.25 + progress * 2.15;
    if (Math.abs(x - riverCentre) <= riverWidth) return { terrain: "water", waterKind: "river" };
  }
  return { terrain: "land", waterKind: null };
}

function terrainSampleForMap(plan, x, y) {
  if (x >= 20 && x <= 43 && y >= 3 && y <= 31) return { terrain: "land", waterKind: null };
  return terrainSample(plan, x, y);
}

function coastlineAt(plan, y) {
  const broad = (fractalValueNoise(y * .052, 0, plan.variationSeed ^ 0x27d4eb2d) - .5) * 5.2;
  const detail = Math.sin(y * .31 + plan.phase) * .85;
  const harbour = bell(y, plan.harbourY, 7.5) * plan.harbourDepth;
  const headland = plan.profile === "headland-coast" ? bell(y, plan.headlandY, plan.headlandWidth) * 4.8 : 0;
  const secondInlet = plan.profile === "sheltered-bay" ? bell(y, 35 - plan.harbourY * .22, 5.5) * 1.9 : 0;
  return plan.coastX + broad + detail - harbour - secondInlet + headland;
}

function bell(value, centre, radius) {
  const distance = (value - centre) / radius;
  return Math.exp(-distance * distance * 2);
}

function fractalValueNoise(x, y, seed) {
  let total = 0, amplitude = 1, frequency = 1, weight = 0;
  for (let octave = 0; octave < 3; octave += 1) {
    total += smoothValueNoise(x * frequency, y * frequency, seed + octave * 0x9e3779b9) * amplitude;
    weight += amplitude; amplitude *= .5; frequency *= 2;
  }
  return total / weight;
}

function smoothValueNoise(x, y, seed) {
  const x0 = Math.floor(x), y0 = Math.floor(y), tx = x - x0, ty = y - y0;
  const fade = value => value * value * (3 - 2 * value);
  const ax = fade(tx), ay = fade(ty);
  const top = lerp(hashNoise(x0, y0, seed), hashNoise(x0 + 1, y0, seed), ax);
  const bottom = lerp(hashNoise(x0, y0 + 1, seed), hashNoise(x0 + 1, y0 + 1, seed), ax);
  return lerp(top, bottom, ay);
}

function hashNoise(x, y, seed) {
  let value = (Math.imul(x, 0x1f123bb5) ^ Math.imul(y, 0x5f356495) ^ seed) >>> 0;
  value ^= value >>> 16; value = Math.imul(value, 0x7feb352d) >>> 0;
  value ^= value >>> 15; value = Math.imul(value, 0x846ca68b) >>> 0;
  return ((value ^ (value >>> 16)) >>> 0) / 0xffffffff;
}

function lerp(a, b, amount) { return a + (b - a) * amount; }

function generateTownName(rng) {
  return `${rng.pick(TOWN_NAME_PARTS.prefixes)}${rng.pick(TOWN_NAME_PARTS.suffixes)}`;
}

function generateRegionalTowns(rng, localName) {
  const names = new Set([localName.toLowerCase()]);
  const towns = [];
  while (towns.length < 4) {
    const name = generateTownName(rng);
    if (names.has(name.toLowerCase())) continue;
    names.add(name.toLowerCase());
    towns.push({ id: `regional-town-${towns.length + 1}`, name, access: "highway only" });
  }
  return towns;
}

function generateExternalOwners(rng, regionalTowns) {
  const used = new Set();
  return Array.from({ length: 12 }, (_, index) => {
    let firstName;
    let lastName;
    do {
      firstName = rng.pick(FIRST_NAMES);
      lastName = rng.pick(LAST_NAMES);
    } while (used.has(`${firstName} ${lastName}`));
    used.add(`${firstName} ${lastName}`);
    return { id: `external-owner-${index + 1}`, firstName, lastName, originTown: rng.pick(regionalTowns).name, external: true };
  });
}

function carveStarterRoads(map) {
  for (let x = 0; x < map.width; x += 1) {
    const highway = map.tiles[6][x];
    highway.zone = ZONES.ROAD;
    highway.roadType = "twoLane";
    highway.locked = true;
  }
  for (let x = 28; x <= 35; x += 1) {
    map.tiles[21][x].zone = ZONES.ROAD;
    map.tiles[21][x].roadType = "twoLane";
  }
  for (let y = 19; y <= 23; y += 1) {
    map.tiles[y][32].zone = ZONES.ROAD;
    map.tiles[y][32].roadType = "twoLane";
  }
  for (let y = 7; y <= 18; y += 1) {
    const connector = map.tiles[y][32];
    connector.zone = ZONES.ROAD;
    connector.roadType = "twoLane";
    connector.locked = true;
  }
  for (let y = 6; y <= 21; y += 1) map.tiles[y][32].pipe = true;
}

export function recomputeStats(world) {
  const citizens = Object.values(world.citizens).filter((citizen) => citizen.alive);
  const households = Object.values(world.households);
  const housedHouseholds = households.filter((household) => household.buildingId && world.buildings[household.buildingId] && !world.buildings[household.buildingId].underConstruction);
  const residentialBuildings = Object.values(world.buildings).filter((building) => building.kind === "residential" && !building.underConstruction);
  const businesses = Object.values(world.businesses).filter((business) => !world.buildings[business.buildingId]?.underConstruction);
  const workingAgeCitizens = citizens.filter((citizen) => citizen.lifeStage === "adult");
  const employedCitizens = workingAgeCitizens.filter((citizen) => {
    const business = citizen.businessId ? world.businesses[citizen.businessId] : null;
    return Boolean(business && business.employees.includes(citizen.id) && !world.buildings[business.buildingId]?.underConstruction);
  });

  world.stats.population = citizens.length;
  world.progression.peakPopulation = Math.max(world.progression.peakPopulation ?? 0, world.stats.population);
  world.stats.housingCapacity = residentialBuildings.reduce((sum, building) => sum + building.capacity, 0);
  world.stats.occupiedHomes = housedHouseholds.length;
  world.stats.jobs = businesses.reduce((sum, business) => sum + business.openJobs, 0);
  world.stats.employedCitizens = employedCitizens.length;
  world.stats.workingAgeCitizens = workingAgeCitizens.length;
  world.stats.unemploymentRate = workingAgeCitizens.length
    ? 1 - employedCitizens.length / workingAgeCitizens.length
    : 0;
  world.stats.homeless = households.filter((household) => !household.buildingId).length;
  world.stats.averageHappiness = citizens.length
    ? citizens.reduce((sum, citizen) => sum + citizen.happiness, 0) / citizens.length
    : 0;
  const wealths = households.map((household) => household.savings).sort((a, b) => a - b);
  world.stats.medianWealth = wealths.length ? wealths[Math.floor(wealths.length / 2)] : 0;
  world.stats.totalDebt = world.city.loans.reduce((sum, loan) => sum + Math.max(0, loan.remainingBalance), 0);
  world.stats.monthlyDebtService = world.city.loans.reduce(
    (sum, loan) => sum + (loan.remainingBalance > 0 ? loan.monthlyPayment : 0),
    0,
  );
  world.stats.netMonthlyCashFlow = world.city.lastMonthRevenue - world.city.lastMonthExpenses;
  world.stats.roadTiles = world.map.tiles.reduce(
    (total, row) => total + row.filter((tile) => tile.zone === ZONES.ROAD).length,
    0,
  );
  world.stats.businessOwners = citizens.filter((citizen) => citizen.businessOwnedId).length;
  world.stats.externalBusinessOwners = businesses.filter((business) => business.ownerExternal).length;
  recomputePolicyOutcomes(world);
  world.government.status = "Municipal Settlement";
}

function recomputePolicyOutcomes(world) {
  let safety = 82;
  let publicHealth = 78;
  safety -= (world.crime?.rate ?? 0) * .22 + (world.crime?.unresolved ?? 0) * .5;
  const prolongedOutages = Object.values(world.buildings).filter((building) => building.kind !== "service" && building.utilityGraceDays <= 0 && (!building.hasPower || !building.hasWater || !building.hasSewage)).length;
  const policeCoverage = Object.values(world.buildings).some((building) => building.type === "policeStation");

  // Unreliable basic services hurt wellbeing and safety, without introducing
  // postponed mature-theme occupations or underground-economy mechanics.
  if (prolongedOutages) {
    publicHealth -= Math.min(24, prolongedOutages * 3);
    safety -= Math.min(20, prolongedOutages * (policeCoverage ? 1 : 3));
  }

  world.policyOutcomes = {
    safety: clamp(safety, 0, 100),
    publicHealth: clamp(publicHealth, 0, 100),
  };
}
