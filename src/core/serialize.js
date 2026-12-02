import { INITIAL_SEED, TOOL_DEFS } from "./constants.js";
import { createFreshWorld } from "../sim/systems.js";
import { interestsFromId } from "../sim/interests.js";
import { onlinePersonaFromCitizen, voiceProfileFromCitizen } from "../sim/residentVoice.js";
import { recomputeStats } from "../sim/createWorld.js";
import { ensureLandRegistry, recomputeOwnedBounds } from "./land.js";

export function serializeWorld(world) {
  const idState = Object.fromEntries(
    Object.entries(world.idState).map(([key, factory]) => [key, typeof factory.state === "function" ? factory.state() : factory]),
  );
  return JSON.stringify({
    version: 1,
    savedAt: new Date().toISOString(),
    world: {
      ...world,
      idState,
    },
  });
}

export function deserializeWorld(raw) {
  const parsed = JSON.parse(raw);
  if (!parsed || parsed.version !== 1 || !parsed.world) {
    throw new Error("Unsupported save format.");
  }
  return hydrateWorld(parsed.world);
}

function hydrateWorld(savedWorld) {
  const fresh = createFreshWorld(savedWorld.seed ?? INITIAL_SEED);
  const world = {
    ...fresh,
    ...savedWorld,
    pendingDayProgress: (savedWorld.timeOfDayHours ?? 8) / 24,
    city: {
      ...fresh.city,
      ...savedWorld.city,
      commerceTaxRate: savedWorld.city?.commerceTaxRate ?? savedWorld.city?.payrollTaxRate ?? fresh.city.commerceTaxRate,
      propertyTaxMillage: savedWorld.city?.propertyTaxMillage ?? Math.round((savedWorld.city?.taxRate ?? fresh.city.taxRate) * 1000),
      salesTaxRate: savedWorld.city?.salesTaxRate ?? Math.round((savedWorld.city?.commerceTaxRate ?? fresh.city.commerceTaxRate) * 1000) / 10,
      salesTaxAuthority: savedWorld.city?.salesTaxAuthority ?? true,
      loans: savedWorld.city?.loans ?? [],
    },
    stats: {
      ...fresh.stats,
      ...savedWorld.stats,
    },
    settings: {
      ...fresh.settings,
      ...savedWorld.settings,
    },
    formerResidents: savedWorld.formerResidents ?? {},
    map: {
      ...fresh.map,
      ...savedWorld.map,
      ownedBounds: savedWorld.map?.ownedBounds ?? fresh.map.ownedBounds,
      tiles: savedWorld.map?.tiles?.map((row, y) => row.map((tile, x) => ({ ...fresh.map.tiles[y]?.[x], ...tile }))) ?? fresh.map.tiles,
    },
    regionalTowns: savedWorld.regionalTowns ?? fresh.regionalTowns,
    externalOwners: savedWorld.externalOwners ?? fresh.externalOwners,
    utilities: {
      ...fresh.utilities,
      ...savedWorld.utilities,
    },
    crime: {
      ...fresh.crime,
      ...savedWorld.crime,
      recentIncidents: (savedWorld.crime?.recentIncidents ?? []).map(hydrateIncident),
      incidentArchive: (savedWorld.crime?.incidentArchive ?? savedWorld.crime?.recentIncidents ?? []).map(hydrateIncident),
    },
    traffic: {
      version: savedWorld.traffic?.version ?? 2,
      journeys: savedWorld.traffic?.journeys ?? [],
      lastSpawnDay: savedWorld.traffic?.lastSpawnDay ?? savedWorld.traffic?.lastUpdatedDay ?? 0,
    },
    government: {
      ...fresh.government,
      ...savedWorld.government,
    },
    policyOutcomes: {
      ...fresh.policyOutcomes,
      ...savedWorld.policyOutcomes,
    },
    progression: {
      ...fresh.progression,
      ...savedWorld.progression,
      claimedGoals: savedWorld.progression?.claimedGoals ?? [],
      purchasedUpgrades: savedWorld.progression?.purchasedUpgrades ?? [],
      unlocksAnnounced: savedWorld.progression?.unlocksAnnounced ?? [],
    },
    civicGroups: savedWorld.civicGroups ?? fresh.civicGroups,
    civicIntelligence: {
      ...fresh.civicIntelligence,
      ...savedWorld.civicIntelligence,
      topIssues: savedWorld.civicIntelligence?.topIssues ?? [],
      history: savedWorld.civicIntelligence?.history ?? [],
    },
    citizens: Object.fromEntries(Object.entries(savedWorld.citizens ?? {}).map(([id, citizen]) => {
      const hydrated = {
        entrepreneurPotential: numericId(id) % 10 === 0,
        businessOwnedId: null,
        civicOccupation: null,
        criminalRecord: [],
        interests: interestsFromId(id),
        residentSinceDay: 1,
        townOfResidence: savedWorld.city?.name ?? fresh.city.name,
        movedOutDay: null,
        ...citizen,
      };
      hydrated.voiceProfile ??= voiceProfileFromCitizen(hydrated);
      hydrated.onlinePersona ??= onlinePersonaFromCitizen(hydrated);
      return [id, hydrated];
    })),
    businesses: Object.fromEntries(Object.entries(savedWorld.businesses ?? {}).map(([id, business]) => [id, {
      ownerId: null,
      employees: [],
      ...business,
    }])),
    buildings: Object.fromEntries(Object.entries(savedWorld.buildings ?? {}).map(([id, building]) => [id, {
      hasPower: false,
      hasWater: false,
      waterContaminated: false,
      utilityGraceDays: 30,
      utilityOutageDays: 0,
      underConstruction: false,
      constructionDaysRemaining: 0,
      constructionTotalDays: 0,
      completedDay: savedWorld.day ?? 1,
      ...building,
    }])),
    idState: fresh.idState,
  };
  reconcileRecentCrimeRecords(world);
  if (!TOOL_DEFS.some(tool => tool.id === world.selectedTool)) world.selectedTool = "inspect";
  // Scope-reduced saves discard discontinued Civic Web, mature-policy, and
  // countryhood state while preserving the city, residents, and crime history.
  delete world.civicWeb;
  delete world.communityNet;
  delete world.publicPage;
  delete world.settings.matureThemes;
  delete world.government.isCountry;
  delete world.government.countryName;
  delete world.government.foundedDay;
  delete world.government.laws;
  delete world.government.enactedLaws;
  // A city with no placed buildings is still a blank canvas. Safely refresh
  // those early saves to the current terrain rules while retaining its name,
  // seed, starter highway, ownership, and any player-selected settings.
  const hasPlacedBuildings = Object.keys(savedWorld.buildings ?? {}).length > 0;
  const usesLegacyTerrain = (savedWorld.map?.generatorVersion ?? 0) < fresh.map.generatorVersion;
  if (!hasPlacedBuildings && usesLegacyTerrain) {
    world.map.generatorVersion = fresh.map.generatorVersion;
    world.map.terrainPlan = fresh.map.terrainPlan;
    for (let y = 0; y < world.map.height; y += 1) {
      for (let x = 0; x < world.map.width; x += 1) {
        const current = world.map.tiles[y]?.[x];
        const generated = fresh.map.tiles[y]?.[x];
        if (!current || !generated) continue;
        current.terrain = generated.terrain;
        current.waterKind = generated.waterKind;
      }
    }
  }
  world.map.ownedBounds = {
    minX: Math.min(world.map.ownedBounds.minX, fresh.map.ownedBounds.minX),
    maxX: Math.max(world.map.ownedBounds.maxX, fresh.map.ownedBounds.maxX),
    minY: Math.min(world.map.ownedBounds.minY, fresh.map.ownedBounds.minY),
    maxY: Math.max(world.map.ownedBounds.maxY, fresh.map.ownedBounds.maxY),
  };
  delete world.map.ownedAreas;
  delete world.map.expansionAreas;
  delete world.map.worldGenerationVersion;
  // Older saves stored a single rectangle. Migrate it once to explicit plots
  // so future purchases do not silently grant the whole enclosing rectangle.
  ensureLandRegistry(world.map);
  recomputeOwnedBounds(world.map);
  for (const tile of world.map.tiles.flat()) {
    // Older saves predate terrain generation. Only absent terrain is assumed dry;
    // generated terrain is canonical saved world state and must survive reloads.
    tile.terrain ??= "land";
    // Version 6 records hydrology so river and coastline visuals survive reloads.
    if (tile.terrain === "water") tile.waterKind ??= "coast";
    else tile.waterKind = null;
    // Keep old city networks intact after retiring the sidewalk road tool.
    if (tile.zone === "sidewalkRoad") {
      tile.zone = "road";
    }
    if (tile.zone === "road") tile.roadType = "twoLane";
    else tile.roadType = null;
    delete tile.ground;
    tile.undergroundCable ??= false;
    if (tile.zone === "residential") tile.zone = "residentialLow";
    tile.zonedDay ??= ["residentialLow", "residentialHigh", "commercial", "industrial"].includes(tile.zone) ? 1 : null;
  }
  for (const building of Object.values(world.buildings)) {
    if (building.zone === "residential") building.zone = "residentialLow";
  }
  // Lakeshore capacity supersedes the retired Water Works and Sewage Works.
  // Removing these obsolete service buildings prevents an old save from
  // presenting facilities that can no longer be placed or maintained.
  for (const [id, building] of Object.entries(world.buildings)) {
    if (!["waterPump", "sewagePlant"].includes(building.type)) continue;
    const tile = world.map.tiles[building.y]?.[building.x];
    if (tile?.buildingId === id) tile.buildingId = null;
    delete world.buildings[id];
  }
  for (const [entity, factory] of Object.entries(world.idState)) {
    const savedNext = savedWorld.idState?.[entity];
    factory.restore(Number.isFinite(savedNext) ? savedNext : inferNextId(world, entity));
  }
  reconcileBusinessOwners(world);
  recomputeStats(world);
  return world;
}

