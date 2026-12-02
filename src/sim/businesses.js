import { ZONES } from "../core/constants.js";

const BUSINESS_TYPES = {
  commercial: [
    { sector: "cafe", suffixes: ["Cafe", "Coffee House", "Corner", "Hangout"], goods: ["coffee", "baked goods", "lunch"] },
    { sector: "restaurant", suffixes: ["Kitchen", "Grill", "Diner", "Noodle Bar"], goods: ["meals", "takeaway food", "dinner service"] },
    { sector: "clothing", suffixes: ["Outfitters", "Hoodies", "Clothing Co.", "Streetwear"], goods: ["hoodies", "shirts", "uniforms"] },
    { sector: "retail", suffixes: ["Market", "General Store", "Goods", "Supply"], goods: ["groceries", "household goods", "daily supplies"] },
    { sector: "automotive", suffixes: ["Automotive", "Motors", "Auto Care", "Garage"] },
    { sector: "services", suffixes: ["Repairs", "Workshop", "Services", "Studio"] },
  ],
  industrial: [
    { sector: "textiles", suffixes: ["Textile Works", "Garment Factory", "Stitchworks", "Apparel Manufacturing"], supplies: ["hoodies", "shirts", "uniforms"] },
    { sector: "food-production", suffixes: ["Food Works", "Bakery Supply", "Kitchen Supply", "Provisioners"], supplies: ["baked goods", "lunch", "meals"] },
    { sector: "manufacturing", suffixes: ["Manufacturing", "Works", "Fabrication", "Industries"], supplies: ["parts", "fixtures", "equipment"] },
    { sector: "logistics", suffixes: ["Freight", "Logistics", "Distribution", "Warehousing"], supplies: ["delivery capacity", "storage", "stock movement"] },
  ],
};

const CHAIN_BRANDS = ["Harbor & Thread", "Civic Cup", "Lot 12 Market", "Foundry Goods", "Greenline Outfitters", "Mainway Cafe"];

export function rollEntrepreneurPotential(rng) {
  return rng.chance(0.1);
}

export function findFounder(world, rng) {
  const candidates = Object.values(world.citizens)
    .filter((citizen) => isEligibleFounder(citizen, world))
    .map((citizen) => ({ citizen, score: founderScore(citizen) + rng.next() * 18 }))
    .sort((a, b) => b.score - a.score || a.citizen.id.localeCompare(b.citizen.id, undefined, { numeric: true }));
  return candidates[0]?.citizen ?? null;
}

export function findExternalFounder(world, rng) {
  const activeOwners = new Set(Object.values(world.businesses).map((business) => business.ownerId));
  const candidates = (world.externalOwners ?? []).filter((owner) => !activeOwners.has(owner.id));
  return candidates.length ? rng.pick(candidates) : null;
}

export function establishBusiness(world, building, zone, founder, rng) {
  const industrial = zone === ZONES.INDUSTRIAL;
  const type = rng.pick(BUSINESS_TYPES[industrial ? "industrial" : "commercial"]);
  const business = {
    id: building.businessId,
    buildingId: building.id,
    ownerId: founder.id,
    ownerExternal: Boolean(founder.external),
    ownerOriginTown: founder.originTown ?? null,
    zone,
    name: uniqueBusinessName(world, founder, type, rng),
    sector: type.sector,
    goods: type.goods ?? [],
    supplies: type.supplies ?? [],
    brandFamily: rng.chance(0.18) ? rng.pick(CHAIN_BRANDS) : null,
    supplierBusinessId: industrial ? null : findSupplierBusinessId(world, type, rng),
    clientBusinessIds: [],
    openJobs: industrial ? rng.int(16, 30) : rng.int(7, 16),
    payroll: 0,
    cash: rng.int(18000, 54000),
    employees: founder.external ? [] : [founder.id],
    wageBase: industrial ? rng.int(128, 176) : rng.int(104, 156),
  };
  if (!founder.external) {
    leaveCurrentEmployment(world, founder);
    founder.businessOwnedId = business.id;
    founder.businessId = business.id;
    founder.workplaceId = building.id;
    founder.eventLog.unshift(`Founded ${business.name}.`);
  }
  if (business.supplierBusinessId && world.businesses[business.supplierBusinessId]) {
    world.businesses[business.supplierBusinessId].clientBusinessIds ??= [];
    world.businesses[business.supplierBusinessId].clientBusinessIds.push(business.id);
  }
  return business;
}

