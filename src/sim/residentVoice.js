import { formatMoney } from "../core/utils.js";
import { industrialNoiseAt } from "./environment.js";

const STYLES = ["plainspoken", "warm", "reserved", "blunt", "dry", "energetic", "formal"];

export function voiceProfileFromCitizen(citizen) {
  const base = stableHash(`${citizen.id}:${citizen.firstName}:${citizen.lastName}`);
  return {
    style: STYLES[base % STYLES.length],
    optimism: 20 + ((base >>> 3) % 81),
    directness: 20 + ((base >>> 9) % 81),
    slangAffinity: 10 + ((base >>> 15) % 91),
    verbosity: 20 + ((base >>> 21) % 81),
  };
}

export function ensureVoiceProfile(citizen) {
  citizen.voiceProfile ??= voiceProfileFromCitizen(citizen);
  return citizen.voiceProfile;
}

export function onlinePersonaFromCitizen(citizen) {
  const base = stableHash(`online:${citizen.id}:${citizen.firstName}:${citizen.lastName}`);
  const ageBand = citizen.age < 25 ? "young" : citizen.age < 45 ? "adult" : citizen.age < 65 ? "midlife" : "older";
  const modes = ["helpful", "quiet", "neighbourly", "argumentative", "dry", "supportive"];
  return { ageBand, mode: modes[base % modes.length], onlineDirectness: 15 + ((base >>> 5) % 86), slangAffinity: 10 + ((base >>> 12) % 91), offlineContrast: (base >>> 19) % 3 === 0 ? "sharper-online" : (base >>> 22) % 4 === 0 ? "gentler-online" : "consistent" };
}

export function getPersonalSignals(world, citizen) {
  const household = citizen.householdId ? world.households[citizen.householdId] : null;
  const home = citizen.homeBuildingId ? world.buildings[citizen.homeBuildingId] : null;
  const business = citizen.businessId ? world.businesses[citizen.businessId] : null;
  const issues = [];
  const positives = [];

  if (home?.waterContaminated) issues.push({ id: "contamination", text: "the water at home is unsafe to drink" });
  if (home && !home.hasPower) issues.push({ id: "power", text: "the power at home has been unreliable" });
  if (home && !home.hasWater) issues.push({ id: "water", text: "the water at home has been unreliable" });
  if (home && home.hasSewage === false) issues.push({ id: "sewage", text: "the sewage connection at home has backed up" });
  if (home && industrialNoiseAt(world, home.x, home.y) > .25) issues.push({ id: "noise", text: "nearby factories are too loud at home" });
  if (household && household.savings < Math.max(600, household.monthlyExpenses * 1.25)) {
    issues.push({ id: "affordability", text: `the household has only ${formatMoney(household.savings)} saved` });
  }
  if (household?.taxPressure >= .34) {
    issues.push({ id: "taxes", text: `local property tax took ${formatMoney(household.propertyTaxPaid ?? 0)} from the household this month` });
  }
  if (citizen.lifeStage === "adult" && !business) issues.push({ id: "jobs", text: "I am currently looking for work" });

  const nearbyIncident = recentNearbyIncident(world, home);
  if (nearbyIncident) issues.push({ id: "safety", text: `a recent ${nearbyIncident.type === "murder" ? "violent incident" : "crime"} happened near home` });

  if (home?.hasPower && home?.hasWater && !home.waterContaminated && home?.hasSewage !== false) positives.push({ id: "utilities", text: "home services have been dependable" });
  if (business) positives.push({ id: "work", text: `work at ${business.name} is part of their daily routine` });
  if (household && household.savings >= Math.max(2500, household.monthlyExpenses * 3)) positives.push({ id: "finances", text: "the household has some financial breathing room" });
  if (citizen.happiness >= 68) positives.push({ id: "neighborhood", text: "they are generally happy with the area" });

  return { household, home, business, issues, positives };
}

export function residentSiteOpinion(world, citizen, tile, building, demand, fallbackReason, variant = 0) {
  return residentSiteView(world, citizen, tile, building, demand, fallbackReason, variant).text;
}