function hydrateIncident(incident) {
  return {
    requiresPolice: true,
    ...incident,
    response: incident.response ? {
      source: "regional",
      stationId: null,
      route: [],
      ...incident.response,
    } : null,
  };
}

function reconcileRecentCrimeRecords(world) {
  const archiveById = new Map((world.crime.incidentArchive ?? []).map((incident) => [incident.id, incident]));
  world.crime.recentIncidents = (world.crime.recentIncidents ?? []).map((incident) => archiveById.get(incident.id) ?? incident);
}

function reconcileBusinessOwners(world) {
  const usedNames = new Set();
  const usedOwners = new Set();
  for (const business of Object.values(world.businesses)) {
    const externalOwner = (world.externalOwners ?? []).find((owner) => owner.id === business.ownerId);
    if (business.ownerExternal && externalOwner) {
      business.ownerOriginTown = externalOwner.originTown;
      usedNames.add(String(business.name).toLowerCase());
      usedOwners.add(externalOwner.id);
      continue;
    }
    let owner = world.citizens[business.ownerId];
    if (!owner?.alive || usedOwners.has(owner.id)) {
      owner = Object.values(world.citizens).find((citizen) => citizen.alive && citizen.lifeStage === "adult" && !citizen.businessOwnedId && !usedOwners.has(citizen.id));
    }
    if (!owner) {
      const building = world.buildings[business.buildingId];
      if (building) building.businessId = null;
      delete world.businesses[business.id];
      continue;
    }
    owner.entrepreneurPotential = true;
    owner.businessOwnedId = business.id;
    owner.businessId = business.id;
    owner.workplaceId = business.buildingId;
    business.ownerId = owner.id;
    usedOwners.add(owner.id);
    if (!business.employees.includes(owner.id)) business.employees.unshift(owner.id);
    const baseName = business.name || `${owner.firstName}'s Business`;
    let uniqueName = baseName;
    let suffix = 2;
    while (usedNames.has(uniqueName.toLowerCase())) uniqueName = `${baseName} ${suffix++}`;
    business.name = uniqueName;
    usedNames.add(uniqueName.toLowerCase());
  }
}

function numericId(id) {
  const value = Number(String(id).split("-").pop());
  return Number.isFinite(value) ? value : 0;
}

function inferNextId(world, entity) {
  const collectionName = entity === "business" ? "businesses" : `${entity}s`;
  const ids = Object.keys(world[collectionName] ?? {});
  return ids.reduce((highest, id) => {
    const number = Number(id.split("-").pop());
    return Number.isFinite(number) ? Math.max(highest, number + 1) : highest;
  }, 1);
}
