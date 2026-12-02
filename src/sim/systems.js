import {
  BUILDING_TYPES,
  DEVELOPMENT_THRESHOLDS,
  BASE_EXPANSION_COST,
  CITY_UPGRADES,
  DAYS_PER_MONTH,
  LOAN_PRODUCTS,
  MAYOR_GOALS,
  TOOL_DEFS,
  MONTHS_PER_YEAR,
  START_YEAR,
  ZONES,
  ZONE_COSTS,
} from "../core/constants.js";
import { createRng } from "../core/random.js";
import { FIRST_NAMES, LAST_NAMES } from "../core/names.js";
import { average, clamp, dayToDateLabel } from "../core/utils.js";
import { canBuyPlot, canSurveySector, ensureLandRegistry, getMapSectorSize, getPlotBounds, getSectorForPlot, isTileOwned as mapTileOwned, recomputeOwnedBounds } from "../core/land.js";
import { createNewWorld, recomputeStats } from "./createWorld.js";
import { establishBusiness, findExternalFounder, findFounder, rollEntrepreneurPotential, transferOrCloseBusiness } from "./businesses.js";
import { updateCivicIntelligence } from "./civicIntelligence.js";
import { rollInterests } from "./interests.js";
import { refreshDevelopmentInsight } from "./developmentBrief.js";
import { voiceProfileFromCitizen } from "./residentVoice.js";
import { dispatchPolice, updatePoliceResponses, updateTraffic } from "./traffic.js";
import { industrialNoiseAt } from "./environment.js";

export function stepWorld(world, days = 1) {
  const rng = createRng(world.rngState);
  const elapsedDays = Math.max(0, Number(days) || 0);
  const advancedHours = (world.timeOfDayHours ?? 8) + elapsedDays * 24;
  const fullDays = Math.floor((advancedHours + 1e-9) / 24);
  world.timeOfDayHours = Math.max(0, advancedHours - fullDays * 24);
  world.pendingDayProgress = world.timeOfDayHours / 24;
  for (let count = 0; count < fullDays; count += 1) {
    world.day += 1;
    const calendarYear = START_YEAR + Math.floor((world.day - 1) / (DAYS_PER_MONTH * MONTHS_PER_YEAR));
    if (calendarYear !== world.year) {
      world.year = calendarYear;
      world.stats.birthsThisYear = 0;
      world.stats.deathsThisYear = 0;
      if (world.crime) {
        world.crime.incidentsThisYear = 0;
        world.crime.murdersThisYear = 0;
      }
    }
    advanceConstruction(world, rng);
    updateUtilityNetworks(world);
    simulateDailyCitizenNeeds(world, rng);
    simulateDailyEconomy(world, rng);
    if (world.day % 7 === 0) {
      recomputeStats(world);
      announceUnlocks(world);
      refreshDemand(world);
      growDemandDrivenBuildings(world, rng);
      rebalanceEmployment(world, rng);
      updateLandValues(world);
      updateTraffic(world);
    }
    if (world.day % DAYS_PER_MONTH === 0) {
      recomputeStats(world);
      announceUnlocks(world);
      simulateMonthlyHouseholdFinances(world, rng);
      serviceCityDebt(world);
      closeCityLedger(world);
      ageCitizens(world, rng);
      simulateMonthlyCrime(world, rng);
      updatePoliceResponses(world);
      refreshDemand(world);
      updateCivicIntelligence(world);
      world.history.push(snapshotMetrics(world));
      world.city.treasuryHistory.push({
        day: world.day,
        funds: world.city.funds,
      });
      if (world.history.length > 48) {
        world.history.shift();
      }
      if (world.city.treasuryHistory.length > 48) {
        world.city.treasuryHistory.shift();
      }
    }
  }
  recomputeStats(world);
  updatePoliceResponses(world);
  updateTraffic(world);
  world.rngState = rng.state();
}

function announceUnlocks(world) {
  world.progression.unlocksAnnounced ??= [];
  if (world.stats.population >= 250 && !world.progression.unlocksAnnounced.includes("high-density")) {
    world.progression.unlocksAnnounced.push("high-density");
    world.history.push({ day: world.day, type: "milestone", message: "High-Density Residential unlocked: city growth now supports apartment development with greater housing and utility demand. Police Station is also available under Services." });
  }
}

export function applyToolToTile(world, x, y, tool) {
  const tile = world.map.tiles[y]?.[x];
  if (!tile) {
    return { changed: false, message: "Invalid tile." };
  }
  if (tool === "inspect") {
    world.selectedTile = { x, y };
    return { changed: false, message: `Inspecting tile ${x}, ${y}.` };
  }
  const toolDefinition = TOOL_DEFS.find((candidate) => candidate.id === tool);
  if (!toolDefinition) return { changed: false, message: "That build tool is unavailable." };
  if (toolDefinition?.unlockPopulation && !world.settings?.unlockEverything && world.stats.population < toolDefinition.unlockPopulation) return { changed: false, message: `${toolDefinition.label} unlocks at ${toolDefinition.unlockPopulation.toLocaleString()} residents.` };
  if (toolDefinition?.unlockExpansion && !world.settings?.unlockEverything && world.city.expansionLevel < toolDefinition.unlockExpansion) return { changed: false, message: `Purchase ${toolDefinition.unlockExpansion} land expansions to unlock this service.` };
  if (tile.locked) {
    return { changed: false, message: "The regional highway is controlled by the transport authority." };
  }
  if (!isTileOwned(world, x, y)) {
    return { changed: false, message: "That land is outside the town limits. Purchase an expansion first." };
  }
  if (["bulldoze", "bulldozePower", "bulldozePipe"].includes(tool)) return bulldozeLayer(world, tile, tool);
  if (["pipe", "powerLine", "undergroundCable"].includes(tool)) return placeInfrastructure(world, tile, tool);
  if ([BUILDING_TYPES.POWER_PLANT, BUILDING_TYPES.WATER_TOWER, BUILDING_TYPES.POLICE_STATION, BUILDING_TYPES.BASIC_WATER_FILTER, BUILDING_TYPES.SEWAGE_OUTFALL, BUILDING_TYPES.ADVANCED_WATER_TREATMENT].includes(tool)) {
    return placeUtilityBuilding(world, tile, tool);
  }
  if (tile.terrain === "water") return { changed: false, message: "Roads and zones require dry land." };
  if (tile.zone === tool) {
    return { changed: false, message: "Tile already set." };
  }
  if (tile.buildingId) {
    return { changed: false, message: "Bulldoze the building first." };
  }
  if (tool === ZONES.ROAD && tile.zone !== ZONES.EMPTY) {
    return { changed: false, message: "Bulldoze the existing zone before building a road." };
  }
  if ([ZONES.RESIDENTIAL_LOW, ZONES.RESIDENTIAL_HIGH, ZONES.COMMERCIAL, ZONES.INDUSTRIAL].includes(tool) && tile.zone === ZONES.ROAD) {
    return { changed: false, message: "Roads cannot be zoned. Bulldoze the road first." };
  }
  if ([ZONES.RESIDENTIAL_LOW, ZONES.RESIDENTIAL_HIGH, ZONES.COMMERCIAL, ZONES.INDUSTRIAL].includes(tool) && !hasRoadAccess(world, x, y)) {
    return { changed: false, message: "Zones must be directly beside a street, one tile deep." };
  }
  const cost = getToolCost(world, tool);
  if (!canAfford(world, cost)) {
    return { changed: false, message: "Insufficient city funds. Open Finance to consider a loan." };
  }
  spendCityFunds(world, cost);
  tile.zone = tool;
  tile.roadType = tile.zone === ZONES.ROAD ? "twoLane" : null;
  tile.zonedDay = [ZONES.RESIDENTIAL_LOW, ZONES.RESIDENTIAL_HIGH, ZONES.COMMERCIAL, ZONES.INDUSTRIAL].includes(tool) ? world.day : null;
  if (tool === ZONES.ROAD) world.city.roadTilesBuilt += 1;
  world.selectedTile = { x, y };
  refreshDemand(world);
  if ([ZONES.RESIDENTIAL_LOW, ZONES.RESIDENTIAL_HIGH, ZONES.COMMERCIAL, ZONES.INDUSTRIAL].includes(tool)) refreshDevelopmentInsight(world, tile, true);
  return { changed: true, message: `Placed ${tool}.` };
}

export function createFreshWorld(seed) {
  return createNewWorld(seed);
}

export function getToolCost(world, tool) {
  const base = ZONE_COSTS[tool] ?? 0;
  return tool === ZONES.ROAD && world.progression.purchasedUpgrades.includes("road-crew") ? Math.round(base * 0.8) : base;
}

export function getGoalProgress(world, goalId) {
  const goal = MAYOR_GOALS.find((candidate) => candidate.id === goalId);
  if (!goal) return 0;
  if (goal.metric === "roads") return world.city.roadTilesBuilt;
  if (goal.metric === "population") return world.stats.population;
  if (goal.metric === "utilities") return Number(world.utilities.powerCapacity > 0) + Number(world.utilities.waterCapacity > 0);
  if (goal.metric === "businesses") return Object.keys(world.businesses).length;
  if (goal.metric === "positiveMonth") return Number(world.day >= DAYS_PER_MONTH && world.stats.netMonthlyCashFlow > 0);
  return 0;
}

export function claimMayorGoal(world, goalId) {
  const index = MAYOR_GOALS.findIndex((goal) => goal.id === goalId);
  const goal = MAYOR_GOALS[index];
  if (!goal) return { changed: false, message: "That objective does not exist." };
  if (world.progression.claimedGoals.includes(goal.id)) return { changed: false, message: "That reward was already claimed." };
  if (index > 0 && !world.progression.claimedGoals.includes(MAYOR_GOALS[index - 1].id)) return { changed: false, message: "Complete the previous mayor objective first." };
  if (getGoalProgress(world, goal.id) < goal.target) return { changed: false, message: "That objective is not complete yet." };
  world.progression.claimedGoals.push(goal.id);
  world.progression.totalRewards += goal.reward;
  world.city.funds += goal.reward;
  world.history.push({ day: world.day, type: "milestone", message: `${goal.name} completed. The settlement received ${goal.reward.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })}.` });
  return { changed: true, reward: goal.reward, message: `${goal.name} complete. Reward collected!` };
}

export function buyCityUpgrade(world, upgradeId) {
  const upgrade = CITY_UPGRADES.find((candidate) => candidate.id === upgradeId);
  if (!upgrade) return { changed: false, message: "That upgrade does not exist." };
  if (world.progression.purchasedUpgrades.includes(upgrade.id)) return { changed: false, message: `${upgrade.name} is already active.` };
  if (!canAfford(world, upgrade.cost)) return { changed: false, message: `The treasury needs ${upgrade.cost.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })}.` };
  spendCityFunds(world, upgrade.cost);
  world.progression.purchasedUpgrades.push(upgrade.id);
  if (upgrade.id === "utility-engineering") {
    for (const building of Object.values(world.buildings)) {
      if ([BUILDING_TYPES.POWER_PLANT, BUILDING_TYPES.WATER_TOWER, BUILDING_TYPES.BASIC_WATER_FILTER, BUILDING_TYPES.SEWAGE_OUTFALL, BUILDING_TYPES.ADVANCED_WATER_TREATMENT].includes(building.type)) building.capacity = Math.round(building.capacity * 1.25);
    }
    updateUtilityNetworks(world);
  }
  refreshDemand(world);
  world.history.push({ day: world.day, type: "upgrade", message: `${upgrade.name} is now active.` });
  return { changed: true, message: `${upgrade.name} purchased.` };
}

