import { BUILDING_TYPES } from '../core/constants.js';

export function industrialNoiseAt(world, x, y) {
  let noise = 0;
  for (const building of Object.values(world.buildings)) {
    if (building.type !== BUILDING_TYPES.FACTORY || building.underConstruction) continue;
    const distance = Math.abs(building.x - x) + Math.abs(building.y - y);
    if (distance <= 6) noise += (7 - distance) / 7;
  }
  return Math.min(1, noise);
}
