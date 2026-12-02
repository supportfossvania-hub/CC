import assert from "node:assert/strict";
import { appendOrthogonalTrace, buildAnchoredRoadPath, traceOrthogonalSegment } from "../src/core/gridPath.js";

const horizontal = traceOrthogonalSegment({ x: 2, y: 3 }, { x: 6, y: 3 });
assert.deepEqual(horizontal.points, [{ x: 3, y: 3 }, { x: 4, y: 3 }, { x: 5, y: 3 }, { x: 6, y: 3 }]);

let route = { path: [{ x: 2, y: 3 }], axis: null };
route = appendOrthogonalTrace(route.path, { x: 6, y: 3 }, route.axis);
route = appendOrthogonalTrace(route.path, { x: 6, y: 0 }, route.axis);
assert.deepEqual(route.path, [
  { x: 2, y: 3 }, { x: 3, y: 3 }, { x: 4, y: 3 }, { x: 5, y: 3 }, { x: 6, y: 3 },
  { x: 6, y: 2 }, { x: 6, y: 1 }, { x: 6, y: 0 },
]);

for (let index = 1; index < route.path.length; index += 1) {
  const previous = route.path[index - 1];
  const current = route.path[index];
  assert.equal(Math.abs(current.x - previous.x) + Math.abs(current.y - previous.y), 1, "Route contains a diagonal or skipped tile");
}

const skippedPointer = traceOrthogonalSegment({ x: 1, y: 1 }, { x: 4, y: 4 }, "x");
assert.deepEqual(skippedPointer.points, [
  { x: 2, y: 1 }, { x: 3, y: 1 }, { x: 4, y: 1 },
  { x: 4, y: 2 }, { x: 4, y: 3 }, { x: 4, y: 4 },
]);

let corrected = { path: [{ x: 1, y: 1 }], axis: null };
corrected = appendOrthogonalTrace(corrected.path, { x: 5, y: 1 }, corrected.axis);
corrected = appendOrthogonalTrace(corrected.path, { x: 5, y: 4 }, corrected.axis);
corrected = appendOrthogonalTrace(corrected.path, { x: 5, y: 2 }, corrected.axis);
assert.deepEqual(corrected.path.at(-1), { x: 5, y: 2 });
assert.equal(corrected.path.some((point) => point.x === 5 && point.y === 4), false, "Backtracking left a road spur behind");

const ignoredWobble = buildAnchoredRoadPath({ x: 2, y: 2 }, { x: 9, y: 3 });
assert.ok(ignoredWobble.path.every((point) => point.y === 2), "Minor road wobble changed alignment");
const shiftStraight = buildAnchoredRoadPath({ x: 2, y: 2 }, { x: 9, y: 5 }, { shift: true, lockedAxis: "x" });
assert.ok(shiftStraight.path.every((point) => point.y === 2), "Shift lock accepted minor perpendicular movement");
const shiftCorner = buildAnchoredRoadPath({ x: 2, y: 2 }, { x: 9, y: 7 }, { shift: true, lockedAxis: "x" });
assert.deepEqual(shiftCorner.path.at(-1), { x: 9, y: 7 });
assert.equal(shiftCorner.path.filter((point, index, path) => index && point.x !== path[index - 1].x && point.y !== path[index - 1].y).length, 0);
console.log("orthogonal grid path assertions passed");
