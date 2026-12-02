export const LAND_PLOT_TILES = 4;
export const LAND_SECTOR_PLOTS = 4;

const key = (x, y) => `${x},${y}`;

export function ensureLandRegistry(map) {
  if (map.land?.ownedPlots?.length) {
    map.land.plotTiles ??= LAND_PLOT_TILES;
    map.land.sectorPlots ??= LAND_SECTOR_PLOTS;
    map.land.surveyedSectors ??= [];
    return map.land;
  }
  const ownedPlots = [];
  const plotTiles = LAND_PLOT_TILES;
  const bounds = map.ownedBounds;
  for (let plotY = 0; plotY < Math.ceil(map.height / plotTiles); plotY += 1) {
    for (let plotX = 0; plotX < Math.ceil(map.width / plotTiles); plotX += 1) {
      const minX = plotX * plotTiles;
      const minY = plotY * plotTiles;
      const maxX = Math.min(map.width - 1, minX + plotTiles - 1);
      const maxY = Math.min(map.height - 1, minY + plotTiles - 1);
      if (maxX >= bounds.minX && minX <= bounds.maxX && maxY >= bounds.minY && minY <= bounds.maxY) ownedPlots.push(key(plotX, plotY));
    }
  }
  map.land = { plotTiles, sectorPlots: LAND_SECTOR_PLOTS, ownedPlots, surveyedSectors: [] };
  for (const plotKey of ownedPlots) {
    const [plotX, plotY] = plotKey.split(",").map(Number);
    const sector = getSectorForPlot(map, plotX, plotY);
    if (!map.land.surveyedSectors.includes(key(sector.x, sector.y))) map.land.surveyedSectors.push(key(sector.x, sector.y));
  }
  return map.land;
}

export function isTileOwned(map, x, y) {
  const land = ensureLandRegistry(map);
  return land.ownedPlots.includes(key(Math.floor(x / land.plotTiles), Math.floor(y / land.plotTiles)));
}

export function getPlotBounds(map, plotX, plotY) {
  const plotTiles = ensureLandRegistry(map).plotTiles;
  return {
    minX: plotX * plotTiles,
    minY: plotY * plotTiles,
    maxX: Math.min(map.width - 1, (plotX + 1) * plotTiles - 1),
    maxY: Math.min(map.height - 1, (plotY + 1) * plotTiles - 1),
  };
}

export function getSectorForPlot(map, plotX, plotY) {
  const sectorPlots = ensureLandRegistry(map).sectorPlots;
  return { x: Math.floor(plotX / sectorPlots), y: Math.floor(plotY / sectorPlots) };
}

export function getMapSectorSize(map) {
  const land = ensureLandRegistry(map);
  return { width: Math.ceil(map.width / land.plotTiles / land.sectorPlots), height: Math.ceil(map.height / land.plotTiles / land.sectorPlots) };
}

export function isSectorSurveyed(map, sectorX, sectorY) {
  return ensureLandRegistry(map).surveyedSectors.includes(key(sectorX, sectorY));
}

export function isPlotOwned(map, plotX, plotY) {
  return ensureLandRegistry(map).ownedPlots.includes(key(plotX, plotY));
}

export function canSurveySector(map, sectorX, sectorY) {
  const dimensions = getMapSectorSize(map);
  if (sectorX < 0 || sectorY < 0 || sectorX >= dimensions.width || sectorY >= dimensions.height) return false;
  if (isSectorSurveyed(map, sectorX, sectorY)) return false;
  const land = ensureLandRegistry(map);
  return land.ownedPlots.some((plotKey) => {
    const [plotX, plotY] = plotKey.split(",").map(Number);
    const sector = getSectorForPlot(map, plotX, plotY);
    return Math.abs(sector.x - sectorX) + Math.abs(sector.y - sectorY) === 1;
  });
}

export function canBuyPlot(map, plotX, plotY) {
  const land = ensureLandRegistry(map);
  const bounds = getPlotBounds(map, plotX, plotY);
  if (bounds.minX >= map.width || bounds.minY >= map.height || isPlotOwned(map, plotX, plotY)) return false;
  const sector = getSectorForPlot(map, plotX, plotY);
  if (!isSectorSurveyed(map, sector.x, sector.y)) return false;
  const dryTiles = [];
  for (let y = bounds.minY; y <= bounds.maxY; y += 1) for (let x = bounds.minX; x <= bounds.maxX; x += 1) dryTiles.push(map.tiles[y]?.[x]?.terrain !== "water");
  if (dryTiles.filter(Boolean).length < Math.ceil(dryTiles.length * .55)) return false;
  return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => land.ownedPlots.includes(key(plotX + dx, plotY + dy)));
}

export function recomputeOwnedBounds(map) {
  const land = ensureLandRegistry(map);
  const plots = land.ownedPlots.map((plotKey) => plotKey.split(",").map(Number));
  if (!plots.length) return;
  const plotBounds = plots.map(([x, y]) => getPlotBounds(map, x, y));
  map.ownedBounds = {
    minX: Math.min(...plotBounds.map((bounds) => bounds.minX)),
    maxX: Math.max(...plotBounds.map((bounds) => bounds.maxX)),
    minY: Math.min(...plotBounds.map((bounds) => bounds.minY)),
    maxY: Math.max(...plotBounds.map((bounds) => bounds.maxY)),
  };
}

export function ownedTileCount(map) {
  return ensureLandRegistry(map).ownedPlots.reduce((total, plotKey) => {
    const [x, y] = plotKey.split(",").map(Number);
    const bounds = getPlotBounds(map, x, y);
    return total + (bounds.maxX - bounds.minX + 1) * (bounds.maxY - bounds.minY + 1);
  }, 0);
}
