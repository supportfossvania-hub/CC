import { DAYS_PER_MONTH } from "../core/constants.js";
import { clamp } from "../core/utils.js";

const ISSUE_DEFS = {
  utilities: {
    title: "Secure essential services",
    summary: "Residents want growth held to the capacity of the power and water networks.",
  },
  jobs: {
    title: "Put residents to work",
    summary: "Households want local employers and a clearer route into available jobs.",
  },
  affordability: {
    title: "Ease household pressure",
    summary: "Rent, taxes, and basic costs are eroding household savings.",
  },
  business: {
    title: "Stabilize Main Street",
    summary: "Resident-owned firms want enough confidence and cash flow to keep hiring.",
  },
  safety: {
    title: "Protect neighborhood safety",
    summary: "Residents are asking the town to address rising community risk.",
  },
};

export function updateCivicIntelligence(world) {
  const intelligence = world.civicIntelligence;
  const citizens = Object.values(world.citizens).filter((citizen) => citizen.alive);
  const adults = citizens.filter((citizen) => citizen.lifeStage === "adult");
  const households = Object.values(world.households);
  const businesses = Object.values(world.businesses);
  const utilityDemand = world.utilities.powerDemand + world.utilities.waterDemand + (world.utilities.sewageDemand ?? 0);
  const utilityCapacity = world.utilities.powerCapacity + world.utilities.waterCapacity + (world.utilities.sewageCapacity ?? 0);
  const utilityDeficit = utilityDemand ? Math.max(0, utilityDemand - utilityCapacity) / utilityDemand : 0;
  const unemployment = adults.length ? adults.filter((citizen) => !citizen.businessId).length / adults.length : 0;
  const strainedHouseholds = households.length ? households.filter((household) => household.savings < 600).length / households.length : 0;
  const taxPressure = households.length ? households.reduce((sum, household) => sum + (household.taxPressure ?? 0), 0) / households.length : 0;
  const weakBusinesses = businesses.length ? businesses.filter((business) => business.cash < 2500).length / businesses.length : 0;
  const happiness = citizens.length ? citizens.reduce((sum, citizen) => sum + citizen.happiness, 0) / citizens.length : 55;

  const scores = {
    utilities: utilityDeficit * 100 + countOutages(world) * 2.5,
    jobs: unemployment * 80 + (businesses.length === 0 && citizens.length ? 25 : 0),
    affordability: strainedHouseholds * 55 + taxPressure * 70,
    business: weakBusinesses * 60 + world.city.commerceTaxRate * 90,
    safety: Math.max(0, 70 - world.policyOutcomes.safety),
  };
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  intelligence.topIssues = ranked.slice(0, 3).map(([id, score]) => ({ id, score: Math.round(score) }));
  intelligence.approval = Math.round(clamp(
    happiness * 0.62 + (1 - unemployment) * 18 + (1 - utilityDeficit) * 12 + (world.city.funds >= 0 ? 6 : -12),
    5,
    95,
  ));
  intelligence.businessConfidence = Math.round(clamp(75 - weakBusinesses * 45 - world.city.commerceTaxRate * 80 + world.demand.commercial * 20, 5, 95));

  const mayCreate = citizens.length >= 5 && (!intelligence.mandate || intelligence.mandate.resolvedDay);
  const cooldownComplete = !intelligence.mandate?.resolvedDay || world.day - intelligence.mandate.resolvedDay >= DAYS_PER_MONTH;
  if (mayCreate && cooldownComplete) {
    const [issue, score] = ranked[0];
    intelligence.mandate = {
      id: `mandate-${world.day}-${issue}`,
      issue,
      createdDay: world.day,
      resolvedDay: null,
      response: null,
      support: Math.round(clamp(45 + score * 0.65, 48, 91)),
      ...ISSUE_DEFS[issue],
    };
    world.history.push({ day: world.day, type: "civic", message: `Civic intelligence identified a public mandate: ${ISSUE_DEFS[issue].title}.` });
  }
}

export function respondToCivicMandate(world, response) {
  const intelligence = world.civicIntelligence;
  const mandate = intelligence?.mandate;
  if (!mandate || mandate.resolvedDay) return { changed: false, message: "There is no active public mandate." };
  if (!["fund", "target", "decline"].includes(response)) return { changed: false, message: "That response is not available." };

  const population = Object.values(world.citizens).filter((citizen) => citizen.alive).length;
  const fullCost = Math.round(clamp(population * 80, 8000, 50000));
  const cost = response === "fund" ? fullCost : response === "target" ? Math.round(fullCost * 0.35) : 0;
  if (world.city.funds < cost) return { changed: false, message: `The treasury needs $${cost.toLocaleString()} for that response.` };

  world.city.funds -= cost;
  world.city.accruedExpenses += cost;
  applyResponseEffects(world, mandate.issue, response, cost);
  const approvalChange = response === "fund" ? 8 : response === "target" ? 3 : -9;
  intelligence.approval = clamp(intelligence.approval + approvalChange, 5, 95);
  mandate.resolvedDay = world.day;
  mandate.response = response;
  const label = response === "fund" ? "Funded response" : response === "target" ? "Targeted response" : "Request declined";
  intelligence.history.unshift({ day: world.day, issue: mandate.issue, response, cost });
  intelligence.history = intelligence.history.slice(0, 12);
  world.history.push({ day: world.day, type: "civic", message: `${label}: ${mandate.title}.` });
  return { changed: true, cost, message: `${label} recorded. Public approval ${approvalChange >= 0 ? "+" : ""}${approvalChange}.` };
}

function applyResponseEffects(world, issue, response, cost) {
  if (response === "decline") {
    for (const citizen of Object.values(world.citizens)) citizen.happiness = clamp(citizen.happiness - 1.5, 0, 100);
    return;
  }
  const strength = response === "fund" ? 1 : 0.42;
  if (issue === "utilities") {
    for (const building of Object.values(world.buildings)) {
      if (building.kind === "service") building.capacity = Math.round(building.capacity * (1 + 0.08 * strength));
      building.utilityGraceDays = Math.max(building.utilityGraceDays ?? 0, Math.round(4 * strength));
    }
  } else if (issue === "jobs") {
    world.demand.commercial = clamp(world.demand.commercial + 0.16 * strength, 0, 1);
    world.demand.industrial = clamp(world.demand.industrial + 0.12 * strength, 0, 1);
  } else if (issue === "affordability") {
    distribute(households(world), cost * 0.75, (household, amount) => { household.savings += amount; });
  } else if (issue === "business") {
    distribute(Object.values(world.businesses), cost * 0.8, (business, amount) => { business.cash += amount; });
    world.demand.commercial = clamp(world.demand.commercial + 0.1 * strength, 0, 1);
  } else if (issue === "safety") {
    world.policyOutcomes.safety = clamp(world.policyOutcomes.safety + 10 * strength, 0, 100);
    world.policyOutcomes.undergroundEconomy = clamp(world.policyOutcomes.undergroundEconomy - 5 * strength, 0, 100);
  }
  for (const citizen of Object.values(world.citizens)) citizen.happiness = clamp(citizen.happiness + 2.5 * strength, 0, 100);
}

function households(world) {
  return Object.values(world.households);
}

function distribute(items, total, apply) {
  if (!items.length) return;
  const amount = total / items.length;
  for (const item of items) apply(item, amount);
}

function countOutages(world) {
  return Object.values(world.buildings).filter((building) => building.kind !== "service" && (!building.hasPower || !building.hasWater) && building.utilityGraceDays <= 0).length;
}