export function residentSiteView(world, citizen, tile, building, demand, fallbackReason, variant = 0) {
  const signals = getPersonalSignals(world, citizen);
  const relation = building?.id === citizen.homeBuildingId ? "home" : distanceFromHome(signals.home, tile) <= 4 ? "nearby" : "town";
  const relevantIssue = signals.issues.find((issue) => reasonMatchesIssue(fallbackReason, issue.id)) ?? signals.issues[variant % Math.max(1, signals.issues.length)];
  const positive = signals.positives[variant % Math.max(1, signals.positives.length)];
  const residential = String(tile.zone).startsWith("residential");
  const place = residential ? "homes" : tile.zone === "commercial" ? "shops" : "workplaces";
  const location = relation === "home" ? "I live on this site." : relation === "nearby" ? "This is near my home." : "I live in another part of town.";
  const salt = `${citizen.id}:${tile.x}:${tile.y}:${relevantIssue?.id ?? positive?.id ?? "neutral"}:${variant}`;
  if (relevantIssue?.id === "contamination") return view("Unsafe water", location, "I'd like safe drinking water at home.");
  if (relevantIssue?.id === "noise") return view("Factory noise", location, "I'd appreciate less factory noise near my home.");
  if (relevantIssue?.id === "power") return view("Power reliability", location, pick(salt, [
    `Electricity at my home keeps failing. Stabilize it before adding more ${place}.`,
    `My home does not have dependable power. The network needs work before this area grows.`,
    `Power service where I live is unreliable. Fix the supply first.`,
    `The electricity at my place is inconsistent. More ${place} can wait until it works properly.`,
    `My problem is the power connection. It needs to be reliable before new development goes in.`,
    `Power has not been steady at home. Deal with that before expanding this block.`,
  ]));
  if (relevantIssue?.id === "water") return view("Water reliability", location, pick(salt, [
    `Water service at my home keeps failing. Fix it before adding more ${place}.`,
    `My home does not have dependable water. The connection needs attention first.`,
    `The water supply where I live is unreliable. Sort that out before this area grows.`,
    `Water at my place is inconsistent. New development should wait until it is stable.`,
    `My issue is the water connection. It needs to work properly before more ${place} arrive.`,
    `The taps at home have not been dependable. Fix the network before expanding here.`,
  ]));
  if (relevantIssue?.id === "sewage") return view("Sewage service", location, pick(salt, [
    "Our sewage connection has backed up. That needs fixing first.",
    "Wastewater service at my home is failing. Repair it before this area grows.",
    "The sewage line serving my home is not working properly. Fix that before new development.",
    "My household has had sewage problems. The connection should be repaired first.",
  ]));
  if (relevantIssue?.id === "affordability") return view("Household costs", location, pick(salt, [
    `Our savings are low. More ${place} only helps if the cost stays manageable.`,
    "Household costs are taking most of our money. Affordability is the issue for us.",
    `We do not have much financial room. New ${place} need to be affordable.`,
    "Our budget is already tight. I want costs dealt with before more development.",
    `Money is the constraint in our household. More ${place} should not make that worse.`,
  ]));
  if (relevantIssue?.id === "taxes") return view("Property tax", location, pick(salt, [
    "The property-tax bill is taking too much from our household budget.",
    "Our local property tax went up in a way we can feel at home.",
    "The tax bill is the part of our costs that is hurting us right now.",
    "We can manage the house, but the property tax is making the month tight.",
  ]));
  if (relevantIssue?.id === "jobs") return view("Local jobs", location, pick(salt, residential ? [
    "I'm looking for work. More housing is not the problem I need solved.",
    "I need a job opening, not another home. Employment is the gap for me.",
    "There is no job for me right now. Adding houses will not change that.",
    "Work is what I am missing. More residential development does not address it.",
    "I am unemployed. The town needs jobs before it needs more housing here.",
  ] : [
    "I'm looking for work. A real job here would help.",
    "I need an actual opening. A workplace on this site could matter to me.",
    "There is no job for me right now. Employment here would address that.",
    "Work is what I am missing. A functioning employer on this block would help.",
    "I am unemployed. I want this site to create real positions.",
  ]));
  if (relevantIssue?.id === "safety") return view("Neighborhood safety", location, pick(salt, [
    "There was a recent incident near my home. I want this area safer before it grows.",
    "Crime close to where I live is the issue. Improve safety before adding development.",
    "A nearby incident has made this area feel less secure. Address that first.",
    "Safety near my home has become a concern. Growth should wait until it improves.",
  ]));
  if (positive?.id === "work") return view("Local employment", location, pick(salt, [
    `I work at ${signals.business.name}. This area already serves a useful purpose for me.`,
    `${signals.business.name} is where I work. I do not see an urgent issue with this area.`,
    `My job is at ${signals.business.name}. The area is working for me as it stands.`,
    `I come here for work at ${signals.business.name}. I have no immediate complaint about this block.`,
  ]));
  if (positive?.id === "utilities") return view("Reliable services", location, pick(salt, [
    "Power, water, and sewage are working. I do not have a service complaint here.",
    "My home services are reliable. I do not see a utility problem on this block.",
    "The basic connections are working at my home. Nothing needs urgent attention for me.",
    "Utilities have been dependable where I live. I am not asking for a fix here.",
  ]));
  if (citizen.happiness >= 62) return view("Area satisfaction", location, pick(salt, [
    "I am satisfied with the area. I do not see an urgent problem here.",
    "This area is working for me. I have no immediate complaint.",
    "I am doing fine in this part of town. Nothing here needs urgent attention for me.",
    "I have not had a problem with this area. I am comfortable with it as it is.",
  ]));
  return view("No strong position", location, pick(salt, [
    `I have not seen enough to support or oppose more ${place} here.`,
    `I do not have a direct problem with this site or a reason to back more ${place}.`,
    `Nothing about this block affects me strongly enough to take a side.`,
    `I have no clear complaint about this site, but I am not asking for more ${place} either.`,
  ]));
}