export function applyToolStroke(world, points, tool) {
  const fundsBefore = world.city.funds;
  const unique = new Map(points.map((point) => [`${point.x},${point.y}`, point]));
  let changed = 0;
  let lastMessage = "No valid tiles in that line.";
  for (const point of unique.values()) {
    const result = applyToolToTile(world, point.x, point.y, tool);
    if (result.changed) changed += 1;
    lastMessage = result.message;
  }
  recomputeStats(world);
  if (changed) {
    const cost = fundsBefore - world.city.funds;
    return { changed: true, message: `Built ${changed} tile${changed === 1 ? "" : "s"} for ${cost.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })}.` };
  }
  return { changed: false, message: lastMessage };
}

export function getExpansionCost(world) {
  // Plot prices compound deliberately so the early treasury cannot buy its way
  // through six districts before the town has a functioning tax base.
  return Math.round(BASE_EXPANSION_COST * Math.pow(1.42, world.city.expansionLevel));
}

export function getSurveyCost(world) {
  const surveyed = ensureLandRegistry(world.map).surveyedSectors.length;
  return 12000 + surveyed * 7000;
}

export function surveyLandSector(world, sectorX, sectorY) {
  if (!canSurveySector(world.map, sectorX, sectorY)) return { changed: false, message: "Only districts beside land you already own can be surveyed." };
  const cost = getSurveyCost(world);
  if (!canAfford(world, cost)) return { changed: false, message: "The treasury cannot fund this district survey." };
  spendCityFunds(world, cost);
  ensureLandRegistry(world.map).surveyedSectors.push(`${sectorX},${sectorY}`);
  world.history.push({ day: world.day, type: "civic", message: `Surveyed district ${sectorX + 1}-${sectorY + 1} for ${cost.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })}.` });
  return { changed: true, message: "District surveyed. Individual plots are now available for purchase." };
}

export function purchaseLandPlot(world, plotX, plotY) {
  if (!canBuyPlot(world.map, plotX, plotY)) return { changed: false, message: "Plots must be dry, surveyed, and directly beside land you already own." };
  const cost = getExpansionCost(world);
  if (!canAfford(world, cost)) return { changed: false, message: "The treasury cannot fund this land purchase." };
  spendCityFunds(world, cost);
  ensureLandRegistry(world.map).ownedPlots.push(`${plotX},${plotY}`);
  recomputeOwnedBounds(world.map);
  world.city.expansionLevel += 1;
  const plot = getPlotBounds(world.map, plotX, plotY);
  world.history.push({ day: world.day, type: "civic", message: `Acquired plot ${plot.minX}-${plot.maxX}, ${plot.minY}-${plot.maxY} for ${cost.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })}.` });
  return { changed: true, message: "Land acquired. The new plot is available for roads and zoning." };
}

export function expandTownLimits(world) {
  // Compatibility entry point for older saves/tests. The UI now opens the map
  // overview, but scripted callers still receive one valid adjacent purchase.
  const land = ensureLandRegistry(world.map);
  for (let y = 0; y < Math.ceil(world.map.height / land.plotTiles); y += 1) {
    for (let x = 0; x < Math.ceil(world.map.width / land.plotTiles); x += 1) {
      if (canBuyPlot(world.map, x, y)) return purchaseLandPlot(world, x, y);
    }
  }
  const dimensions = getMapSectorSize(world.map);
  for (let y = 0; y < dimensions.height; y += 1) for (let x = 0; x < dimensions.width; x += 1) {
    if (canSurveySector(world.map, x, y)) return surveyLandSector(world, x, y);
  }
  return { changed: false, message: "No adjacent land remains available for purchase." };
}

export function renameTown(world, requestedName) {
  const name = String(requestedName ?? "").trim().replace(/\s+/g, " ").slice(0, 32);
  if (name.length < 2) {
    return { changed: false, message: "Town names need at least two characters." };
  }
  world.city.name = name;
  for (const citizen of Object.values(world.citizens)) citizen.townOfResidence = name;
  world.history.push({ day: world.day, type: "civic", message: `The municipality was named ${name}.` });
  return { changed: true, message: `Welcome to ${name}.` };
}

export function setTaxPolicy(world, householdRate, businessRate) {
  const previousMillage = world.city.propertyTaxMillage ?? world.city.taxRate * 1000 ?? 12;
  const previousSalesTax = world.city.salesTaxRate ?? world.city.commerceTaxRate * 100 ?? 2.5;
  world.city.propertyTaxMillage = clamp(Number(householdRate), 4, 24);
  world.city.salesTaxRate = clamp(Number(businessRate), 0, 5);
  world.city.lastPropertyTaxDelta = Math.abs(world.city.propertyTaxMillage - previousMillage);
  world.city.lastSalesTaxDelta = Math.abs(world.city.salesTaxRate - previousSalesTax);
  // Preserve old fields for saved games and systems that still consume them.
  world.city.taxRate = world.city.propertyTaxMillage / 1000;
  world.city.commerceTaxRate = world.city.salesTaxRate / 100;
  refreshDemand(world);
  return { message: "Fiscal rates updated. The next monthly ledger will reflect taxable property and actual sales." };
}

export function setUtilityRates(world, powerPercent, waterPercent, sewagePercent) {
  const toMarkup = (value) => clamp(Number(value) / 100, -0.1, 1);
  world.utilities.powerRateMarkup = toMarkup(powerPercent);
  world.utilities.waterRateMarkup = toMarkup(waterPercent);
  world.utilities.sewageRateMarkup = toMarkup(sewagePercent);
  world.history.push({ day: world.day, type: "finance", message: "Municipal utility rates were updated." });
  return { changed: true, message: "Utility rates adopted. Customer charges and business pressure will update at month end." };
}

export function takeCityLoan(world, productId) {
  const product = LOAN_PRODUCTS.find((candidate) => candidate.id === productId);
  if (!product) {
    return { changed: false, message: "Loan product not found." };
  }
  if (world.city.creditScore < product.minimumCredit) {
    return { changed: false, message: `${product.bank} declined the application due to the city's credit rating.` };
  }
  if (world.city.loans.filter((loan) => loan.productId === product.id && loan.remainingBalance > 0).length >= 2) {
    return { changed: false, message: "This lender will not extend another facility of that type." };
  }
  const monthlyRate = product.annualRate / 12;
  const payment = product.principal * monthlyRate / (1 - (1 + monthlyRate) ** -product.termMonths);
  const existingDebtService = world.city.loans
    .filter((loan) => loan.remainingBalance > 0)
    .reduce((sum, loan) => sum + loan.monthlyPayment, 0);
  const recurringRevenue = Math.max(0, world.city.lastMonthRevenue ?? 0);
  const proposedDebtService = existingDebtService + payment;
  if (recurringRevenue > 0 && proposedDebtService > recurringRevenue * product.maximumDebtServiceShare) {
    return { changed: false, message: `${product.bank} declined the application: projected debt service is too high for recurring revenue.` };
  }
  const loan = {
    id: `loan-${world.city.nextLoanId++}`,
    productId: product.id,
    bank: product.bank,
    name: product.name,
    originalPrincipal: product.principal,
    remainingBalance: product.principal,
    annualRate: product.annualRate,
    termMonths: product.termMonths,
    paymentsRemaining: product.termMonths,
    monthlyPayment: Math.round(payment),
    issuedDay: world.day,
    financingType: product.financingType,
    securityPledge: product.securityPledge,
    useOfProceeds: product.useOfProceeds,
    disclosureStatus: "current",
    defaultRate: Math.min(product.annualRate + .04, .24),
    delinquencyMonths: 0,
    maximumDebtServiceShare: product.maximumDebtServiceShare,
  };
  world.city.loans.push(loan);
  world.city.funds += product.principal;
  world.city.creditScore = clamp(world.city.creditScore - 3, 0, 100);
  world.history.push({ day: world.day, type: "finance", message: `${product.bank} funded ${product.name}.` });
  recomputeStats(world);
  return { changed: true, message: `${product.bank} deposited ${product.principal.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })}.` };
}

export function makeExtraLoanPayment(world, loanId) {
  const loan = world.city.loans.find((candidate) => candidate.id === loanId && candidate.remainingBalance > 0);
  if (!loan) {
    return { changed: false, message: "Active loan not found." };
  }
  const payment = Math.min(loan.remainingBalance, Math.max(1000, Math.round(loan.monthlyPayment * 3)));
  if (!canAfford(world, payment)) {
    return { changed: false, message: "Not enough treasury cash for that extra payment." };
  }
  spendCityFunds(world, payment);
  loan.remainingBalance = Math.max(0, loan.remainingBalance - payment);
  if (loan.remainingBalance === 0) {
    loan.paymentsRemaining = 0;
    world.city.creditScore = clamp(world.city.creditScore + 5, 0, 100);
  }
  recomputeStats(world);
  return { changed: true, message: `Paid ${payment.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })} toward ${loan.name}.` };
}

function placeInfrastructure(world, tile, type) {
  if (tile.terrain === "water") return { changed: false, message: "Infrastructure lines cannot cross open water." };
  if (tile[type]) return { changed: false, message: `${type === "pipe" ? "Pipe" : type === "undergroundCable" ? "Underground cable" : "Power line"} already installed.` };
  const neighbors = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => world.map.tiles[tile.y + dy]?.[tile.x + dx]).filter(Boolean);
  const electrical = type === "powerLine" || type === "undergroundCable";
  const connected = neighbors.some((neighbor) => type === "pipe" ? neighbor.pipe : (neighbor.powerLine || neighbor.undergroundCable))
    || (electrical && neighbors.some((neighbor) => neighbor.buildingId && world.buildings[neighbor.buildingId]?.type === BUILDING_TYPES.POWER_PLANT));
  if (!connected) return { changed: false, message: type === "pipe" ? "Extend from the entrance pipe." : "Start beside a power station or extend an existing electrical route." };
  const cost = getToolCost(world, type);
  if (!canAfford(world, cost)) return { changed: false, message: "The treasury cannot afford this infrastructure line." };
  tile[type] = true;
  spendCityFunds(world, cost);
  updateUtilityNetworks(world);
  return { changed: true, message: `${type === "pipe" ? "Combined water and sewer main extended." : type === "undergroundCable" ? "Underground electrical cable extended." : "Overhead power line extended."}` };
}

