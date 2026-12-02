import { DEVELOPMENT_THRESHOLDS, ZONES } from "../core/constants.js";
import { ensureVoiceProfile, residentSiteView } from "./residentVoice.js";

const VOICE_VERSION = 4;

export function getDevelopmentBrief(world, tile) {
  if (![ZONES.RESIDENTIAL_LOW, ZONES.RESIDENTIAL_HIGH, ZONES.COMMERCIAL, ZONES.INDUSTRIAL].includes(tile.zone)) return null;
  // Development language is an inspection aid, not simulation state. Refresh it
  // lazily so a large city does not generate unseen resident commentary each month.
  return refreshDevelopmentInsight(world, tile);
}

export function refreshDevelopmentInsight(world, tile, force = false) {
  const zone = tile.zone;
  if (![ZONES.RESIDENTIAL_LOW, ZONES.RESIDENTIAL_HIGH, ZONES.COMMERCIAL, ZONES.INDUSTRIAL].includes(zone)) return null;
  const demand = world.demand[zone] ?? world.demand.residential;
  const threshold = DEVELOPMENT_THRESHOLDS[zone];
  const building = tile.buildingId ? world.buildings[tile.buildingId] : null;
  const signature = insightSignature(world, tile, building);
  // Hover and inspection may ask for this record repeatedly. A new voice is only
  // warranted when an authoritative simulation fact changes its signature.
  if (tile.developmentInsight?.voiceVersion === VOICE_VERSION && tile.developmentInsight?.signature === signature) return tile.developmentInsight;
  const reasons = developmentReasons(world, zone, building);
  const citizens = building && !building.underConstruction ? relevantResidents(world, tile, building) : [];
  const hasDirectSpeakers = Boolean(building?.householdIds?.length || building?.businessId);
  const start = citizens.length && !hasDirectSpeakers ? stableHash(`${tile.x}:${tile.y}`) % citizens.length : 0;
  const opinions = [];
  const speakerNames = new Set();
  const usedTexts = new Set();
  for (const citizen of citizens.slice(start).concat(citizens.slice(0, start))) {
    const name = `${citizen.firstName} ${citizen.lastName}`;
    if (speakerNames.has(name)) continue;
    speakerNames.add(name);
    ensureVoiceProfile(citizen);
    let view;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      view = residentSiteView(world, citizen, tile, building, demand, reasons[opinions.length % reasons.length], opinions.length + attempt);
      if (!usedTexts.has(view.text)) break;
    }
    usedTexts.add(view.text);
    opinions.push({
      citizenId: citizen.id,
      name,
      interests: citizen.interests ?? [],
      point: view.point,
      text: view.text,
    });
    if (opinions.length === 2) break;
  }
  const insight = {
    voiceVersion: VOICE_VERSION,
    signature,
    revision: (tile.developmentInsight?.revision ?? 0) + 1,
    updatedDay: world.day,
    outlook: demand >= threshold + .25 ? "Strong" : demand >= threshold ? "Viable" : "Stalled",
    score: Math.round(demand * 100),
    summary: `${capitalize(zone)} interest is ${demand >= threshold + .25 ? "strong" : demand >= threshold ? "workable" : "too weak for construction"} because ${reasons.join("; ")}.`,
    reasons,
    opinions,
  };
  tile.developmentInsight = insight;
  if (building) building.developmentInsight = insight;
  return insight;
}