export function residentRoleReply(world, citizen, question) {
  const signals = getPersonalSignals(world, citizen);
  const lower = question.toLowerCase();
  if (/water|drink/.test(lower) && !/power|electric|sewage|utilit/.test(lower)) {
    if (!signals.home) return "I need a home first.";
    if (signals.home.waterContaminated) return "I'd like safe drinking water at home.";
    return signals.home.hasWater ? "The water at home is working." : "I'd like a reliable water supply at home.";
  }
  if (/noise|loud|factor/.test(lower) && !signals.issues.some(issue => issue.id === "noise")) {
    return "It's quiet where I live.";
  }
  let subject = signals.issues[0] ?? signals.positives[0];
  if (/job|work|business/.test(lower)) subject = signals.issues.find((item) => item.id === "jobs") ?? signals.positives.find((item) => item.id === "work") ?? subject;
  if (/power|water|sewage|utilit/.test(lower)) subject = signals.issues.find((item) => ["contamination", "power", "water", "sewage"].includes(item.id)) ?? signals.positives.find((item) => item.id === "utilities") ?? subject;
  if (/noise|loud|factor/.test(lower)) subject = signals.issues.find((item) => item.id === "noise") ?? subject;
  if (/safe|crime|police/.test(lower)) subject = signals.issues.find((item) => item.id === "safety") ?? subject;
  if (/rent|tax|money|afford/.test(lower)) subject = signals.issues.find((item) => item.id === "taxes") ?? signals.issues.find((item) => item.id === "affordability") ?? signals.positives.find((item) => item.id === "finances") ?? subject;

  let response;
  const salt = `${citizen.id}:${subject?.id ?? "none"}:${question}`;
  if (subject?.id === "contamination") response = "I'd like safe drinking water at home.";
  else if (subject?.id === "noise") response = "I'd appreciate less factory noise near my home.";
  else if (subject?.id === "jobs") response = pick(salt, ["I'm looking for work. The town needs more actual job openings.", "I need a job. There are not enough real openings for me.", "Work is the problem for me. I have not found an employer.", "I am unemployed. I want the town to create usable jobs."]);
  else if (subject?.id === "power") response = pick(salt, ["Power at my home has been unreliable. That's the problem I want fixed.", "My electricity is not dependable. Fix the power connection.", "The power keeps failing at home. I need that repaired.", "Reliable electricity is what I am missing. The network needs work."]);
  else if (subject?.id === "water") response = pick(salt, ["Water service at my home has been unreliable. That's the problem I want fixed.", "My water connection is not dependable. Fix the supply.", "Water keeps failing at home. I need that repaired.", "Reliable water is what I am missing. The pipe network needs work."]);
  else if (subject?.id === "sewage") response = "Our sewage connection has backed up. That needs fixing.";
  else if (subject?.id === "affordability") response = "Our household is running short on savings. Costs are the problem for us.";
  else if (subject?.id === "taxes") response = "The property-tax bill is what is squeezing our household budget right now.";
  else if (subject?.id === "safety") response = "There was a recent incident near my home. I want the area made safer.";
  else if (subject?.id === "work") response = `I work at ${signals.business.name}. Work is stable for me right now.`;
  else if (subject?.id === "utilities") response = "Power, water, and sewage are working at my home. I don't have a utility complaint.";
  else if (citizen.happiness >= 62) response = "Nothing is seriously wrong for me right now. I'm satisfied with the area.";
  else response = "I don't have one specific complaint. Things could improve, but nothing is directly affecting me right now.";
  return response;
}