function placeUtilityBuilding(world, tile, type) {
  if (tile.buildingId || tile.zone !== ZONES.EMPTY) {
    return { changed: false, message: "Utility buildings require an empty tile." };
  }
  if (tile.terrain === "water") return { changed: false, message: "That service requires dry land." };
  if (!hasRoadAccess(world, tile.x, tile.y)) {
    return { changed: false, message: "Utility buildings must connect directly to a street." };
  }
  const plumbingFacility = [BUILDING_TYPES.BASIC_WATER_FILTER, BUILDING_TYPES.SEWAGE_OUTFALL, BUILDING_TYPES.ADVANCED_WATER_TREATMENT].includes(type);
  if (plumbingFacility && !nearbyTiles(world, tile.x, tile.y).some((neighbor) => neighbor.pipe)) return { changed: false, message: "Water facilities must connect directly to the pipe network." };
  if (plumbingFacility && !touchesWater(world, tile.x, tile.y)) return { changed: false, message: "Water facilities must be placed on dry land beside a lake, river, or coast." };
  const cost = ZONE_COSTS[type];
  if (!canAfford(world, cost)) {
    return { changed: false, message: "The treasury cannot afford this utility." };
  }
  const building = {
    id: world.idState.building.next(),
    kind: "service",
    type,
    x: tile.x,
    y: tile.y,
    zone: "service",
    condition: 100,
    capacity: Math.round(({ powerPlant: 900, waterTower: 750, basicWaterFilter: 650, sewageOutfall: 700, advancedWaterTreatment: 1800, policeStation: 24 }[type] ?? 0) * (world.progression.purchasedUpgrades.includes("utility-engineering") ? 1.25 : 1)),
    householdIds: [],
    businessId: null,
    rentPerHousehold: 0,
    workers: 0,
    hasPower: true,
    hasWater: true,
    waterContaminated: false,
    utilityGraceDays: 0,
    utilityOutageDays: 0,
  };
  world.buildings[building.id] = building;
  tile.buildingId = building.id;
  spendCityFunds(world, cost);
  updateUtilityNetworks(world);
  recomputeStats(world);
  const names = { powerPlant: "Power station", waterTower: "Water tower", basicWaterFilter: "Basic water filter", sewageOutfall: "Sewage outfall", advancedWaterTreatment: "Advanced treatment plant", policeStation: "Police station" };
  return { changed: true, message: `${names[type] ?? "Service"} connected to the street network.` };
}

function bulldozeLayer(world, tile, tool) {
  const building = tile.buildingId ? world.buildings[tile.buildingId] : null;
  const powerTarget = tile.powerLine || tile.undergroundCable || building?.type === BUILDING_TYPES.POWER_PLANT;
  const pipeTarget = tile.pipe || [BUILDING_TYPES.WATER_TOWER, BUILDING_TYPES.BASIC_WATER_FILTER, BUILDING_TYPES.SEWAGE_OUTFALL, BUILDING_TYPES.ADVANCED_WATER_TREATMENT].includes(building?.type);
  const zoneTarget = tile.zone !== ZONES.EMPTY || (building && building.kind !== "service");
  const hasTarget = tool === "bulldozePower" ? powerTarget : tool === "bulldozePipe" ? pipeTarget : zoneTarget;
  if (!hasTarget) return { changed: false, message: "Nothing on this layer to clear." };
  if (!canAfford(world, ZONE_COSTS[tool])) return { changed: false, message: "The treasury cannot afford demolition." };

  if (tool === "bulldozePower") {
    tile.powerLine = false;
    tile.undergroundCable = false;
    if (building?.type === BUILDING_TYPES.POWER_PLANT) removeServiceBuilding(world, tile);
  } else if (tool === "bulldozePipe") {
    tile.pipe = false;
    if ([BUILDING_TYPES.WATER_TOWER, BUILDING_TYPES.BASIC_WATER_FILTER, BUILDING_TYPES.SEWAGE_OUTFALL, BUILDING_TYPES.ADVANCED_WATER_TREATMENT].includes(building?.type)) removeServiceBuilding(world, tile);
  } else {
    const pipe = tile.pipe;
    const powerLine = tile.powerLine;
    const undergroundCable = tile.undergroundCable;
    clearTile(world, tile);
    tile.pipe = pipe;
    tile.powerLine = powerLine;
    tile.undergroundCable = undergroundCable;
  }
  spendCityFunds(world, ZONE_COSTS[tool]);
  updateUtilityNetworks(world);
  recomputeStats(world);
  return { changed: true, message: "Selected layer cleared." };
}

function removeServiceBuilding(world, tile) {
  if (tile.buildingId) delete world.buildings[tile.buildingId];
  tile.buildingId = null;
}

function updateUtilityNetworks(world) {
  const powerNetwork = buildInfrastructureNetwork(world, "powerLine", ["powerLine", "undergroundCable"]);
  const pipeNetwork = buildInfrastructureNetwork(world, "pipe");
  const entrance = world.map.utilityEntrance ?? { x: 32, y: 6 };
  const entranceComponent = pipeNetwork.byTile.get(`${entrance.x},${entrance.y}`);
  if (entranceComponent !== undefined) {
    pipeNetwork.components[entranceComponent].emergencyWater += 160;
    pipeNetwork.components[entranceComponent].emergencySewage += 160;
  }

  for (const building of Object.values(world.buildings)) {
    if (building.kind !== "service") continue;
    const powerComponent = getInfrastructureComponent(building, powerNetwork.byTile);
    const pipeComponent = getInfrastructureComponent(building, pipeNetwork.byTile);
    if (building.type === BUILDING_TYPES.POWER_PLANT && powerComponent !== null) powerNetwork.components[powerComponent].power += building.capacity;
    if (building.type === BUILDING_TYPES.WATER_TOWER && pipeComponent !== null) pipeNetwork.components[pipeComponent].water += building.capacity;
    if (building.type === BUILDING_TYPES.BASIC_WATER_FILTER && pipeComponent !== null) addWaterFacility(world, pipeNetwork.components[pipeComponent], building, "basicFilter");
    if (building.type === BUILDING_TYPES.SEWAGE_OUTFALL && pipeComponent !== null) addWaterFacility(world, pipeNetwork.components[pipeComponent], building, "outfall");
    if (building.type === BUILDING_TYPES.ADVANCED_WATER_TREATMENT && pipeComponent !== null) addWaterFacility(world, pipeNetwork.components[pipeComponent], building, "advancedTreatment");
  }
  finalizeWaterTreatment(pipeNetwork);

  world.utilities ??= {};
  world.utilities.powerCapacity = powerNetwork.components.reduce((sum, component) => sum + component.power, 0);
  world.utilities.waterCapacity = pipeNetwork.components.reduce((sum, component) => sum + component.water, 0);
  world.utilities.sewageCapacity = pipeNetwork.components.reduce((sum, component) => sum + component.sewage, 0);
  world.utilities.waterContamination = 0;
  world.utilities.powerDemand = 0;
  world.utilities.waterDemand = 0;
  world.utilities.poweredBuildings = 0;
  world.utilities.wateredBuildings = 0;
  world.utilities.sewageDemand = 0;
  world.utilities.sewageBuildings = 0;
  world.utilities.importedWaterDemand = 0;
  world.utilities.importedSewageDemand = 0;

  const consumers = Object.values(world.buildings)
    .filter((building) => building.kind !== "service" && !building.underConstruction)
    .sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
  for (const building of consumers) {
    const activeWorkers = building.kind === "workplace"
      ? (world.businesses[building.businessId]?.employees ?? []).filter((id) => world.citizens[id]?.alive).length
      : 0;
    const demand = building.kind === "residential"
      ? building.householdIds.length * (building.zone === ZONES.RESIDENTIAL_HIGH ? 6 : 4)
      : activeWorkers ? Math.max(4, Math.min(14, activeWorkers * 2)) : 0;
    const powerComponentId = getInfrastructureComponent(building, powerNetwork.byTile);
    const pipeComponentId = getInfrastructureComponent(building, pipeNetwork.byTile);
    const powerComponent = powerComponentId === null ? null : powerNetwork.components[powerComponentId];
    const pipeComponent = pipeComponentId === null ? null : pipeNetwork.components[pipeComponentId];
    world.utilities.powerDemand += demand;
    world.utilities.waterDemand += demand;
    world.utilities.sewageDemand += demand;
    building.hasPower = Boolean(powerComponent && powerComponent.powerUsed + demand <= powerComponent.power);
    building.hasWater = Boolean(pipeComponent && pipeComponent.waterUsed + demand <= pipeComponent.water);
    building.hasSewage = Boolean(pipeComponent && pipeComponent.sewageUsed + demand <= pipeComponent.sewage);
    building.waterContaminated = Boolean(building.hasWater && pipeComponent.contaminated && pipeComponent.cleanWaterUsed + demand > pipeComponent.cleanWater);
    if (demand === 0) {
      building.utilityOutageDays = 0;
      continue;
    }
    if (building.hasPower) {
      powerComponent.powerUsed += demand;
      world.utilities.poweredBuildings += 1;
    }
    if (building.hasWater) {
      world.utilities.importedWaterDemand += importedShare(pipeComponent.waterUsed, demand, pipeComponent.water, pipeComponent.importedWater);
      if (building.waterContaminated) pipeComponent.contaminatedWaterUsed += demand;
      else pipeComponent.cleanWaterUsed += demand;
      pipeComponent.waterUsed += demand;
      world.utilities.wateredBuildings += 1;
    }
    if (building.hasSewage) {
      world.utilities.importedSewageDemand += importedShare(pipeComponent.sewageUsed, demand, pipeComponent.sewage, pipeComponent.importedSewage);
      pipeComponent.sewageUsed += demand;
      world.utilities.sewageBuildings += 1;
    }
    if (building.hasPower && building.hasWater && building.hasSewage) {
      building.utilityOutageDays = 0;
    } else if (building.utilityGraceDays > 0) {
      building.utilityGraceDays -= 1;
    } else {
      building.utilityOutageDays = (building.utilityOutageDays ?? 0) + 1;
      if (building.utilityOutageDays === 75) abandonUnservicedBuilding(world, building);
    }
  }
  world.utilities.waterContamination = pipeNetwork.components.reduce((sum, component) => sum + component.contaminatedWaterUsed, 0);
}

function addWaterFacility(world, component, building, role) {
  const body = adjacentWaterBody(world, building.x, building.y);
  if (!body) return;
  if (role === "basicFilter") component.basicFilters.push({ body, capacity: building.capacity });
  else if (role === "outfall") component.outfalls.push({ body, capacity: building.capacity });
  else if (role === "advancedTreatment") component.advancedTreatments.push({ body, capacity: building.capacity });
}