function developmentReasons(world, zone, building) {
  const reasons = [];
  if ([ZONES.RESIDENTIAL_LOW, ZONES.RESIDENTIAL_HIGH].includes(zone)) {
    if (world.stats.housingCapacity > world.stats.population * 2.4) reasons.push("there are already more available homes than incoming households need");
    if ((world.city.propertyTaxMillage ?? world.city.taxRate * 1000) > 16) reasons.push("resident taxes are discouraging some prospective households");
    if (world.stats.unemploymentRate > .18) reasons.push("weak job security is slowing move-ins");
    if (building?.householdIds.length >= building?.capacity) reasons.push("this building is fully occupied");
  } else if (zone === ZONES.COMMERCIAL) {
    if (world.stats.population < 30) reasons.push("the customer base is still small");
    if ((world.city.salesTaxRate ?? world.city.commerceTaxRate * 100) > 3.5) reasons.push("commercial taxes are narrowing expected margins");
    if (world.stats.averageHappiness < 45) reasons.push("households have little confidence to spend locally");
  } else {
    if (world.stats.jobs > world.stats.population * .55) reasons.push("existing employers already have more positions than the workforce can fill");
    if (world.stats.unemploymentRate < .06 && world.stats.population > 20) reasons.push("qualified labor is scarce");
  }
  if (world.utilities.powerCapacity < world.utilities.powerDemand + 14) reasons.push("the connected electricity network has no safe capacity for another building");
  if (world.utilities.waterCapacity < world.utilities.waterDemand + 14) reasons.push("the connected pipe is near its water capacity");
  if ((world.utilities.sewageCapacity ?? 0) < (world.utilities.sewageDemand ?? 0) + 14) reasons.push("the connected pipe is near its sewage capacity");
  if (!reasons.length) reasons.push(building ? "the site is operating under stable local conditions" : "the site is viable and is waiting for a developer");
  return reasons;
}

function insightSignature(world, tile, building) {
  return [
    tile.zone, Boolean(building), building?.kind, building?.type, building?.businessId, building?.ownerId,
    building?.householdIds.length ?? 0, building?.capacity ?? 0, Boolean(building?.underConstruction),
    Boolean(building?.hasPower), Boolean(building?.hasWater), Boolean(building?.hasSewage), building?.utilityOutageDays ?? 0,
    Math.round((world.demand[tile.zone] ?? world.demand.residential) * 20), Math.round(world.stats.population / 5), Math.round(world.stats.housingCapacity / 5),
    Math.round(world.stats.unemploymentRate * 20), Math.round(world.stats.averageHappiness / 5), Math.round(world.city.taxRate * 100),
    Math.round(world.city.commerceTaxRate * 100), world.utilities.powerCapacity - world.utilities.powerDemand,
    world.utilities.waterCapacity - world.utilities.waterDemand, (world.utilities.sewageCapacity ?? 0) - (world.utilities.sewageDemand ?? 0),
  ].join(":");
}

function relevantResidents(world, tile, building) {
  const ids = [];
  for (const householdId of building?.householdIds ?? []) ids.push(...(world.households[householdId]?.members ?? []));
  const business = building?.businessId ? world.businesses[building.businessId] : null;
  if (business) ids.push(business.ownerId, ...business.employees);
  const direct = [...new Set(ids)].map((id) => world.citizens[id]).filter((citizen) => citizen?.alive && citizen.age >= 13);
  const nearby = Object.values(world.citizens)
    .filter((citizen) => citizen.alive && citizen.age >= 13 && !ids.includes(citizen.id) && citizen.homeBuildingId)
    .map((citizen) => ({ citizen, home: world.buildings[citizen.homeBuildingId] }))
    .filter(({ home }) => home)
    .sort((a, b) => {
      const distanceA = Math.abs(a.home.x - tile.x) + Math.abs(a.home.y - tile.y);
      const distanceB = Math.abs(b.home.x - tile.x) + Math.abs(b.home.y - tile.y);
      return distanceA - distanceB || a.citizen.id.localeCompare(b.citizen.id, undefined, { numeric: true });
    })
    .map(({ citizen }) => citizen);
  const citywide = Object.values(world.citizens)
    .filter((citizen) => citizen.alive && citizen.age >= 13 && !ids.includes(citizen.id))
    .sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
  return [...direct, ...nearby, ...citywide.filter((citizen) => !nearby.includes(citizen))];
}

function capitalize(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function stableHash(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}
