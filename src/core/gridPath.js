export function traceOrthogonalSegment(from, to, preferredAxis = null) {
  const points = [];
  let x = from.x;
  let y = from.y;
  const dx = to.x - x;
  const dy = to.y - y;
  if (!dx && !dy) return { points, axis: preferredAxis };

  const firstAxis = dx && dy
    ? preferredAxis ?? (Math.abs(dx) >= Math.abs(dy) ? "x" : "y")
    : dx ? "x" : "y";
  const secondAxis = firstAxis === "x" ? "y" : "x";
  const axes = dx && dy ? [firstAxis, secondAxis] : [firstAxis];

  for (const axis of axes) {
    const target = axis === "x" ? to.x : to.y;
    while ((axis === "x" ? x : y) !== target) {
      if (axis === "x") x += Math.sign(target - x);
      else y += Math.sign(target - y);
      points.push({ x, y });
    }
  }
  return { points, axis: axes.at(-1) };
}

export function appendOrthogonalTrace(path, to, preferredAxis = null) {
  const existingIndex = path.findIndex((point) => point.x === to.x && point.y === to.y);
  if (existingIndex >= 0) {
    const shortened = path.slice(0, existingIndex + 1);
    return { path: shortened, axis: axisOfLastSegment(shortened) };
  }
  const from = path.at(-1) ?? to;
  const segment = traceOrthogonalSegment(from, to, preferredAxis);
  return { path: [...path, ...segment.points], axis: segment.axis };
}

export function buildAnchoredRoadPath(from, to, { shift = false, lockedAxis = null, cornerThreshold = 4 } = {}) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const primaryAxis = lockedAxis ?? (Math.abs(dx) >= Math.abs(dy) ? "x" : "y");
  const perpendicularDistance = primaryAxis === "x" ? Math.abs(dy) : Math.abs(dx);
  const ignoreDrift = perpendicularDistance < (shift ? cornerThreshold : 2);
  const endpoint = ignoreDrift
    ? primaryAxis === "x" ? { x: to.x, y: from.y } : { x: from.x, y: to.y }
    : to;
  const segment = traceOrthogonalSegment(from, endpoint, primaryAxis);
  return { path: [from, ...segment.points], axis: primaryAxis };
}

function axisOfLastSegment(path) {
  if (path.length < 2) return null;
  const current = path.at(-1);
  const previous = path.at(-2);
  return current.x === previous.x ? "y" : "x";
}