function finalizeWaterTreatment(pipeNetwork) {
  for (const component of pipeNetwork.components) {
    const emergencyWater = component.emergencyWater ?? 0;
    const emergencySewage = component.emergencySewage ?? 0;
    const outfallBodies = new Set(component.outfalls.map((outfall) => outfall.body));
    const advanced = component.advancedTreatments.reduce((sum, treatment) => sum + treatment.capacity, 0);
    const basicClean = component.basicFilters
      .filter((filter) => !outfallBodies.has(filter.body))
      .reduce((sum, filter) => sum + filter.capacity, 0);
    const basicContaminated = component.basicFilters
      .filter((filter) => outfallBodies.has(filter.body))
      .reduce((sum, filter) => sum + filter.capacity, 0);
    const outfall = component.outfalls.reduce((sum, item) => sum + item.capacity, 0);
    component.cleanWater = emergencyWater + basicClean + advanced;
    component.contaminatedWater = Math.max(0, basicContaminated - advanced);
    component.water = component.cleanWater + component.contaminatedWater;
    component.sewage = emergencySewage + outfall + advanced;
    component.importedWater = emergencyWater;
    component.importedSewage = emergencySewage;
    component.contaminated = component.contaminatedWater > 0;
    component.cleanWaterUsed = 0;
    component.contaminatedWaterUsed = 0;
  }
}

function buildInfrastructureNetwork(world, property, properties = [property]) {
  const byTile = new Map();
  const components = [];
  for (let y = 0; y < world.map.height; y += 1) {
    for (let x = 0; x < world.map.width; x += 1) {
      if (!properties.some((candidate) => world.map.tiles[y][x][candidate]) || byTile.has(`${x},${y}`)) continue;
      const componentId = components.push({
        power: 0,
        water: 0,
        sewage: 0,
        cleanWater: 0,
        contaminatedWater: 0,
        importedWater: 0,
        importedSewage: 0,
        emergencyWater: 0,
        emergencySewage: 0,
        powerUsed: 0,
        waterUsed: 0,
        sewageUsed: 0,
        cleanWaterUsed: 0,
        contaminatedWaterUsed: 0,
        contaminated: false,
        basicFilters: [],
        outfalls: [],
        advancedTreatments: [],
      }) - 1;
      const queue = [[x, y]];
      byTile.set(`${x},${y}`, componentId);
      for (let index = 0; index < queue.length; index += 1) {
        const [cx, cy] = queue[index];
        for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
          const key = `${nx},${ny}`;
          if (properties.some((candidate) => world.map.tiles[ny]?.[nx]?.[candidate]) && !byTile.has(key)) {
            byTile.set(key, componentId);
            queue.push([nx, ny]);
          }
        }
      }
    }
  }
  return { byTile, components };
}

function importedShare(used, demand, totalCapacity, importedCapacity) {
  const localCapacity = Math.max(0, totalCapacity - importedCapacity);
  return Math.max(0, used + demand - localCapacity) - Math.max(0, used - localCapacity);
}

function getInfrastructureComponent(building, byTile) {
  // A two-tile service easement reaches across a normal street or from a rear
  // utility corridor, but never turns one route into citywide coverage.
  const candidates = [];
  for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) {
    const distance = Math.abs(dx) + Math.abs(dy);
    if (distance <= 2) candidates.push([building.x + dx, building.y + dy, distance]);
  }
  candidates.sort((a, b) => a[2] - b[2] || a[1] - b[1] || a[0] - b[0]);
  for (const [x, y] of candidates) {
    const id = byTile.get(`${x},${y}`);
    if (id !== undefined) return id;
  }
  return null;
}

function abandonUnservicedBuilding(world, building) {
  if (building.kind === "residential") {
    let departed = 0;
    for (const householdId of [...building.householdIds]) {
      const household = world.households[householdId];
      if (!household) continue;
      // Residents who arrived under a known long-term service limitation do not
      // automatically abandon the town; original expectations still matter.
      if ((household.serviceExpectations?.power ?? 1) <= .35) continue;
      departed += household.members.length;
      moveHouseholdOut(world, household, "Left after prolonged utility outages");
    }
    building.householdIds = [];
    if (departed) world.history.push({ day: world.day, type: "warning", message: `${departed} residents left after prolonged utility outages.` });
  }
  if (building.businessId) {
    const business = world.businesses[building.businessId];
    if (!business) return;
    closeBusinessWithoutSuccessor(world, business.id);
    world.history.push({ day: world.day, type: "warning", message: `${business.name} closed after prolonged utility outages.` });
  }
}

function simulateDailyCitizenNeeds(world, rng) {
  const citizens = Object.values(world.citizens);
  for (const citizen of citizens) {
    if (!citizen.alive) {
      continue;
    }
    const home = citizen.homeBuildingId ? world.buildings[citizen.homeBuildingId] : null;
    const job = citizen.businessId ? world.businesses[citizen.businessId] : null;
    const commutePenalty = citizen.workplaceId && home
      ? computeCommutePenalty(world, home, world.buildings[citizen.workplaceId])
      : 0;
    const household = citizen.householdId ? world.households[citizen.householdId] : null;
    const expectations = household?.serviceExpectations ?? { power: 1, water: 1, safety: 1 };
    const utilityPenalty = home && home.utilityGraceDays <= 0
      ? (!home.hasPower ? .42 * expectations.power : 0)
        + ((!home.hasWater || !home.hasSewage) ? .34 * expectations.water : 0)
        + (home.waterContaminated ? .3 * expectations.water : 0)
      : 0;
    const concerns = [];
    if (!home) concerns.push("Needs a home");
    if (home && home.utilityGraceDays <= 0 && !home.hasPower) concerns.push("No reliable power");
    if (home && home.utilityGraceDays <= 0 && (!home.hasWater || !home.hasSewage)) concerns.push("Water service issue");
    if (home?.waterContaminated) concerns.push("Unsafe water");
    const noise = home ? industrialNoiseAt(world, home.x, home.y) : 0;
    if (noise > .25) concerns.push("Nearby factories are too loud");
    if (!job && citizen.lifeStage === "adult") concerns.push("Needs work");
    if (commutePenalty > .12) concerns.push("Long commute");
    citizen.currentConcern = concerns[0] ?? "Stable";
    citizen.currentNeed = summarizeResidentNeed(citizen, household, home, job);
    citizen.currentPressure = clamp(Math.round(utilityPenalty * 100 + (job ? 0 : 14) + commutePenalty * 40), 0, 100);
    citizen.happiness = clamp(
      citizen.happiness
      + (job ? 0.14 : -0.2)
      + (home ? 0.08 : -0.5)
      - commutePenalty
      - utilityPenalty
      - noise * .18
      + (citizen.health > 75 ? 0.05 : -0.08),
      0,
      100,
    );
    citizen.health = clamp(
      citizen.health
      + (citizen.age > 70 ? -0.05 : 0.02)
      + (home ? 0.01 : -0.08)
      - (home?.waterContaminated ? 0.28 : 0)
      + (world.policyOutcomes.publicHealth - 50) / 5000,
      0,
      100,
    );
    const ageRisk = Math.max(citizen.age - 60, 0) ** 2 * 0.0000012;
    const healthRisk = Math.max(30 - citizen.health, 0) * 0.000008;
    if (rng.chance(0.00001 + ageRisk + healthRisk) || citizen.health <= 0) {
      registerDeath(world, citizen, rng);
    }
  }
}

function summarizeResidentNeed(citizen, household, home, job) {
  if (!home) return "I'd like a home";
  if (home.utilityGraceDays <= 0 && !home.hasPower) return "I'd like reliable power";
  if (home.utilityGraceDays <= 0 && !home.hasWater) return "I'd like clean water";
  if (home.utilityGraceDays <= 0 && !home.hasSewage) return "I'd like sewage fixed";
  if (home.waterContaminated) return "I'd like safe water";
  if (citizen.lifeStage === "child") {
    if ((citizen.interests ?? []).includes("green space")) return "I'd like a park";
    if ((citizen.interests ?? []).includes("education")) return "I'd like school activities";
    return "I'd like safer streets";
  }
  if (citizen.age >= 66) {
    if ((citizen.interests ?? []).includes("quiet streets")) return "I'd appreciate quiet streets";
    return "I'd appreciate nearby shops";
  }
  if (!job) return "I'd like steady work";
  if ((household?.taxPressure ?? 0) >= .34) return "I'd appreciate lower costs";
  if ((household?.savings ?? 0) < 500) return "I'd like more savings";
  if ((citizen.interests ?? []).includes("local business")) return "I'd like more commercial buildings";
  if ((citizen.interests ?? []).includes("nightlife")) return "I'd like a cafe";
  if ((citizen.interests ?? []).includes("environment")) return "I'd appreciate a clean lake";
  if ((citizen.interests ?? []).includes("transport")) return "I'd like better road access";
  if (citizen.ambition > 75) return "I'd like to start a business";
  return citizen.currentNeed ?? "I'd like things stable";
}

function simulateDailyEconomy(world, rng) {
  world.city.dailyRevenue = 0;
  world.city.dailyExpenses = 0;
  for (const business of Object.values(world.businesses)) {
    const businessBuilding = world.buildings[business.buildingId];
    if (businessBuilding?.underConstruction) continue;
    const utilityEfficiency = businessBuilding?.hasPower && businessBuilding?.hasWater && businessBuilding?.hasSewage ? 1 : businessBuilding?.utilityGraceDays > 0 ? 0.72 : 0.18;
    const payroll = business.employees.reduce((sum, citizenId) => {
      const citizen = world.citizens[citizenId];
      if (!citizen || !citizen.alive) {
        return sum;
      }
      const wage = computeCitizenWage(citizen, business);
      citizen.cash += wage;
      return sum + wage;
    }, 0);
    business.payroll = payroll;
    const businessFactors = getBusinessFactors(world, business, businessBuilding);
    const revenue = payroll * (1.18 + rng.next() * 0.55) * utilityEfficiency * businessFactors.salesMultiplier;
    business.cash += revenue - payroll;
    const salesTax = business.zone === ZONES.COMMERCIAL && world.city.salesTaxAuthority
      ? Math.max(0, revenue * world.city.salesTaxRate / 100)
      : 0;
    business.taxableSales = (business.taxableSales ?? 0) + (business.zone === ZONES.COMMERCIAL ? revenue : 0);
    business.salesLedger ??= [];
    business.salesLedger.push({
      day: world.day,
      grossSales: Math.round(revenue),
      localSalesTax: Math.round(salesTax),
      taxable: business.zone === ZONES.COMMERCIAL,
      conditions: businessFactors.reasons,
    });
    if (business.salesLedger.length > 90) business.salesLedger.shift();
    business.lastOperatingFactors = businessFactors;
    world.city.taxableSalesBase = (world.city.taxableSalesBase ?? 0) + (business.zone === ZONES.COMMERCIAL ? revenue : 0);
    world.city.funds += salesTax;
    world.city.dailyRevenue += salesTax;
    world.city.accruedRevenue += salesTax;
    world.city.accruedSalesTax = (world.city.accruedSalesTax ?? 0) + salesTax;
    // Compatibility reporting field. It now means sales-tax receipts.
    world.city.accruedCommerceTax = (world.city.accruedCommerceTax ?? 0) + salesTax;
    if (business.cash < -4000 && business.employees.length) {
      const cut = Math.max(1, Math.floor(business.employees.length / 3));
      for (let count = 0; count < cut; count += 1) {
        const citizenId = business.employees.pop();
        const citizen = world.citizens[citizenId];
        citizen.businessId = null;
        citizen.workplaceId = null;
        citizen.eventLog.unshift(`Lost job at ${business.name} in ${dayToDateLabel(world.day, START_YEAR)}.`);
      }
      business.cash += 3500;
    }
  }
  const utilityUpkeep = Object.values(world.buildings).reduce((sum, building) => {
    if (building.type === BUILDING_TYPES.POWER_PLANT) return sum + 62;
    if (building.type === BUILDING_TYPES.WATER_TOWER) return sum + 39;
    if (building.type === BUILDING_TYPES.POLICE_STATION) return sum + 78;
    return sum;
  }, 0);
  const importedWaterCost = world.utilities.importedWaterDemand * .05;
  const importedSewageCost = world.utilities.importedSewageDemand * .045;
  const importedPipeCost = importedWaterCost + importedSewageCost;
  world.utilities.dailyImportCost = importedPipeCost;
  world.utilities.currentMonthImportCost = (world.utilities.currentMonthImportCost ?? 0) + importedPipeCost;
  const maintainedRoads = Math.max(0, world.city.roadTilesBuilt - 16);
  const operatingExpenses = maintainedRoads * .8 + world.stats.population * .18 + utilityUpkeep + importedPipeCost;
  world.city.funds -= operatingExpenses;
  world.city.dailyExpenses += operatingExpenses;
  world.city.accruedExpenses += operatingExpenses;
}

