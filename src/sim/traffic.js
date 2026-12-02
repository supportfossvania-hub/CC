import { ZONES, BUILDING_TYPES } from "../core/constants.js";
import { journeyPosition } from "./trafficMotion.js";

const neighbors = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const key = (p) => `${p.x},${p.y}`;
const road = (world, p) => world.map.tiles[p.y]?.[p.x]?.zone === ZONES.ROAD;

export function roadRoute(world, from, to) {
  if (!from || !to) return null;
  const access = (p) => road(world, p) ? [p] : neighbors.map(([dx, dy]) => ({ x: p.x + dx, y: p.y + dy })).filter((point) => road(world, point));
  const starts = access(from);
  const goals = new Set(access(to).map(key));
  const queue = [...starts];
  const parents = new Map(starts.map((p) => [key(p), null]));
  for (let index = 0; index < queue.length; index++) {
    const p = queue[index];
    if (goals.has(key(p))) {
      const route = [];
      for (let cursor = p; cursor; cursor = parents.get(key(cursor))) route.push(cursor);
      return route.reverse();
    }
    for (const [dx, dy] of neighbors) {
      const next = { x: p.x + dx, y: p.y + dy };
      if (!road(world, next) || parents.has(key(next))) continue;
      parents.set(key(next), p); queue.push(next);
    }
  }
  return null;
}

export function updateTraffic(world) {
  world.traffic ??= { version: 2, journeys: [], lastSpawnDay: 0 };
  const now = world.day + (world.pendingDayProgress ?? 0);
  world.traffic.version = 3;
  const residents = Object.values(world.citizens).filter((resident) => resident.alive);
  const livingIds = new Set(residents.map((resident) => resident.id));
  const destinationContext = createDestinationContext(world, residents);
  for (const journey of world.traffic.journeys ?? []) {
    if (!journey.readyForCleanup) continue;
    const resident = world.citizens[journey.residentId];
    if (resident) resident.nextTripDay = Math.max(resident.nextTripDay ?? 0, journey.homeRestUntil ?? now + (60 + hashString(resident.id) % 121) / 1440);
  }
  const validJourneys = (world.traffic.journeys ?? []).filter((journey) => (
    livingIds.has(journey.residentId)
    && journey.route?.length > 1
    && journey.route.every((point) => road(world, point))
    && !journey.readyForCleanup
  ));
  const seenResidents = new Set();
  const journeys = validJourneys.filter(journey => {
    if (seenResidents.has(journey.residentId)) return false;
    seenResidents.add(journey.residentId);
    return true;
  });
  world.traffic.journeys = journeys;
  const parkedAtHome = new Map();
  for (const journey of journeys) {
    if (!journeyPosition(journey)?.parkedHome) continue;
    parkedAtHome.set(journey.residentId, journey);
    if (journey.homeRestUntil == null) {
      journey.homeRestUntil = now + (60 + hashString(journey.residentId) % 121) / 1440;
      const resident = world.citizens[journey.residentId];
      resident.nextTripDay = Math.max(resident.nextTripDay ?? 0, journey.homeRestUntil);
    }
  }
  const dueForNewTrips = !world.traffic.lastSpawnDay || now - world.traffic.lastSpawnDay >= 15 / 1440 - 1e-9;
  if (!dueForNewTrips) return;
  const activeIds = new Set(journeys.filter(journey => !parkedAtHome.has(journey.residentId)).map(journey => journey.residentId));
  const routeCache = new Map();
  const routeUse = new Map();
  const parkingUse = new Map();
  for (const journey of journeys) {
    const originKey = originParkingKey(journey.route, journey.trafficRules?.originParkingSide ?? "right");
    parkingUse.set(originKey, (parkingUse.get(originKey) ?? 0) + 1);
    if (parkedAtHome.has(journey.residentId)) continue;
    const signature = journey.route.map(key).join(">");
    routeUse.set(signature, (routeUse.get(signature) ?? 0) + 1);
    if (journey.navigation?.parking?.target) {
      const parkingKey = parkingSpaceKey(journey.route, journey.navigation.parking.side);
      parkingUse.set(parkingKey, (parkingUse.get(parkingKey) ?? 0) + 1);
    }
  }
  const departureSlot = Math.floor((now + 1e-9) * 96);
  for (const resident of residents) {
    if (!canDrive(resident) || activeIds.has(resident.id) || (resident.nextTripDay ?? 0) > now) continue;
    if (resident.lastTripSlot === departureSlot || !departureDue(world, resident, departureSlot)) continue;
    const home = world.buildings[resident.homeBuildingId];
    const destination = chooseDestination(world, resident, destinationContext);
    if (!home || !destination?.target) continue;
    const previous = parkedAtHome.get(resident.id);
    const origin = previous?.route[0] ?? home;
    const routeKey = `${key(origin)}:${destination.target.x},${destination.target.y}`;
    const route = routeCache.has(routeKey) ? routeCache.get(routeKey) : roadRoute(world, origin, destination.target);
    routeCache.set(routeKey, route);
    if (route?.length > 1) {
      resident.lastTripSlot = departureSlot;
      if (route.length <= 3 && destination.purpose !== "work") {
        resident.nextTripDay = now + 30 / 1440;
        resident.lastTrip = { mode: "walking", purpose: destination.purpose, label: destination.label, day: now };
        continue;
      }
      const routeSignature = route.map(key).join(">");
      const routeSlot = routeUse.get(routeSignature) ?? 0;
      routeUse.set(routeSignature, routeSlot + 1);
      if (previous) {
        const originKey = originParkingKey(previous.route, previous.trafficRules?.originParkingSide ?? "right");
        const reservations = (parkingUse.get(originKey) ?? 1) - 1;
        if (reservations) parkingUse.set(originKey, reservations);
        else parkingUse.delete(originKey);
      }
      const journey = createJourney(world, resident, destination, route, parkingUse, routeSlot, previous);
      if (!journey && previous) {
        const originKey = originParkingKey(previous.route, previous.trafficRules?.originParkingSide ?? "right");
        parkingUse.set(originKey, (parkingUse.get(originKey) ?? 0) + 1);
      }
      if (!journey) continue;
      if (previous) journeys[journeys.indexOf(previous)] = journey;
      else journeys.push(journey);
      resident.lastTrip = { mode: "driving", purpose: destination.purpose, label: destination.label, day: now };
      if (destination.purpose === "work") resident.lastWorkTripDay = world.day;
      activeIds.add(resident.id);
    }
  }
  world.traffic.journeys = journeys;
  world.traffic.lastSpawnDay = now;
}