export function transferOrCloseBusiness(world, business, rng) {
  const formerOwner = world.citizens[business.ownerId];
  if (formerOwner) formerOwner.businessOwnedId = null;
  const successor = findFounder(world, rng);
  if (successor) {
    leaveCurrentEmployment(world, successor);
    business.ownerId = successor.id;
    business.ownerExternal = false;
    business.ownerOriginTown = null;
    if (!business.employees.includes(successor.id)) business.employees.unshift(successor.id);
    successor.businessOwnedId = business.id;
    successor.businessId = business.id;
    successor.workplaceId = business.buildingId;
    successor.eventLog.unshift(`Became owner of ${business.name}.`);
    return { transferred: true, owner: successor };
  }
  for (const employeeId of business.employees) {
    const employee = world.citizens[employeeId];
    if (employee) {
      employee.businessId = null;
      employee.workplaceId = null;
    }
  }
  const building = world.buildings[business.buildingId];
  if (building) building.businessId = null;
  delete world.businesses[business.id];
  return { transferred: false, owner: null };
}

function leaveCurrentEmployment(world, citizen) {
  const employer = citizen.businessId ? world.businesses[citizen.businessId] : null;
  if (employer) employer.employees = employer.employees.filter((id) => id !== citizen.id);
}

export function isEligibleFounder(citizen, world = null) {
  const supported = world?.progression?.purchasedUpgrades?.includes("founder-desk");
  return Boolean(
    citizen.alive
    && citizen.lifeStage === "adult"
    && citizen.age >= 22
    && citizen.age <= 65
    && citizen.entrepreneurPotential
    && !citizen.businessOwnedId
    && citizen.ambition >= (supported ? 48 : 55)
    && citizen.education >= (supported ? 2 : 3)
    && citizen.health >= 45
    && citizen.cash >= (supported ? 150 : 250),
  );
}

function founderScore(citizen) {
  return citizen.ambition * 0.45 + citizen.education * 4 + citizen.sociability * 0.12 + Math.log10(citizen.cash + 1) * 6 + citizen.health * 0.08;
}

function uniqueBusinessName(world, founder, type, rng) {
  const used = new Set(Object.values(world.businesses).map((business) => business.name.toLowerCase()));
  const personalRoots = [`${founder.firstName}'s`, founder.lastName, `${founder.firstName} ${founder.lastName}`];
  const placeRoots = ["Main Street", "Harbor", "Town Square", "Greenline", "Old Mill", "Civic"];
  const chain = rng.chance(0.16) ? rng.pick(CHAIN_BRANDS) : null;
  const roots = chain ? [chain, ...personalRoots, ...placeRoots] : [...personalRoots, ...placeRoots];
  for (const root of shuffled(roots, rng)) {
    for (const suffix of shuffled(type.suffixes, rng)) {
      const candidate = `${root} ${suffix}`;
      if (!used.has(candidate.toLowerCase())) return candidate;
    }
  }
  let number = 2;
  while (used.has(`${founder.lastName} ${type.suffixes[0]} ${number}`.toLowerCase())) number += 1;
  return `${founder.lastName} ${type.suffixes[0]} ${number}`;
}

function findSupplierBusinessId(world, type, rng) {
  const wanted = new Set(type.goods ?? []);
  if (!wanted.size) return null;
  const options = Object.values(world.businesses)
    .filter((business) => business.zone === ZONES.INDUSTRIAL && (business.supplies ?? []).some((item) => wanted.has(item)));
  return options.length ? rng.pick(options).id : null;
}

function shuffled(values, rng) {
  return values.map((value) => ({ value, order: rng.next() })).sort((a, b) => a.order - b.order).map(({ value }) => value);
}