function getBusinessFactors(world, business, building) {
  const reasons = [];
  let multiplier = 1;
  if (building && (!building.hasPower || !building.hasWater || !building.hasSewage) && building.utilityGraceDays <= 0) {
    multiplier *= .35;
    reasons.push("service disruption reduced operating hours");
  }
  if (business.zone === ZONES.COMMERCIAL && world.stats.population < 30) {
    multiplier *= .68;
    reasons.push("the local customer base is still small");
  }
  if (business.zone === ZONES.COMMERCIAL && world.city.salesTaxRate > 3.5) {
    multiplier *= .9;
    reasons.push("a higher local sales tax softened customer spending");
  }
  if (world.stats.averageHappiness < 45) {
    multiplier *= .86;
    reasons.push("weak household confidence reduced discretionary spending");
  }
  if (world.stats.unemploymentRate > .22 && business.zone === ZONES.COMMERCIAL) {
    multiplier *= .9;
    reasons.push("unemployment reduced local purchasing power");
  }
  if (!reasons.length) reasons.push("local operating conditions are stable");
  return { salesMultiplier: multiplier, reasons };
}


function simulateMonthlyHouseholdFinances(world, rng) {
  for (const household of Object.values(world.households)) {
    const members = household.members
      .map((id) => world.citizens[id])
      .filter((citizen) => citizen && citizen.alive);
    household.members = members.map((citizen) => citizen.id);
    const income = members.reduce((sum, citizen) => {
      if (!citizen.businessId) {
        return sum;
      }
      const business = world.businesses[citizen.businessId];
      return sum + computeCitizenWage(citizen, business) * 22;
    }, 0);
    household.monthlyIncome = income;
    const essentials = 180 * members.length + rng.int(80, 180);
    const home = household.buildingId ? world.buildings[household.buildingId] : null;
    const propertyTaxShare = householdPropertyTaxShare(world, household, home);
    const utilityFee = utilityCustomerCharge(world, home);
    const expenses = household.rent + essentials + propertyTaxShare + utilityFee;
    household.monthlyExpenses = expenses;
    household.savings += income - expenses;
    household.propertyTaxPaid = propertyTaxShare;
    household.taxBurden = income > 0 ? propertyTaxShare / income : propertyTaxShare > 0 ? 1 : 0;
    household.taxPressure = clamp((household.taxBurden - .06) / .16, 0, 1);
    const taxChanged = household.lastRecordedPropertyTax !== propertyTaxShare;
    household.lastRecordedPropertyTax = propertyTaxShare;
    const substantialTaxChange = (world.city.lastPropertyTaxDelta ?? 0) >= 4 || propertyTaxShare >= 260;
    for (const citizenId of household.members) {
      const citizen = world.citizens[citizenId];
      if (!citizen) continue;
      citizen.happiness = clamp(citizen.happiness - household.taxPressure * 1.35, 0, 100);
      if (taxChanged && substantialTaxChange && household.taxPressure >= .34) {
        citizen.eventLog.unshift(`Paid ${propertyTaxShare.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })} in local property tax this month.`);
        citizen.eventLog = citizen.eventLog.slice(0, 32);
      }
    }
    world.city.funds += utilityFee;
    world.city.accruedRevenue += utilityFee;
    world.utilities.currentMonthResidentFees = (world.utilities.currentMonthResidentFees ?? 0) + utilityFee;
    world.utilities.monthlyFees = world.utilities.currentMonthResidentFees;
    const hardshipLimit = world.stats.population >= 750 ? -5200 : -2600;
    household.financialHardshipMonths = household.savings < hardshipLimit
      ? (household.financialHardshipMonths ?? 0) + 1
      : Math.max(0, (household.financialHardshipMonths ?? 0) - 1);
    if (household.financialHardshipMonths >= 3) {
      tryRelocateHousehold(world, household);
    }
    household.homelessMonths = household.buildingId ? 0 : (household.homelessMonths ?? 0) + 1;
    // Give households time to recover from a housing disruption before leaving.
    if (household.homelessMonths >= 12) {
      moveHouseholdOut(world, household, "Could not secure suitable housing");
      continue;
    }
    if (household.savings > 2500 && members.length >= 2 && rng.chance(0.055)) {
      attemptBirth(world, household, rng);
    }
  }
  collectMonthlyPropertyTax(world);
  collectMonthlyBusinessUtilityCharges(world);
}

function householdPropertyTaxShare(world, household, home) {
  if (!home || !home.householdIds.length) return 0;
  const tile = world.map.tiles[home.y]?.[home.x];
  const assessedValue = assessProperty(home, tile);
  const monthlyBill = Math.round(assessedValue * world.city.propertyTaxMillage / 1000 / MONTHS_PER_YEAR);
  return Math.round(monthlyBill / home.householdIds.length);
}

function utilityCustomerCharge(world, building) {
  if (!building || building.kind === "service") return 0;
  const commercial = building.kind === "workplace";
  const power = building.hasPower ? (commercial ? 42 : 24) * (1 + (world.utilities.powerRateMarkup ?? .05)) : 0;
  const water = building.hasWater ? (commercial ? 30 : 18) * (1 + (world.utilities.waterRateMarkup ?? .05)) : 0;
  const sewage = building.hasSewage ? (commercial ? 24 : 14) * (1 + (world.utilities.sewageRateMarkup ?? .05)) : 0;
  return Math.round(power + water + sewage);
}

function collectMonthlyBusinessUtilityCharges(world) {
  for (const business of Object.values(world.businesses)) {
    const building = world.buildings[business.buildingId];
    const charge = utilityCustomerCharge(world, building);
    if (!charge) continue;
    business.cash -= charge;
    business.utilityCharges = (business.utilityCharges ?? 0) + charge;
    world.city.funds += charge;
    world.city.accruedRevenue += charge;
    world.utilities.currentMonthBusinessFees = (world.utilities.currentMonthBusinessFees ?? 0) + charge;
  }
}

function collectMonthlyPropertyTax(world) {
  for (const building of Object.values(world.buildings)) {
    if (building.underConstruction || building.kind === "service") continue;
    const tile = world.map.tiles[building.y]?.[building.x];
    const assessedValue = assessProperty(building, tile);
    const monthlyBill = Math.round(assessedValue * world.city.propertyTaxMillage / 1000 / MONTHS_PER_YEAR);
    building.assessedValue = assessedValue;
    building.taxableValue = assessedValue;
    building.monthlyPropertyTax = monthlyBill;
    building.propertyTaxBill = monthlyBill;
    const occupied = building.kind === "residential"
      ? building.householdIds.some((id) => world.households[id]?.buildingId === building.id)
      : Boolean(building.businessId && world.businesses[building.businessId]);
    if (!occupied) {
      building.propertyTaxArrears = (building.propertyTaxArrears ?? 0) + monthlyBill;
      continue;
    }
    if (building.kind === "workplace") {
      const business = world.businesses[building.businessId];
      if (business) business.cash -= monthlyBill;
    }
    world.city.funds += monthlyBill;
    world.city.accruedRevenue += monthlyBill;
    world.city.accruedPropertyTax = (world.city.accruedPropertyTax ?? 0) + monthlyBill;
    // Compatibility reporting field. It now means property-tax receipts.
    world.city.accruedResidentTax = (world.city.accruedResidentTax ?? 0) + monthlyBill;
  }
}

function assessProperty(building, tile) {
  const base = building.type === BUILDING_TYPES.APARTMENT ? 320000
    : building.type === BUILDING_TYPES.HOUSE ? 95000
      : building.type === BUILDING_TYPES.FACTORY ? 360000
        : 190000;
  const conditionFactor = clamp((building.condition ?? 80) / 85, .65, 1.2);
  const landFactor = clamp(tile?.landValue ?? .7, .45, 1.25);
  return Math.round(base * conditionFactor * landFactor);
}

function growDemandDrivenBuildings(world, rng) {
  const zoneEntries = [
    { zone: ZONES.RESIDENTIAL_LOW, demand: world.demand.residentialLow ?? world.demand.residential },
    { zone: ZONES.RESIDENTIAL_HIGH, demand: world.demand.residentialHigh ?? world.demand.residential },
    { zone: ZONES.COMMERCIAL, demand: world.demand.commercial },
    { zone: ZONES.INDUSTRIAL, demand: world.demand.industrial },
  ];
  zoneEntries.forEach(({ zone, demand }) => {
    if (demand < DEVELOPMENT_THRESHOLDS[zone]) {
      return;
    }
    const candidates = [];
    for (let y = 0; y < world.map.height; y += 1) {
      for (let x = 0; x < world.map.width; x += 1) {
        const tile = world.map.tiles[y][x];
        if (tile.zone === zone && !tile.buildingId && hasRoadAccess(world, x, y)) {
          candidates.push(tile);
        }
      }
    }
    if (!candidates.length) {
      return;
    }
    const builds = Math.max(1, Math.floor(demand * 2));
    for (let count = 0; count < builds && candidates.length; count += 1) {
      const tile = candidates.splice(rng.int(0, candidates.length - 1), 1)[0];
      if ([ZONES.RESIDENTIAL_LOW, ZONES.RESIDENTIAL_HIGH].includes(zone)) {
        const type = zone === ZONES.RESIDENTIAL_HIGH ? BUILDING_TYPES.APARTMENT : BUILDING_TYPES.HOUSE;
        const building = createResidentialExpansion(world, tile, type, rng);
        world.buildings[building.id] = building;
        tile.buildingId = building.id;
        refreshDevelopmentInsight(world, tile, true);
      } else {
        const localFounder = zone === ZONES.INDUSTRIAL ? findIndustrialFounder(world, rng) : findFounder(world, rng);
        const outsideFounder = findExternalFounder(world, rng);
        // A viable workplace should not wait forever for a second random roll.
        const founder = localFounder && (!outsideFounder || !rng.chance(0.18)) ? localFounder : outsideFounder;
        if (!founder) continue;
        const building = createWorkplaceExpansion(world, tile, zone, rng);
        world.buildings[building.id] = building;
        world.businesses[building.businessId] = establishBusiness(world, building, zone, founder, rng);
        tile.buildingId = building.id;
        refreshDevelopmentInsight(world, tile, true);
      }
    }
  });
  if (world.demand.residential >= 0.4) {
    for (const building of Object.values(world.buildings)) {
      if (building.kind === "residential" && !building.underConstruction && building.householdIds.length < building.capacity && building.hasPower && building.hasWater && rng.chance(0.35)) {
        building.utilityGraceDays = 30;
        building.utilityOutageDays = 0;
        fillNewHousing(world, building, rng);
      }
    }
  }
}