function departureDue(world, resident, slot) {
  const hour = world.timeOfDayHours ?? 8;
  if (hour < 7 || hour >= 21) return false;
  const commute = hour < 10 && resident.lastWorkTripDay !== world.day && (resident.businessId || resident.workplaceId);
  const chance = commute ? 12 : hour < 9 ? 0 : 6;
  return hashString(`${world.seed}:${resident.id}:departure:${slot}`) % 100 < chance;
}

function createDestinationContext(world, residents) {
  const relativesByLastName = new Map();
  for (const candidate of residents) {
    if (!candidate.homeBuildingId) continue;
    const relatives = relativesByLastName.get(candidate.lastName) ?? [];
    relatives.push(candidate);
    relativesByLastName.set(candidate.lastName, relatives);
  }
  for (const relatives of relativesByLastName.values()) {
    relatives.sort((a, b) => b.age - a.age || a.id.localeCompare(b.id, undefined, { numeric: true }));
  }
  return {
    relativesByLastName,
    shops: Object.values(world.buildings).filter((building) => building.type === BUILDING_TYPES.SHOP && !building.underConstruction && world.businesses[building.businessId]),
    waterfrontRoads: findWaterfrontRoads(world),
  };
}

function canDrive(resident) {
  return resident.alive && resident.age >= 18;
}

