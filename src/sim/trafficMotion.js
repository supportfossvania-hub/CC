export function journeyPosition(journey, elapsed = journey.elapsedSeconds ?? 0) {
  const route = journey.route ?? [];
  if (route.length < 2) return null;
  const rules = journey.trafficRules ?? {};
  const speed = Math.max(.05, rules.speedTilesPerSecond ?? .4);
  const stops = new Set((journey.navigation?.plannedStops ?? rules.stopIndexes ?? []).filter(index => index > 0 && index < route.length - 1));
  const stopSeconds = Math.max(0, rules.stopSeconds ?? .7);
  const driveSeconds = (route.length - 1) / speed + stops.size * stopSeconds;
  let time = elapsed - Math.max(0, rules.departureOffsetSeconds ?? 0) - Math.max(0, rules.originHoldSeconds ?? 0);
  if (time < 0) return { from: route[0], to: route[1], local: 0, stopped: true, phase: "origin" };
  if (time < driveSeconds) return drivingPosition(route, time, speed, stops, stopSeconds, false);
  time -= driveSeconds;
  if (time < (rules.destinationHoldSeconds ?? 0)) return { from: route.at(-2), to: route.at(-1), local: 1, stopped: true, phase: "destination" };
  time -= Math.max(0, rules.destinationHoldSeconds ?? 0);
  if (time < driveSeconds) return drivingPosition(route, time, speed, stops, stopSeconds, true);
  time -= driveSeconds;
  return { from: route[0], to: route[1], local: 0, stopped: true, phase: "home", parkedHome: true, cleanupEligible: time >= (rules.homeHoldSeconds ?? 0) };
}

function drivingPosition(route, time, speed, stops, stopSeconds, returning) {
  let progress = 0;
  let waiting = false;
  for (let index = 0; index < route.length - 1; index += 1) {
    if (time < 1 / speed) { progress = index + time * speed; break; }
    time -= 1 / speed;
    progress = index + 1;
    const reached = returning ? route.length - 2 - index : index + 1;
    if (stops.has(reached)) {
      if (time < stopSeconds) { waiting = true; break; }
      time -= stopSeconds;
    }
  }
  const segment = Math.min(route.length - 2, Math.floor(progress));
  return {
    from: route[returning ? route.length - 1 - segment : segment],
    to: route[returning ? route.length - 2 - segment : segment + 1],
    local: progress - segment,
    stopped: false,
    waiting,
    phase: returning ? "return" : "outbound",
  };
}

export function vehiclePoint(position, rules = {}) {
  const { from, to, local, stopped } = position;
  const dx = Math.sign(to.x - from.x), dy = Math.sign(to.y - from.y);
  const parkingSide = ["home", "origin"].includes(position.phase) ? rules.originParkingSide ?? "right" : rules.parkingSide;
  const side = (stopped ? parkingSide : rules.side) === "left" ? -1 : 1;
  const offset = (stopped ? .46 : .18) * side;
  return { x: from.x + (to.x - from.x) * local + .5 - dy * offset,
    y: from.y + (to.y - from.y) * local + .5 + dx * offset,
    horizontal: dx !== 0 };
}

function conflicts(a, b) {
  const length = .68, width = .26;
  return Math.abs(a.x - b.x) < ((a.horizontal ? length : width) + (b.horizontal ? length : width)) / 2
    && Math.abs(a.y - b.y) < ((a.horizontal ? width : length) + (b.horizontal ? width : length)) / 2;
}

export function advanceJourneys(journeys, seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return;
  for (const [index, journey] of journeys.entries()) {
    // Old saves stored a renderer-local start time, which cannot survive reload.
    // Queue those vehicles at their origin instead of stacking them in a lane.
    if (journey.elapsedSeconds == null) {
      journey.elapsedSeconds = -index * 3;
      journey.trafficRules ??= {};
      journey.trafficRules.originHoldSeconds ??= 1;
    }
  }
  // Small substeps prevent a fast frame from jumping through another vehicle.
  const steps = Math.ceil(seconds / .05);
  const delta = seconds / steps;
  for (let step = 0; step < steps; step += 1) {
    const positions = new Map(journeys.map(journey => [journey, journeyPosition(journey)]));
    const cells = new Map();
    const cellKey = point => `${Math.floor(point.x)},${Math.floor(point.y)}`;
    const occupy = (journey, point) => {
      const key = cellKey(point);
      if (!cells.has(key)) cells.set(key, new Map());
      cells.get(key).set(journey, point);
    };
    for (const [journey, position] of positions) {
      if (position && !journey.readyForCleanup) occupy(journey, vehiclePoint(position, journey.trafficRules));
    }
    for (const journey of journeys) {
      if (journey.readyForCleanup) continue;
      const current = positions.get(journey);
      if (!current) continue;
      const elapsed = (journey.elapsedSeconds ?? 0) + delta;
      const candidate = journeyPosition(journey, elapsed);
      const point = vehiclePoint(candidate, journey.trafficRules);
      let blocked = false;
      if (!candidate.stopped) {
        for (let x = Math.floor(point.x) - 1; x <= Math.floor(point.x) + 1 && !blocked; x += 1) {
          for (let y = Math.floor(point.y) - 1; y <= Math.floor(point.y) + 1 && !blocked; y += 1) {
            for (const [other, occupied] of cells.get(`${x},${y}`) ?? []) {
              if (other !== journey && conflicts(point, occupied)) { blocked = true; break; }
            }
          }
        }
      }
      if (blocked) continue;
      cells.get(cellKey(vehiclePoint(current, journey.trafficRules)))?.delete(journey);
      occupy(journey, point);
      journey.elapsedSeconds = elapsed;
      positions.set(journey, candidate);
    }
  }
}