function rebalanceEmployment(world, rng) {
  const businesses = Object.values(world.businesses).filter((business) => !world.buildings[business.buildingId]?.underConstruction);
  const unemployed = Object.values(world.citizens).filter(
    (citizen) => citizen.alive && citizen.lifeStage === "adult" && !citizen.businessId,
  );
  unemployed.sort((a, b) => b.education - a.education || b.ambition - a.ambition);
  // Give every operating workplace a local worker before larger firms expand.
  for (const business of businesses.filter((candidate) => candidate.employees.filter((id) => world.citizens[id]?.alive).length === 0)) {
    const citizen = unemployed.shift();
    if (!citizen) break;
    assignCitizenToBusiness(world, citizen, business);
  }
  for (const citizen of unemployed) {
    const business = businesses
      .filter((candidate) => candidate.employees.length < candidate.openJobs)
      .sort((a, b) => (a.employees.length / a.openJobs) - (b.employees.length / b.openJobs) || b.cash - a.cash)[0];
    if (!business || !rng.chance(0.62)) {
      continue;
    }
    assignCitizenToBusiness(world, citizen, business);
  }
}

function findIndustrialFounder(world, rng) {
  const commercialWorkers = new Set(Object.values(world.businesses)
    .filter((business) => business.zone === ZONES.COMMERCIAL)
    .flatMap((business) => business.employees));
  const candidates = Object.values(world.citizens)
    .filter((citizen) => citizen.alive && citizen.lifeStage === "adult" && !citizen.businessOwnedId && citizen.cash > 650 && citizen.ambition > 42)
    .map((citizen) => ({ citizen, score: citizen.ambition + citizen.education * 3 + citizen.cash / 200 + (commercialWorkers.has(citizen.id) ? 22 : 0) + rng.next() * 12 }))
    .sort((a, b) => b.score - a.score || a.citizen.id.localeCompare(b.citizen.id, undefined, { numeric: true }));
  if (candidates.length) return candidates[0].citizen;
  return findFounder(world, rng);
}

function assignCitizenToBusiness(world, citizen, business) {
  if (!business.employees.includes(citizen.id)) business.employees.push(citizen.id);
  citizen.businessId = business.id;
  citizen.workplaceId = business.buildingId;
  citizen.eventLog.unshift(`Joined ${business.name} in ${dayToDateLabel(world.day, START_YEAR)}.`);
}

function updateLandValues(world) {
  for (let y = 0; y < world.map.height; y += 1) {
    for (let x = 0; x < world.map.width; x += 1) {
      const tile = world.map.tiles[y][x];
      const nearbyRoads = countNearby(world, x, y, (candidate) => candidate.zone === ZONES.ROAD, 2);
      const nearbyIndustry = countNearby(world, x, y, (candidate) => candidate.zone === ZONES.INDUSTRIAL, 3);
      const nearbyCommerce = countNearby(world, x, y, (candidate) => candidate.zone === ZONES.COMMERCIAL, 3);
      tile.landValue = clamp(0.45 + nearbyRoads * 0.06 + nearbyCommerce * 0.03 - nearbyIndustry * 0.05, 0.1, 1.2);
      tile.desirability = clamp(tile.landValue + ([ZONES.RESIDENTIAL_LOW, ZONES.RESIDENTIAL_HIGH].includes(tile.zone) ? 0.08 : 0), 0.1, 1.3);
    }
  }
}

function refreshDemand(world) {
  const stats = world.stats;
  const housingPressure = clamp((stats.population * .7 + 8 - stats.housingCapacity) / 55, -0.25, 0.55);
  const jobPressure = clamp((stats.population * 0.45 - stats.jobs) / 90, -0.2, 0.55);
  const unemploymentPressure = clamp(stats.unemploymentRate, 0, 0.75);
  const householdTaxDrag = Math.max(0, (world.city.propertyTaxMillage ?? world.city.taxRate * 1000) - 12) * .018;
  const businessTaxDrag = Math.max(0, (world.city.salesTaxRate ?? world.city.commerceTaxRate * 100) - 2.5) * .05;
  const welcomeBoost = world.progression.purchasedUpgrades.includes("welcome-office") ? 0.14 : 0;
  const unemploymentDrag = stats.population < 20 ? 0 : unemploymentPressure * .16;
  world.demand.residential = clamp(0.56 + housingPressure - unemploymentDrag - householdTaxDrag + welcomeBoost, 0.05, 1);
  if (stats.population < 25) world.demand.residential = Math.max(world.demand.residential, .7);
  world.demand.residentialLow = world.demand.residential;
  world.demand.residentialHigh = stats.population >= 250
    ? clamp(world.demand.residential - .08 + Math.min(.2, stats.population / 2500), .05, 1)
    : 0;
  world.demand.commercial = clamp(0.30 + Math.min(.24, stats.population / 160) + stats.averageHappiness / 420 - businessTaxDrag, 0.05, 1);
  world.demand.industrial = clamp(0.40 + jobPressure + unemploymentPressure * 0.12 - businessTaxDrag * 0.7, 0.05, 1);
}

function serviceCityDebt(world) {
  for (const loan of world.city.loans) {
    if (loan.remainingBalance <= 0 || loan.paymentsRemaining <= 0) {
      continue;
    }
    const interest = loan.remainingBalance * (loan.annualRate / 12);
    const scheduled = Math.min(loan.monthlyPayment, loan.remainingBalance + interest);
    if (world.city.funds >= scheduled) {
      const principal = Math.max(0, scheduled - interest);
      world.city.funds -= scheduled;
      world.city.accruedExpenses += scheduled;
      loan.remainingBalance = Math.max(0, loan.remainingBalance - principal);
      loan.paymentsRemaining -= 1;
      loan.delinquencyMonths = Math.max(0, (loan.delinquencyMonths ?? 0) - 1);
      world.city.creditScore = clamp(world.city.creditScore + 0.35, 0, 100);
    } else {
      loan.delinquencyMonths = (loan.delinquencyMonths ?? 0) + 1;
      const applicableRate = loan.delinquencyMonths >= 2 ? (loan.defaultRate ?? loan.annualRate + .04) : loan.annualRate;
      const defaultInterest = loan.remainingBalance * (applicableRate / 12);
      loan.remainingBalance += defaultInterest + scheduled * 0.02;
      world.city.creditScore = clamp(world.city.creditScore - 9, 0, 100);
      loan.disclosureStatus = "late payment";
      world.history.push({ day: world.day, type: "warning", message: `Missed payment to ${loan.bank}; the city's credit rating fell.` });
    }
  }
}

function closeCityLedger(world) {
  world.city.lastMonthRevenue = Math.round(world.city.accruedRevenue);
  world.city.lastMonthExpenses = Math.round(world.city.accruedExpenses);
  world.city.lastMonthResidentTax = Math.round(world.city.accruedResidentTax ?? 0);
  world.city.lastMonthCommerceTax = Math.round(world.city.accruedCommerceTax ?? 0);
  world.city.lastMonthPropertyTax = Math.round(world.city.accruedPropertyTax ?? 0);
  world.city.lastMonthSalesTax = Math.round(world.city.accruedSalesTax ?? 0);
  world.city.accruedRevenue = 0;
  world.city.accruedExpenses = 0;
  world.city.accruedResidentTax = 0;
  world.city.accruedCommerceTax = 0;
  world.city.accruedPropertyTax = 0;
  world.city.accruedSalesTax = 0;
  world.city.taxableSalesBase = 0;
  world.utilities.lastMonthImportCost = Math.round(world.utilities.currentMonthImportCost ?? 0);
  world.utilities.currentMonthImportCost = 0;
  world.utilities.lastMonthResidentFees = Math.round(world.utilities.currentMonthResidentFees ?? 0);
  world.utilities.currentMonthResidentFees = 0;
  world.utilities.monthlyFees = world.utilities.lastMonthResidentFees;
  world.utilities.lastMonthBusinessFees = Math.round(world.utilities.currentMonthBusinessFees ?? 0);
  world.utilities.currentMonthBusinessFees = 0;
}

function canAfford(world, amount) {
  return world.settings?.infiniteMoney || world.city.funds >= amount;
}

function isTileOwned(world, x, y) {
  return mapTileOwned(world.map, x, y);
}

function spendCityFunds(world, amount) {
  if (world.settings?.infiniteMoney) return;
  world.city.funds -= amount;
  world.city.dailyExpenses += amount;
  world.city.accruedExpenses += amount;
}

function ageCitizens(world, rng) {
  for (const citizen of Object.values(world.citizens)) {
    if (!citizen.alive) {
      continue;
    }
    citizen.age += 1 / 12;
    if (citizen.age >= 18 && citizen.lifeStage === "child") {
      citizen.lifeStage = "adult";
      citizen.eventLog.unshift(`Reached adulthood in ${dayToDateLabel(world.day, START_YEAR)}.`);
    }
    if (citizen.age >= 65 && citizen.lifeStage === "adult") {
      citizen.lifeStage = "retired";
      if (citizen.businessId && !citizen.businessOwnedId && rng.chance(0.45)) {
        const business = world.businesses[citizen.businessId];
        business.employees = business.employees.filter((id) => id !== citizen.id);
        citizen.businessId = null;
        citizen.workplaceId = null;
      }
      citizen.eventLog.unshift(`Retired in ${dayToDateLabel(world.day, START_YEAR)}.`);
    }
  }
}