function chooseDestination(world, resident, context) {
  const hour = world.timeOfDayHours ?? 8;
  const hash = hashString(`${world.seed}:${Math.floor(world.day)}:${Math.floor(hour * 4)}:${resident.id}`);
  const workplace = world.buildings[resident.workplaceId] ?? world.buildings[world.businesses[resident.businessId]?.buildingId];
  const work = workplace && !workplace.underConstruction && workplace.id !== resident.homeBuildingId ? workplace : null;
  const roll = hash % 100;
  const workDeparture = hour >= 7 && hour < 10 && resident.lastWorkTripDay !== world.day;
  if (work && workDeparture && roll < 52) return { purpose: "work", label: "Going to work", building: work, target: work };
  if (hour < 9 || hour >= 21) return null;

  const relatives = context.relativesByLastName.get(resident.lastName) ?? [];
  const grandmother = relatives.find((candidate) => candidate.id !== resident.id
    && candidate.homeBuildingId !== resident.homeBuildingId
    && candidate.age >= resident.age + 24 && candidate.lifeStage !== "child"
    && world.buildings[candidate.homeBuildingId] && !world.buildings[candidate.homeBuildingId].underConstruction);
  if (grandmother && roll < 52) {
    const building = world.buildings[grandmother.homeBuildingId];
    return { purpose: "family", label: `Visiting ${grandmother.firstName}'s house`, building, target: building, personId: grandmother.id };
  }

  const shops = context.shops;
  if (shops.length && roll < 68) {
    const building = shops[hash % shops.length];
    return { purpose: "errand", label: "Picking up supplies", building, target: building };
  }
  if (context.waterfrontRoads.length && roll < 86) {
    const target = context.waterfrontRoads[hash % context.waterfrontRoads.length];
    return { purpose: "leisure", label: target.label, building: null, target };
  }
  return null;
}

function findWaterfrontRoads(world) {
  const results = [];
  for (let y = 0; y < world.map.height; y += 1) for (let x = 0; x < world.map.width; x += 1) {
    if (!road(world, { x, y })) continue;
    const touchesWater = neighbors.some(([dx, dy]) => world.map.tiles[y + dy]?.[x + dx]?.terrain === "water");
    if (touchesWater) results.push({ x, y, label: "Going to the lake" });
  }
  return results;
}

function createJourney(world, resident, destination, route, parkingUse, routeSlot = 0, previous = null) {
  const previousCurb = previous ? originParkingKey(previous.route, previous.trafficRules?.originParkingSide ?? "right") : null;
  const originSide = ["right", "left"].find(side => !parkingUse.has(originParkingKey(route, side))
    && (!previousCurb || originParkingKey(route, side) === previousCurb));
  if (!originSide) return null;
  let parking = null;
  for (let index = route.length - 1; index >= Math.max(1, route.length - 4) && !parking; index -= 1) {
    const approach = route.slice(0, index + 1);
    // Keep both intersections and bends clear for turning vehicles.
    if (!canParkAt(world, route[index])) continue;
    for (const side of allowsOppositeParking(world, approach) ? ["right", "left"] : ["right"]) {
      const parkingKey = parkingSpaceKey(approach, side);
      if (parkingUse.has(parkingKey)) continue;
      parkingUse.set(parkingKey, 1);
      parking = { target: { ...route[index] }, side, reason: index === route.length - 1 ? "near destination" : "nearest available roadside space" };
      route = approach;
      break;
    }
  }
  if (!parking) return null;
  parkingUse.set(originParkingKey(route, originSide), 1);
  const destinationId = destination.building?.id ?? `${destination.target.x},${destination.target.y}`;
  const fallbackSpacing = ((routeSlot * 0.23) + (hashString(`${resident.id}:${destinationId}`) % 80) / 1000) % 1;
  return {
    id: resident.id,
    residentId: resident.id,
    elapsedSeconds: 0,
    purpose: destination.purpose,
    destinationLabel: destination.label,
    destinationBuildingId: destination.building?.id ?? null,
    destinationPoint: { x: destination.target.x, y: destination.target.y },
    destinationPersonId: destination.personId ?? null,
    navigation: {
      origin: { x: route[0].x, y: route[0].y },
      destination: { x: route.at(-1).x, y: route.at(-1).y },
      purpose: destination.purpose,
      routeLength: route.length,
      plannedStops: stopIndexes(world, route),
      parking,
      originParking: { target: { ...route[0] }, side: originSide },
    },
    route,
    trafficRules: {
      side: "right",
      stopIndexes: [0, route.length - 1],
      originHoldSeconds: 18 + hashString(`${resident.id}:leaving`) % 35,
      destinationHoldSeconds: destination.purpose === "family" ? 70 : destination.purpose === "errand" ? 42 : destination.purpose === "leisure" ? 92 : 34,
      homeHoldSeconds: 140 + hashString(`${resident.id}:home`) % 180,
      speedTilesPerSecond: destination.purpose === "work" ? .48 : .4,
      departureOffsetSeconds: (routeSlot * 24) + hashString(`${resident.id}:${destinationId}:depart`) % 90,
      spacing: fallbackSpacing,
      parkingSide: parking.side,
      originParkingSide: originSide,
    },
    sprite: 2 + hashString(`${resident.id}:vehicle`) % 4,
  };
}