function view(point, _location, text) {
  const firstSentence = String(text).match(/^[^.!?]+[.!?]/)?.[0] ?? String(text);
  return { point, text: firstSentence.trim() };
}

function pick(salt, options) {
  return options[stableHash(salt) % options.length];
}

export function isGroundedResidentText(world, citizen, text) {
  const value = String(text ?? "");
  const issues = new Set(getPersonalSignals(world, citizen).issues.map((issue) => issue.id));
  if (/unsafe.{0,20}(water|drink)|contaminated|dirty (tap |drinking )?water/i.test(value) && !issues.has("contamination")) return false;
  if (/(factor|industr).{0,30}(loud|noise)|factory noise/i.test(value) && !issues.has("noise")) return false;
  const utilityClaim = /(my|our|at home).{0,45}(outage|no power|power went|water went|no water|sewage|backed up)/i.test(value);
  if (utilityClaim && !["power", "water", "sewage"].some((issue) => issues.has(issue))) return false;
  if (/\b(i am|i'm) (unemployed|out of work)|\bi lost my job|\bi'm looking for work/i.test(value) && !issues.has("jobs")) return false;
  if (/crime near (my|our) home|my neighborhood.{0,25}(unsafe|crime|murder)|i feel unsafe/i.test(value) && !issues.has("safety")) return false;
  if (/(money is tight|can't afford|cannot afford|struggling.{0,20}(rent|bill)|behind on)/i.test(value) && !issues.has("affordability")) return false;
  return true;
}

function recentNearbyIncident(world, home) {
  if (!home) return null;
  return (world.crime?.recentIncidents ?? []).find((incident) => {
    if (!incident.location || world.day - incident.day > 120) return false;
    return Math.abs(incident.location.x - home.x) + Math.abs(incident.location.y - home.y) <= 4;
  });
}

function distanceFromHome(home, tile) {
  return home ? Math.abs(home.x - tile.x) + Math.abs(home.y - tile.y) : Infinity;
}

function reasonMatchesIssue(reason, issue) {
  if (!reason) return false;
  const patterns = {
    power: /electric|power/i,
    water: /water|pipe/i,
    contamination: /water|drink|contaminat/i,
    noise: /noise|loud|factor/i,
    sewage: /sewage/i,
    affordability: /tax|rent|cost|housing/i,
    jobs: /job|work|labor|employ/i,
    safety: /safe|crime|police/i,
  };
  return patterns[issue]?.test(reason) ?? false;
}

function stableHash(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}