export function simulateMonthlyCrime(world, rng) {
  world.crime ??= { rate: 4, unresolved: 0, incidentsThisYear: 0, murdersThisYear: 0, policeCapacity: 0, recentIncidents: [], incidentArchive: [] };
  const citizens = Object.values(world.citizens).filter((citizen) => citizen.alive);
  const adults = citizens.filter((citizen) => citizen.lifeStage === "adult");
  const policeStations = Object.values(world.buildings).filter((building) => building.type === BUILDING_TYPES.POLICE_STATION && !building.underConstruction);
  const policeCapacity = policeStations.reduce((sum, building) => sum + building.capacity, 0);
  const distress = world.stats.unemploymentRate * 32 + Math.max(0, 50 - world.stats.averageHappiness) * .45;
  const policing = Math.min(32, policeCapacity / Math.max(1, citizens.length) * 100);
  world.crime.policeCapacity = policeCapacity;
  world.crime.rate = clamp(4 + distress - policing, 1, 85);
  world.crime.unresolved = Math.max(0, world.crime.unresolved - Math.floor(policeCapacity / 12));

  for (const row of world.map.tiles) {
    for (const tile of row) {
      const serviceRisk = tile.buildingId && !world.buildings[tile.buildingId]?.hasPower ? 12 : 0;
      const policeDistance = policeStations.length ? Math.min(...policeStations.map((station) => Math.abs(station.x - tile.x) + Math.abs(station.y - tile.y))) : 99;
      tile.crimeRisk = Math.round(clamp(world.crime.rate + serviceRisk - Math.max(0, 16 - policeDistance * 2), 0, 100));
    }
  }

  if (adults.length < 2 || !rng.chance(clamp(citizens.length * world.crime.rate / 12000, 0, .88))) return;
  const candidates = adults.slice().sort((a, b) => crimePropensity(b) - crimePropensity(a) || a.id.localeCompare(b.id, undefined, { numeric: true }));
  const offender = candidates[Math.min(candidates.length - 1, rng.int(0, Math.max(0, Math.floor(candidates.length * .25))))];
  const victims = citizens.filter((citizen) => citizen.id !== offender.id);
  const victim = victims[rng.int(0, victims.length - 1)];
  const murder = world.crime.rate > 32 && rng.chance(.025 + world.crime.rate / 2500);
  const caught = rng.chance(clamp(.12 + policeCapacity / Math.max(20, citizens.length * .8), .12, .92));
  offender.criminalRecord ??= [];
  offender.criminalRecord.unshift({ day: world.day, offense: murder ? "Murder" : "Property crime", caught });
  offender.eventLog.unshift(`${caught ? "Arrested for" : "Suspected of"} ${murder ? "murder" : "a property crime"} on ${dayToDateLabel(world.day, START_YEAR)}.`);
  const incident = {
    id: `crime-${world.day}-${world.crime.incidentsThisYear + 1}`,
    day: world.day,
    type: murder ? "murder" : "property crime",
    offenderId: offender.id,
    victimId: victim.id,
    caught,
    location: victim.homeBuildingId ? { x: world.buildings[victim.homeBuildingId]?.x, y: world.buildings[victim.homeBuildingId]?.y } : null,
  };
  dispatchPolice(world, incident);
  world.crime.incidentsThisYear += 1;
  if (murder) {
    world.crime.murdersThisYear += 1;
    registerDeath(world, victim, rng);
    victim.eventLog[0] = `Killed in a crime on ${dayToDateLabel(world.day, START_YEAR)} at age ${Math.floor(victim.age)}.`;
  } else {
    victim.happiness = clamp(victim.happiness - 8, 0, 100);
    victim.eventLog.unshift(`Victim of a property crime on ${dayToDateLabel(world.day, START_YEAR)}.`);
  }
  if (!caught) world.crime.unresolved += 1;
  world.crime.recentIncidents.unshift(incident);
  world.crime.recentIncidents = world.crime.recentIncidents.slice(0, 20);
  world.crime.incidentArchive ??= [];
  world.crime.incidentArchive.unshift(incident);
  world.crime.incidentArchive = world.crime.incidentArchive.slice(0, 800);
  world.history.push({ day: world.day, type: "warning", message: `${murder ? "Murder" : "Crime"} reported involving ${offender.firstName} ${offender.lastName}; ${caught ? "police made an arrest" : "the case remains open"}.` });
}

function crimePropensity(citizen) {
  return (100 - citizen.happiness) * .45 + (100 - citizen.ambition) * .2 + (citizen.businessId ? 0 : 18) + (citizen.criminalRecord?.length ?? 0) * 12;
}

function registerDeath(world, citizen, rng) {
  citizen.alive = false;
  citizen.health = 0;
  citizen.eventLog.unshift(`Died in ${dayToDateLabel(world.day, START_YEAR)} at age ${Math.floor(citizen.age)}.`);
  if (citizen.businessId) {
    const business = world.businesses[citizen.businessId];
    if (business) {
      business.employees = business.employees.filter((id) => id !== citizen.id);
      if (business.ownerId === citizen.id) {
        const result = transferOrCloseBusiness(world, business, rng);
        world.history.push({
          day: world.day,
          type: result.transferred ? "business" : "warning",
          message: result.transferred ? `${result.owner.firstName} ${result.owner.lastName} took ownership of ${business.name}.` : `${business.name} closed because no qualified owner was available.`,
        });
      }
    }
  }
  const household = citizen.householdId ? world.households[citizen.householdId] : null;
  if (household) {
    household.members = household.members.filter((id) => id !== citizen.id);
  }
  world.stats.deathsThisYear += 1;
}

function attemptBirth(world, household, rng) {
  const adults = household.members
    .map((id) => world.citizens[id])
    .filter((citizen) => citizen && citizen.alive && citizen.lifeStage !== "child");
  if (adults.length < 1) {
    return false;
  }
  const surname = adults[0].lastName;
  const baby = {
    id: world.idState.citizen.next(),
    firstName: pickUnusedFirstName(world, surname, rng),
    lastName: surname,
    age: 0,
    education: 0,
    health: rng.int(75, 98),
    happiness: rng.int(55, 92),
    ambition: rng.int(10, 70),
    sociability: rng.int(10, 70),
    householdId: household.id,
    homeBuildingId: household.buildingId,
    workplaceId: null,
    businessId: null,
    alive: true,
    lifeStage: "child",
    cash: 0,
    partnerId: null,
    childrenIds: [],
    entrepreneurPotential: rollEntrepreneurPotential(rng),
    businessOwnedId: null,
    civicOccupation: null,
    residentSinceDay: world.day,
    townOfResidence: world.city.name,
    movedOutDay: null,
    interests: rollInterests(rng),
    eventLog: [`Born in ${dayToDateLabel(world.day, START_YEAR)}.`],
  };
  baby.voiceProfile = voiceProfileFromCitizen(baby);
  world.citizens[baby.id] = baby;
  household.members.push(baby.id);
  world.stats.birthsThisYear += 1;
}

function tryRelocateHousehold(world, household) {
  const options = Object.values(world.buildings).filter(
    (building) => building.kind === "residential" && building.householdIds.length < building.capacity,
  );
  const betterFit = options
    .filter((building) => building.rentPerHousehold <= household.rent * 0.95)
    .sort((a, b) => a.rentPerHousehold - b.rentPerHousehold)[0];
  if (!betterFit) {
    household.buildingId = null;
    household.rent = 0;
    household.members.forEach((citizenId) => {
      const citizen = world.citizens[citizenId];
      if (citizen) {
        citizen.homeBuildingId = null;
        citizen.happiness = clamp(citizen.happiness - 7, 0, 100);
      }
    });
    return false;
  }
  const current = household.buildingId ? world.buildings[household.buildingId] : null;
  if (current) {
    current.householdIds = current.householdIds.filter((id) => id !== household.id);
  }
  betterFit.householdIds.push(household.id);
  household.buildingId = betterFit.id;
  household.rent = betterFit.rentPerHousehold;
  household.members.forEach((citizenId) => {
    const citizen = world.citizens[citizenId];
    if (citizen) {
      citizen.homeBuildingId = betterFit.id;
    }
  });
  return true;
}

function moveHouseholdOut(world, household, reason) {
  if (world.testing?.lockResidentMoveOuts) {
    household.savings = Math.max(household.savings, 0);
    household.homelessMonths = 0;
    return;
  }
  const current = household.buildingId ? world.buildings[household.buildingId] : null;
  if (current) current.householdIds = current.householdIds.filter((id) => id !== household.id);
  world.formerResidents ??= {};
  for (const citizenId of household.members) {
    const citizen = world.citizens[citizenId];
    if (!citizen) continue;
    if (citizen.businessOwnedId) closeBusinessWithoutSuccessor(world, citizen.businessOwnedId);
    if (citizen.businessId) {
      const business = world.businesses[citizen.businessId];
      if (business) business.employees = business.employees.filter((id) => id !== citizen.id);
    }
    citizen.eventLog.unshift(`Moved away on ${dayToDateLabel(world.day, START_YEAR)}: ${reason}.`);
    citizen.movedOutDay = world.day;
    citizen.moveOutReason = reason;
    citizen.homeBuildingId = null;
    citizen.householdId = null;
    citizen.businessId = null;
    citizen.workplaceId = null;
    world.formerResidents[citizen.id] = citizen;
    delete world.citizens[citizen.id];
  }
  delete world.households[household.id];
}

function computeCommutePenalty(world, home, workplace) {
  if (!home || !workplace) {
    return 0;
  }
  const distance = Math.abs(home.x - workplace.x) + Math.abs(home.y - workplace.y);
  return distance / 80;
}

function computeCitizenWage(citizen, business) {
  return Math.round(business.wageBase * (0.85 + citizen.education * 0.03 + citizen.ambition * 0.0025));
}

function clearTile(world, tile) {
  if (tile.buildingId) {
    const building = world.buildings[tile.buildingId];
    if (building?.kind === "residential") {
      building.householdIds.forEach((householdId) => {
        const household = world.households[householdId];
        if (household) {
          household.buildingId = null;
          household.rent = 0;
          household.members.forEach((citizenId) => {
            const citizen = world.citizens[citizenId];
            if (citizen) {
              citizen.homeBuildingId = null;
            }
          });
        }
      });
    }
    if (building?.businessId) {
      const business = world.businesses[building.businessId];
      if (business) {
        const owner = world.citizens[business.ownerId];
        if (owner) owner.businessOwnedId = null;
        business.employees.forEach((citizenId) => {
          const citizen = world.citizens[citizenId];
          if (citizen) {
            citizen.businessId = null;
            citizen.workplaceId = null;
          }
        });
        delete world.businesses[building.businessId];
      }
    }
    delete world.buildings[tile.buildingId];
  }
  tile.zone = ZONES.EMPTY;
  tile.buildingId = null;
  tile.pipe = false;
  tile.powerLine = false;
  tile.developmentInsight = null;
}

function closeBusinessWithoutSuccessor(world, businessId) {
  const business = world.businesses[businessId];
  if (!business) return;
  for (const employeeId of business.employees) {
    const employee = world.citizens[employeeId];
    if (employee) {
      employee.businessId = null;
      employee.workplaceId = null;
    }
  }
  const businessBuilding = world.buildings[business.buildingId];
  if (businessBuilding) businessBuilding.businessId = null;
  delete world.businesses[business.id];
}

function hasRoadAccess(world, x, y) {
  return [
    [x + 1, y],
    [x - 1, y],
    [x, y + 1],
    [x, y - 1],
  ].some(([nx, ny]) => world.map.tiles[ny]?.[nx]?.zone === ZONES.ROAD);
}

function nearbyTiles(world, x, y) {
  return [[1, 0], [-1, 0], [0, 1], [0, -1]]
    .map(([dx, dy]) => world.map.tiles[y + dy]?.[x + dx])
    .filter(Boolean);
}