function allowsOppositeParking(world, route) {
  const destinationRoad = route.at(-1);
  const approachRoad = route.at(-2);
  if (!destinationRoad || !approachRoad) return false;
  const straightHorizontal = destinationRoad.y === approachRoad.y;
  const straightVertical = destinationRoad.x === approachRoad.x;
  if (!straightHorizontal && !straightVertical) return false;
  return roadConnectionCount(world, destinationRoad) <= 2 && roadConnectionCount(world, approachRoad) <= 2;
}

function canParkAt(world, point) {
  const connected = neighbors.filter(([dx, dy]) => road(world, { x: point.x + dx, y: point.y + dy }));
  return connected.length < 2 || (connected.length === 2
    && connected[0][0] + connected[1][0] === 0
    && connected[0][1] + connected[1][1] === 0);
}

function parkingSpaceKey(route, side) {
  const to = route.at(-1), from = route.at(-2);
  const sign = side === "left" ? -1 : 1;
  const curb = to.x !== from.x
    ? (to.x - from.x) * sign > 0 ? "south" : "north"
    : (to.y - from.y) * sign > 0 ? "west" : "east";
  return `${key(to)}:${curb}`;
}

function originParkingKey(route, side) {
  return parkingSpaceKey([route[1], route[0]], side === "left" ? "right" : "left");
}

function roadConnectionCount(world, point) {
  return neighbors.filter(([dx, dy]) => road(world, { x: point.x + dx, y: point.y + dy })).length;
}

function stopIndexes(world, route) {
  const stops = new Set([0, route.length - 1]);
  route.forEach((point, index) => {
    if (index === 0 || index === route.length - 1) return;
    const connections = neighbors.filter(([dx, dy]) => road(world, { x: point.x + dx, y: point.y + dy })).length;
    if (connections >= 3) stops.add(index);
  });
  return [...stops].sort((a, b) => a - b);
}

function hashString(value) {
  let hash = 2166136261;
  for (const char of String(value)) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
  return hash;
}

export function dispatchPolice(world, incident) {
  if (incident.response) return incident.response;
  const stations = Object.values(world.buildings).filter((building) => building.type === BUILDING_TYPES.POLICE_STATION && !building.underConstruction);
  const options = stations.map((station) => ({ station, route: roadRoute(world, station, incident.location) })).filter((option) => option.route?.length);
  options.sort((a, b) => a.route.length - b.route.length || a.station.id.localeCompare(b.station.id));
  let hash = world.seed >>> 0;
  for (const c of incident.id) hash = (Math.imul(hash, 31) + c.charCodeAt(0)) >>> 0;
  const local = options[0];
  const regional = !stations.length && hash % 100 < 5;
  const route = local?.route ?? (regional ? roadRoute(world, world.map.utilityEntrance, incident.location) : null);
  const delayMinutes = local ? Math.min(45, 5 + route.length) : 60 + hash % 61;
  incident.response = {
    source: stations.length ? 'local' : 'regional', stationId: local?.station.id ?? null,
    status: local || (regional && route) ? "dispatched" : stations.length ? "access blocked" : "unavailable",
    dispatchedDay: world.day, delayMinutes, arrivalDay: world.day + delayMinutes / 1440,
    route: route ?? [],
    trafficRules: {
      side: "right",
      stopIndexes: route ? stopIndexes(world, route) : [],
      stopSeconds: 0.35,
      speedTilesPerSecond: 2.4,
      spacing: (hash % 500) / 1000,
    },
  };
  return incident.response;
}

export function updatePoliceResponses(world, now = world.day) {
  for (const incident of world.crime?.incidentArchive ?? []) {
    const response = incident.response;
    if (response?.status === 'dispatched' && now >= response.arrivalDay) response.status = 'arrived';
    if (response?.status === 'access blocked') {
      delete incident.response;
      dispatchPolice(world, incident);
    }
  }
}