function touchesWater(world, x, y) {
  return nearbyTiles(world, x, y).some((tile) => tile.terrain === "water");
}

function adjacentWaterBody(world, x, y) {
  const water = nearbyTiles(world, x, y).find((tile) => tile.terrain === "water");
  if (!water) return null;
  return waterBodyKey(world, water.x, water.y);
}

function waterBodyKey(world, x, y) {
  const visited = new Set([`${x},${y}`]);
  const queue = [[x, y]];
  let minX = x;
  let minY = y;
  for (let index = 0; index < queue.length; index += 1) {
    const [cx, cy] = queue[index];
    minX = Math.min(minX, cx);
    minY = Math.min(minY, cy);
    for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
      const key = `${nx},${ny}`;
      if (visited.has(key) || world.map.tiles[ny]?.[nx]?.terrain !== "water") continue;
      visited.add(key);
      queue.push([nx, ny]);
    }
  }
  return `${minX},${minY}:${visited.size}`;
}

function countNearby(world, x, y, predicate, radius) {
  let total = 0;
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      if (dx === 0 && dy === 0) {
        continue;
      }
      const tile = world.map.tiles[y + dy]?.[x + dx];
      if (tile && predicate(tile)) {
        total += 1;
      }
    }
  }
  return total;
}

function createResidentialExpansion(world, tile, type, rng) {
  const constructionDays = rng.int(type === BUILDING_TYPES.APARTMENT ? 12 : 7, type === BUILDING_TYPES.APARTMENT ? 18 : 12);
  return {
    hasPower: false,
    hasWater: false,
    waterContaminated: false,
    utilityGraceDays: 30,
    utilityOutageDays: 0,
    id: world.idState.building.next(),
    kind: "residential",
    type,
    x: tile.x,
    y: tile.y,
    zone: tile.zone,
    orientation: resolveResidentialRoadFrontage(world, tile) ?? "front",
    condition: rng.int(74, 98),
    capacity: type === BUILDING_TYPES.APARTMENT ? rng.int(6, 10) : rng.int(1, 3),
    householdIds: [],
    businessId: null,
    rentPerHousehold: type === BUILDING_TYPES.APARTMENT ? rng.int(640, 860) : rng.int(900, 1250),
    assessedValue: 0,
    taxableValue: 0,
    propertyTaxBill: 0,
    propertyTaxArrears: 0,
    workers: 0,
    underConstruction: true,
    constructionDaysRemaining: constructionDays,
    constructionTotalDays: constructionDays,
    completedDay: null,
  };
}

function advanceConstruction(world, rng) {
  for (const building of Object.values(world.buildings)) {
    if (!building.underConstruction) continue;
    building.constructionDaysRemaining = Math.max(0, (building.constructionDaysRemaining ?? 1) - 1);
    if (building.constructionDaysRemaining > 0) continue;
    building.underConstruction = false;
    building.completedDay = world.day;
    building.utilityGraceDays = 30;
    if (building.kind === "residential") fillNewHousing(world, building, rng);
    const label = building.kind === "residential" ? "A home" : "A workplace";
    world.history.push({ day: world.day, type: "construction", message: `${label} finished construction at ${building.x}, ${building.y}.` });
    const tile = world.map.tiles[building.y]?.[building.x];
    if (tile) refreshDevelopmentInsight(world, tile, true);
  }
}

function fillNewHousing(world, building, rng) {
  const unhoused = Object.values(world.households).filter((household) => !household.buildingId);
  const incoming = Math.min(building.capacity, unhoused.length + Math.max(1, Math.floor(building.capacity / 2)));
  for (let index = 0; index < incoming; index += 1) {
    let household = unhoused[index];
    if (!household) {
      household = createSyntheticHousehold(world, building, rng);
    } else {
      household.buildingId = building.id;
      household.rent = building.rentPerHousehold;
      household.members.forEach((citizenId) => {
        const citizen = world.citizens[citizenId];
        if (citizen) {
          citizen.homeBuildingId = building.id;
          citizen.happiness = clamp(citizen.happiness + 6, 0, 100);
        }
      });
    }
    building.householdIds.push(household.id);
  }
}

function createSyntheticHousehold(world, building, rng) {
  const surname = rng.pick(LAST_NAMES);
  const members = [];
  const shape = rng.pick([
    { adults: 1, children: 0, weight: 26 },
    { adults: 1, children: 1, weight: 10 },
    { adults: 2, children: 0, weight: 28 },
    { adults: 2, children: 1, weight: 18 },
    { adults: 2, children: 2, weight: 12 },
    { adults: 3, children: 0, weight: 6 },
  ].flatMap((entry) => Array.from({ length: entry.weight }, () => entry)));
  const adultCount = Math.min(building.capacity <= 1 ? 1 : 3, shape.adults);
  const childCount = Math.max(0, Math.min(3, shape.children, building.capacity + 2 - adultCount));
  for (let index = 0; index < adultCount + childCount; index += 1) {
    const child = index >= adultCount;
    const citizen = {
      id: world.idState.citizen.next(),
      firstName: pickUnusedFirstName(world, surname, rng),
      lastName: surname,
      age: child ? rng.int(0, 17) : rng.int(19, 76),
      education: child ? rng.int(0, 6) : rng.int(1, 9),
      health: rng.int(55, 96),
      happiness: rng.int(40, 82),
      ambition: rng.int(20, 95),
      sociability: rng.int(15, 90),
      householdId: null,
      homeBuildingId: building.id,
      workplaceId: null,
      businessId: null,
      alive: true,
      lifeStage: child ? "child" : "adult",
      cash: rng.int(50, 1400),
      partnerId: null,
      childrenIds: [],
      entrepreneurPotential: rollEntrepreneurPotential(rng),
      businessOwnedId: null,
      civicOccupation: null,
      residentSinceDay: world.day,
      townOfResidence: world.city.name,
      movedOutDay: null,
      interests: rollInterests(rng),
      currentNeed: null,
      eventLog: [`Moved into the city on ${dayToDateLabel(world.day, START_YEAR)}.`],
    };
    citizen.currentNeed = chooseResidentNeed(citizen, rng);
    citizen.voiceProfile = voiceProfileFromCitizen(citizen);
    world.citizens[citizen.id] = citizen;
    members.push(citizen.id);
  }
  const household = {
    id: world.idState.household.next(),
    name: `${surname} Household`,
    members,
    buildingId: building.id,
    savings: rng.int(200, 6000),
    monthlyIncome: 0,
    monthlyExpenses: building.rentPerHousehold + rng.int(180, 540),
    rent: building.rentPerHousehold,
    serviceExpectations: {
      power: world.city.reputation?.powerExpectation ?? 1,
      water: world.city.reputation?.waterExpectation ?? 1,
      safety: world.city.reputation?.safetyExpectation ?? 1,
    },
  };
  world.households[household.id] = household;
  members.forEach((memberId) => {
    world.citizens[memberId].householdId = household.id;
  });
  return household;
}

function chooseResidentNeed(citizen, rng) {
  const interests = citizen.interests ?? [];
  if (citizen.lifeStage === "child") return rng.pick(["I'd like safer streets", "I'd like a park", "I'd like a quiet home", "I'd like family services"]);
  if (citizen.age >= 66) return rng.pick(["I'd appreciate reliable utilities", "I'd appreciate quiet streets", "I'd appreciate close shops", "I'd appreciate safer streets"]);
  if (interests.includes("good jobs") || citizen.ambition > 72) return rng.pick(["I'd like better work", "I'd like a business chance", "I'd like better transport"]);
  if (interests.includes("nightlife") || citizen.sociability > 72) return rng.pick(["I'd like a cafe", "I'd like more events", "I'd like more shops"]);
  if (interests.includes("environment") || interests.includes("green space")) return rng.pick(["I'd like lake access", "I'd like more green space", "I'd like clean water"]);
  if (interests.includes("low taxes")) return "I'd appreciate fair taxes";
  if (interests.includes("public safety")) return "I'd appreciate safer streets";
  return rng.pick(["I'd like steady work", "I'd like reliable utilities", "I'd like affordable housing", "I'd like more shops"]);
}

function pickUnusedFirstName(world, surname, rng) {
  const used = new Set(Object.values(world.citizens).map((citizen) => `${citizen.firstName} ${citizen.lastName}`.toLowerCase()));
  const offset = rng.int(0, FIRST_NAMES.length - 1);
  for (let index = 0; index < FIRST_NAMES.length; index += 1) {
    const firstName = FIRST_NAMES[(offset + index) % FIRST_NAMES.length];
    if (!used.has(`${firstName} ${surname}`.toLowerCase())) return firstName;
  }
  return rng.pick(FIRST_NAMES);
}

function createWorkplaceExpansion(world, tile, zone, rng) {
  const constructionDays = rng.int(9, 15);
  return {
    hasPower: false,
    hasWater: false,
    waterContaminated: false,
    utilityGraceDays: 30,
    utilityOutageDays: 0,
    id: world.idState.building.next(),
    kind: "workplace",
    type: zone === ZONES.INDUSTRIAL ? BUILDING_TYPES.FACTORY : BUILDING_TYPES.SHOP,
    orientation: zone === ZONES.INDUSTRIAL ? resolveIndustrialRoadFrontage(world, tile) ?? (rng.chance(.5) ? "south" : "north") : null,
    x: tile.x,
    y: tile.y,
    zone,
    condition: rng.int(70, 98),
    capacity: 0,
    householdIds: [],
    businessId: world.idState.business.next(),
    rentPerHousehold: 0,
    assessedValue: 0,
    taxableValue: 0,
    propertyTaxBill: 0,
    propertyTaxArrears: 0,
    workers: 0,
    underConstruction: true,
    constructionDaysRemaining: constructionDays,
    constructionTotalDays: constructionDays,
    completedDay: null,
  };
}

function resolveResidentialRoadFrontage(world, tile) {
  const roadAt = (x, y) => world.map.tiles[y]?.[x]?.zone === ZONES.ROAD;
  if (roadAt(tile.x, tile.y + 1)) return "front";
  if (roadAt(tile.x, tile.y - 1)) return "back";
  if (roadAt(tile.x - 1, tile.y)) return "left";
  if (roadAt(tile.x + 1, tile.y)) return "right";
  return null;
}

function resolveIndustrialRoadFrontage(world, tile) {
  const roadAt = (x, y) => world.map.tiles[y]?.[x]?.zone === ZONES.ROAD;
  if (roadAt(tile.x, tile.y - 1)) return "north";
  if (roadAt(tile.x, tile.y + 1)) return "south";
  if (roadAt(tile.x - 1, tile.y)) return "left";
  if (roadAt(tile.x + 1, tile.y)) return "right";
  return null;
}

function snapshotMetrics(world) {
  return {
    day: world.day,
    population: world.stats.population,
    happiness: Math.round(world.stats.averageHappiness),
    unemployment: world.stats.unemploymentRate,
    funds: world.city.funds,
  };
}
