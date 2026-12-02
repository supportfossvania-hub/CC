import { BUILDING_COLORS, BUILDING_TYPES, DEVELOPMENT_THRESHOLDS, ZONES } from "../core/constants.js";
import { clamp } from "../core/utils.js";
import { isTileOwned } from "../core/land.js";
import { drawNormalRoadCorner } from "./road-art.js";
import { advanceJourneys, journeyPosition } from "../sim/trafficMotion.js";

export function createMapRenderer(canvas, state) {
  const context = canvas.getContext("2d", { alpha: false });
  const camera = { zoom: 2.15, panX: 0, panY: 0, dragging: false, moved: false, lastX: 0, lastY: 0, startX: 0, startY: 0, startPanX: 0, startPanY: 0, viewportWidth: 0, viewportHeight: 0 };
  const industrialTypeOneSprites = {
    north: loadSprite("../../assets/buildings/industrial/industrial-building-1-north.png"),
    south: loadSprite("../../assets/buildings/industrial/industrial-building-1-south.png"),
    right: [
      loadSprite("../../assets/buildings/industrial/industrial-building-1-right.png"),
      loadSprite("../../assets/buildings/industrial/industrial-building-1-side-alt.png"),
    ],
    left: loadSprite("../../assets/buildings/industrial/industrial-building-1-left.png"),
  };
  const grassSprites = Array.from({ length: 25 }, (_, index) => loadSprite(`../../assets/terrain/grass/grass-${String(index + 1).padStart(2, "0")}.png`));
  const roadArt = {
    straight: loadSprite("../../assets/roads/source-rendered/road-tile.png"),
    corner: loadSprite("../../assets/roads/source-rendered/road-corner.png"),
    straightArt: { width: 153, height: 239, anchorX: 76.5, anchorY: 119.5 },
  };
  const lowDensityHouseSprites = {
    front: loadSprite("../../assets/buildings/residential/residential-house-1-front.png"),
    back: loadSprite("../../assets/buildings/residential/residential-house-1-back.png"),
    left: loadSprite("../../assets/buildings/residential/residential-house-1-left.png"),
    right: loadSprite("../../assets/buildings/residential/residential-house-1-right.png"),
  };
  const constructionStageSprites = Array.from({ length: 4 }, (_, index) => loadSprite(`../../assets/buildings/construction/construction-stage-${index + 1}.png`));
  const policeStationSprites = [
    loadSprite("../../assets/buildings/police/police-station-1.png"),
    loadSprite("../../assets/buildings/police/police-station-2.png"),
  ];
  const waterSprite = loadSprite("../../assets/terrain/water/water-1.png");
  const carSprites = [
    { east: loadSprite("../../assets/cars/police-car-east.png"), west: loadSprite("../../assets/cars/police-car-west.png") },
    { east: loadSprite("../../assets/cars/green-delivery-truck-east.png"), west: loadSprite("../../assets/cars/green-delivery-truck-west.png") },
    { east: loadSprite("../../assets/cars/tan-convertible-east.png"), west: loadSprite("../../assets/cars/tan-convertible-west.png") },
    { east: loadSprite("../../assets/cars/box-truck-east.png"), west: loadSprite("../../assets/cars/box-truck-west.png") },
    { east: loadSprite("../../assets/cars/taxi-east.png"), west: loadSprite("../../assets/cars/taxi-west.png") },
  ];

  function loadSprite(path) {
    const image = new Image();
    image.src = new URL(path, import.meta.url).href;
    return image;
  }

  function drawRoadSprite(sprite, centerX, centerY, width, height, rotation = 0, keyBlack = false) {
    if (!sprite?.complete || !sprite.naturalWidth) return false;
    context.save();
    context.translate(centerX, centerY);
    context.rotate(rotation);
    const image = keyBlack ? maskBlackPixels(sprite) : sprite;
    context.drawImage(image, -width / 2, -height / 2, width, height);
    context.restore();
    return true;
  }

  function drawRoadArt(sprite, art, targetX, targetY, tileSize, rotation, keyBlack, spanX, spanY = 1) {
    const height = tileSize * spanY;
    const width = tileSize * (spanX ?? (art.width / art.height) * spanY);
    const scaleX = width / art.width;
    const scaleY = height / art.height;
    const anchorOffsetX = (art.anchorX * scaleX) - width / 2;
    const anchorOffsetY = (art.anchorY * scaleY) - height / 2;
    const cosine = Math.cos(rotation);
    const sine = Math.sin(rotation);
    const centerX = targetX - (anchorOffsetX * cosine - anchorOffsetY * sine);
    const centerY = targetY - (anchorOffsetX * sine + anchorOffsetY * cosine);
    return drawRoadSprite(sprite, centerX, centerY, width, height, rotation, keyBlack);
  }

  function maskBlackPixels(sprite) {
    if (sprite._blackKeyCanvas) return sprite._blackKeyCanvas;
    const buffer = document.createElement("canvas");
    buffer.width = sprite.naturalWidth;
    buffer.height = sprite.naturalHeight;
    const bufferContext = buffer.getContext("2d");
    bufferContext.drawImage(sprite, 0, 0);
    const imageData = bufferContext.getImageData(0, 0, buffer.width, buffer.height);
    for (let index = 0; index < imageData.data.length; index += 4) {
      const red = imageData.data[index];
      const green = imageData.data[index + 1];
      const blue = imageData.data[index + 2];
      if (red < 8 && green < 8 && blue < 8) imageData.data[index + 3] = 0;
    }
    bufferContext.putImageData(imageData, 0, 0);
    sprite._blackKeyCanvas = buffer;
    return buffer;
  }

  function render() {
    resizeBackingStore();
    context.imageSmoothingEnabled = false;
    const { world } = state;
    const view = getView();
    context.fillStyle = "#5c9f45";
    context.fillRect(0, 0, canvas.width, canvas.height);
    drawGround(view, world);
    drawGrid(view, world.map.width, world.map.height);
    const startX = clamp(Math.floor(-view.x / view.scale) - 1, 0, world.map.width - 1);
    const endX = clamp(Math.ceil((canvas.width - view.x) / view.scale) + 1, 0, world.map.width - 1);
    const startY = clamp(Math.floor(-view.y / view.scale) - 1, 0, world.map.height - 1);
    const endY = clamp(Math.ceil((canvas.height - view.y) / view.scale) + 1, 0, world.map.height - 1);
    for (let y = startY; y <= endY; y += 1) {
      for (let x = startX; x <= endX; x += 1) {
        drawTile(world.map.tiles[y][x], view);
      }
    }
    drawTownLimits(view, world);
    drawTraffic(view, world);
    drawDragPreview(view, world);
    drawSelection(view, world);
  }

  function resizeBackingStore() {
    const rect = canvas.getBoundingClientRect();
    // Cap the rendered map at the game's 1080p internal output. Large and
    // high-DPI displays scale that image cleanly instead of multiplying memory
    // use, while pointer conversion below continues to use the displayed rect.
    const ratio = Math.min(
      window.devicePixelRatio || 1,
      2,
      1920 / Math.max(1, rect.width),
      1080 / Math.max(1, rect.height),
    );
    const width = Math.max(1, Math.round(rect.width * ratio));
    const height = Math.max(1, Math.round(rect.height * ratio));
    if (canvas.width === width && canvas.height === height) return;

    // Keep the same world point under the screen centre when a panel changes the
    // canvas size. Without this, opening a drawer makes the map look like it reset.
    let centre = null;
    if (camera.viewportWidth && camera.viewportHeight) {
      const oldScale = Math.min(camera.viewportWidth / state.world.map.width, camera.viewportHeight / state.world.map.height) * camera.zoom;
      const oldX = (camera.viewportWidth - state.world.map.width * oldScale) / 2 + camera.panX;
      const oldY = (camera.viewportHeight - state.world.map.height * oldScale) / 2 + camera.panY;
      centre = {
        x: (camera.viewportWidth / 2 - oldX) / oldScale,
        y: (camera.viewportHeight / 2 - oldY) / oldScale,
      };
    }

    canvas.width = width;
    canvas.height = height;
    if (centre) {
      const scale = Math.min(width / state.world.map.width, height / state.world.map.height) * camera.zoom;
      camera.panX = width / 2 - centre.x * scale - (width - state.world.map.width * scale) / 2;
      camera.panY = height / 2 - centre.y * scale - (height - state.world.map.height * scale) / 2;
    }
    camera.viewportWidth = width;
    camera.viewportHeight = height;
    clampPan();
  }

  function getView() {
    const map = state.world.map;
    const baseScale = Math.min(canvas.width / map.width, canvas.height / map.height);
    // Pixel art must land on whole device pixels. Fractional destination sizes
    // cause Canvas to resample sprites while panning, which reads as art changing.
    const scale = Math.max(1, Math.round(baseScale * camera.zoom));
    return {
      scale,
      x: Math.round((canvas.width - map.width * scale) / 2 + camera.panX),
      y: Math.round((canvas.height - map.height * scale) / 2 + camera.panY),
    };
  }

  function drawGround(view, world) {
    context.fillStyle = "#629a48";
    context.fillRect(0, 0, canvas.width, canvas.height);
    const patchTiles = 4;
    // The camera may show up to half a screen beyond the generated map edge.
    // That space is visible landscape, not a blank renderer background and not
    // purchasable land. Sampling in world coordinates makes the grass stable
    // while the camera moves.
    const minX = Math.floor((-view.x / view.scale) / patchTiles) * patchTiles;
    const maxX = Math.ceil(((canvas.width - view.x) / view.scale) / patchTiles) * patchTiles;
    const minY = Math.floor((-view.y / view.scale) / patchTiles) * patchTiles;
    const maxY = Math.ceil(((canvas.height - view.y) / view.scale) / patchTiles) * patchTiles;
    for (let y = minY; y <= maxY; y += patchTiles) {
      for (let x = minX; x <= maxX; x += patchTiles) {
        const seed = ((Math.imul(x, 73856093)) ^ (Math.imul(y, 19349663)) ^ world.seed) >>> 0;
        const sprite = grassSprites[seed % grassSprites.length];
        if (!sprite?.complete || !sprite.naturalWidth) continue;
        context.save();
        context.globalAlpha = .32;
        context.drawImage(sprite, view.x + x * view.scale, view.y + y * view.scale, patchTiles * view.scale + 1, patchTiles * view.scale + 1);
        context.restore();
      }
    }
  }

  function drawTile(tile, view) {
    const size = view.scale;
    const px = view.x + tile.x * size;
    const py = view.y + tile.y * size;
    const showZoning = (state.world.infoView ?? "normal") === "zoning";
    if (tile.terrain === "water") {
      if (waterSprite.complete && waterSprite.naturalWidth) context.drawImage(waterSprite, px, py, size + .5, size + .5);
      else {
        const depth = waterDepth(tile.x, tile.y);
        context.fillStyle = tile.waterKind === "river"
          ? (depth > 1 ? "#397c91" : "#4d91a0")
          : (depth > 2 ? "#245c78" : depth > 1 ? "#2d6f87" : "#3c8296");
        context.fillRect(px, py, size + 0.5, size + 0.5);
      }
    } else {
      drawShoreline(tile, px, py, size);
      if (showZoning && tile.zone !== ZONES.ROAD) {
        context.fillStyle = BUILDING_COLORS[tile.zone] || "#ffffff";
        context.globalAlpha = tile.zone === ZONES.EMPTY ? .12 : .68;
        context.fillRect(px, py, size + 0.5, size + 0.5);
        context.globalAlpha = 1;
      }
    }
    if (tile.zone === ZONES.ROAD) drawRoad(tile, px, py, size);
    if (tile.locked) drawHighway(tile, px, py, size);
    if ((state.world.infoView ?? "normal") !== "electricity" && tile.powerLine) drawInfrastructureLine(tile, px, py, size, "powerLine", "rgba(34, 48, 53, .62)", .055);
    if ((state.world.infoView ?? "normal") !== "electricity" && tile.undergroundCable) drawInfrastructureLine(tile, px, py, size, "undergroundCable", "rgba(231, 193, 66, .8)", .035);
    const building = tile.buildingId ? state.world.buildings[tile.buildingId] : null;
    if (showZoning && !tile.buildingId && DEVELOPMENT_THRESHOLDS[tile.zone] != null) drawZonedPlot(tile, px, py, size);
    if (building) drawBuilding(building, px, py, size);
    if (showZoning && !tile.buildingId && DEVELOPMENT_THRESHOLDS[tile.zone] != null && (state.world.demand[tile.zone] ?? state.world.demand.residential) < DEVELOPMENT_THRESHOLDS[tile.zone]) drawDevelopmentWarning(px, py, size);
    drawInformationOverlay(tile, px, py, size);
  }

  function waterDepth(x, y) {
    const map = state.world.map;
    for (let radius = 1; radius <= 3; radius += 1) {
      for (let dy = -radius; dy <= radius; dy += 1) for (let dx = -radius; dx <= radius; dx += 1) {
        if (Math.abs(dx) !== radius && Math.abs(dy) !== radius) continue;
        if (map.tiles[y + dy]?.[x + dx]?.terrain !== "water") return radius - 1;
      }
    }
    return 3;
  }

  function drawShoreline(tile, px, py, size) {
    const waterAt = (x, y) => state.world.map.tiles[y]?.[x]?.terrain === "water";
    const shore = Math.max(1, Math.round(size * .075));
    context.fillStyle = "rgba(211, 194, 123, .82)";
    if (waterAt(tile.x, tile.y - 1)) context.fillRect(px, py, size, shore);
    if (waterAt(tile.x, tile.y + 1)) context.fillRect(px, py + size - shore, size, shore);
    if (waterAt(tile.x - 1, tile.y)) context.fillRect(px, py, shore, size);
    if (waterAt(tile.x + 1, tile.y)) context.fillRect(px + size - shore, py, shore, size);
  }


  function drawHighway(tile, px, py, size) {
    const lockedAt = (x, y) => state.world.map.tiles[y]?.[x]?.locked;
    const horizontal = lockedAt(tile.x - 1, tile.y) || lockedAt(tile.x + 1, tile.y);
    const vertical = lockedAt(tile.x, tile.y - 1) || lockedAt(tile.x, tile.y + 1);
    context.fillStyle = "#26333b";
    if (horizontal) context.fillRect(px, py + size * .14, size, size * .72);
    if (vertical) context.fillRect(px + size * .14, py, size * .72, size);
    context.fillStyle = "rgba(255,255,255,.55)";
    if (horizontal) context.fillRect(px, py + size * .48, size * .34, Math.max(1, size * .035));
    if (vertical) context.fillRect(px + size * .48, py, Math.max(1, size * .035), size * .34);
    if (tile.x === 2 && size > 18) {
      context.fillStyle = "rgba(255,255,255,.75)";
      context.font = `700 ${Math.max(8, size * 0.22)}px Inter, sans-serif`;
      context.fillText("REGIONAL HIGHWAY", px + size * 0.15, py + size * 0.28);
    }
  }

  function drawTownLimits(view, world) {
    // Purchased plots are not necessarily a rectangle. Only mark their exposed
    // edges, lightly, so the landform stays visible instead of becoming a HUD.
    const { map } = world;
    const width = Math.max(1, Math.round(view.scale * .035));
    context.fillStyle = "rgba(224, 239, 205, .46)";
    for (let y = 0; y < map.height; y += 1) {
      for (let x = 0; x < map.width; x += 1) {
        if (!isOwned(x, y)) continue;
        const px = view.x + x * view.scale;
        const py = view.y + y * view.scale;
        if (!isOwned(x, y - 1)) context.fillRect(px, py, view.scale, width);
        if (!isOwned(x, y + 1)) context.fillRect(px, py + view.scale - width, view.scale, width);
        if (!isOwned(x - 1, y)) context.fillRect(px, py, width, view.scale);
        if (!isOwned(x + 1, y)) context.fillRect(px + view.scale - width, py, width, view.scale);
      }
    }
  }

  function isOwned(x, y) {
    return isTileOwned(state.world.map, x, y);
  }

  function drawRoad(tile, px, py, size) {
    const map = state.world.map;
    const roadAt = (x, y) => map.tiles[y]?.[x]?.zone === ZONES.ROAD;
    const lockedAt = (x, y) => Boolean(map.tiles[y]?.[x]?.locked);
    const north = roadAt(tile.x, tile.y - 1);
    const south = roadAt(tile.x, tile.y + 1);
    const west = roadAt(tile.x - 1, tile.y);
    const east = roadAt(tile.x + 1, tile.y);
    const horizontal = west || east;
    const vertical = north || south;
    const variant = roadArt;
    // Delivered road artwork uses black for empty canvas space.
    // Key it only in the runtime canvas so the original source PNGs stay intact.
    const keyBlack = true;
    const connections = [north, east, south, west].filter(Boolean).length;
    const centerX = px + size / 2;
    const centerY = py + size / 2;
    const straightSpan = variant.straightArt.width / variant.straightArt.height;

    if (connections >= 3) {
      const drewVertical = drawRoadArt(variant.straight, variant.straightArt, centerX, centerY, size, 0, keyBlack, straightSpan);
      const drewHorizontal = drawRoadArt(variant.straight, variant.straightArt, centerX, centerY, size, Math.PI / 2, keyBlack, straightSpan);
      if (drewVertical || drewHorizontal) return;
    }
    if (connections === 2 && horizontal && vertical) {
      if (variant.corner.complete && variant.corner.naturalWidth) {
        const rotation = north && west ? Math.PI / 2 : north && east ? Math.PI : south && east ? Math.PI * 1.5 : 0;
        drawNormalRoadCorner(context, maskBlackPixels(variant.corner), centerX, centerY, size, rotation);
        return;
      }
      const drewVertical = drawRoadArt(variant.straight, variant.straightArt, centerX, centerY, size, 0, keyBlack, straightSpan);
      const drewHorizontal = drawRoadArt(variant.straight, variant.straightArt, centerX, centerY, size, Math.PI / 2, keyBlack, straightSpan);
      if (drewVertical || drewHorizontal) return;
    }
    if (vertical && drawRoadArt(variant.straight, variant.straightArt, centerX, centerY, size, 0, keyBlack, straightSpan)) return;
    if (drawRoadArt(variant.straight, variant.straightArt, centerX, centerY, size, Math.PI / 2, keyBlack, straightSpan)) {
      return;
    }

    // Only used while the supplied image has not loaded yet.
    context.fillStyle = "#26343b";
    context.fillRect(px + size * .28, py + size * .28, size * .44, size * .44);
    if (roadAt(tile.x - 1, tile.y)) context.fillRect(px, py + size * .28, size * .5, size * .44);
    if (roadAt(tile.x + 1, tile.y)) context.fillRect(px + size * .5, py + size * .28, size * .5, size * .44);
    if (roadAt(tile.x, tile.y - 1)) context.fillRect(px + size * .28, py, size * .44, size * .5);
    if (roadAt(tile.x, tile.y + 1)) context.fillRect(px + size * .28, py + size * .5, size * .44, size * .5);
    context.fillStyle = "#46515d";
    context.fillRect(px + size * .31, py + size * .31, size * .38, size * .38);
    if (roadAt(tile.x - 1, tile.y)) context.fillRect(px, py + size * .31, size * .5, size * .38);
    if (roadAt(tile.x + 1, tile.y)) context.fillRect(px + size * .5, py + size * .31, size * .5, size * .38);
    if (roadAt(tile.x, tile.y - 1)) context.fillRect(px + size * .31, py, size * .38, size * .5);
    if (roadAt(tile.x, tile.y + 1)) context.fillRect(px + size * .31, py + size * .5, size * .38, size * .5);
    context.fillStyle = "#46515d";
    if (!tile.locked && lockedAt(tile.x, tile.y - 1)) {
      context.beginPath(); context.moveTo(px + size * .14, py); context.lineTo(px + size * .86, py); context.lineTo(px + size * .69, py + size * .5); context.lineTo(px + size * .31, py + size * .5); context.closePath(); context.fill();
    }
    if (!tile.locked && lockedAt(tile.x, tile.y + 1)) {
      context.beginPath(); context.moveTo(px + size * .31, py + size * .5); context.lineTo(px + size * .69, py + size * .5); context.lineTo(px + size * .86, py + size); context.lineTo(px + size * .14, py + size); context.closePath(); context.fill();
    }
    if (!tile.locked && lockedAt(tile.x - 1, tile.y)) {
      context.beginPath(); context.moveTo(px, py + size * .14); context.lineTo(px + size * .5, py + size * .31); context.lineTo(px + size * .5, py + size * .69); context.lineTo(px, py + size * .86); context.closePath(); context.fill();
    }
    if (!tile.locked && lockedAt(tile.x + 1, tile.y)) {
      context.beginPath(); context.moveTo(px + size * .5, py + size * .31); context.lineTo(px + size, py + size * .14); context.lineTo(px + size, py + size * .86); context.lineTo(px + size * .5, py + size * .69); context.closePath(); context.fill();
    }
    context.fillStyle = "#aab4a6";
    if (horizontal) {
      const dash = Math.max(2, Math.round(size * .12));
      context.fillRect(px + size * .12, py + size * .47, dash, Math.max(1, Math.round(size * .04)));
      context.fillRect(px + size * .64, py + size * .47, dash, Math.max(1, Math.round(size * .04)));
    }
    if (vertical) {
      const dash = Math.max(2, Math.round(size * .12));
      context.fillRect(px + size * .47, py + size * .12, Math.max(1, Math.round(size * .04)), dash);
      context.fillRect(px + size * .47, py + size * .64, Math.max(1, Math.round(size * .04)), dash);
    }
  }

  function drawInformationOverlay(tile, px, py, size) {
    const mode = state.world.infoView ?? "normal";
    if (mode === "normal") return;
    if (mode === "electricity") {
      context.fillStyle = "rgba(12, 31, 38, .6)";
      context.fillRect(px, py, size, size);
      if (tile.powerLine) drawInfrastructureLine(tile, px, py, size, "powerLine", "#f2cf4a", .14, ["powerLine", "undergroundCable"]);
      if (tile.undergroundCable) drawInfrastructureLine(tile, px, py, size, "undergroundCable", "#a8e2ec", .08, ["powerLine", "undergroundCable"]);
      if (tile.buildingId && state.world.buildings[tile.buildingId]?.hasPower) {
        context.strokeStyle = "#fff39a";
        context.lineWidth = Math.max(2, size * .07);
        context.strokeRect(px + 2, py + 2, size - 4, size - 4);
      }
    } else if (mode === "plumbing") {
      context.fillStyle = "rgba(7, 49, 61, .58)";
      context.fillRect(px, py, size, size);
      if (tile.pipe) drawInfrastructureLine(tile, px, py, size, "pipe", "#52c9df", .16);
    } else if (mode === "crime") {
      const risk = Math.max(0, Math.min(1, (tile.crimeRisk ?? 0) / 100));
      context.fillStyle = `rgba(184, 49, 42, ${.08 + risk * .68})`;
      context.fillRect(px, py, size, size);
    }
  }

  function drawInfrastructureLine(tile, px, py, size, property, color, widthRatio, connectedProperties = [property]) {
    const map = state.world.map;
    const at = (x, y) => connectedProperties.some((candidate) => map.tiles[y]?.[x]?.[candidate]);
    const width = Math.max(1.5, size * widthRatio);
    context.strokeStyle = color;
    context.lineWidth = width;
    context.lineCap = "square";
    context.beginPath();
    context.moveTo(px + size * .5, py + size * .5);
    if (at(tile.x - 1, tile.y)) { context.moveTo(px, py + size * .5); context.lineTo(px + size * .5, py + size * .5); }
    if (at(tile.x + 1, tile.y)) { context.moveTo(px + size * .5, py + size * .5); context.lineTo(px + size, py + size * .5); }
    if (at(tile.x, tile.y - 1)) { context.moveTo(px + size * .5, py); context.lineTo(px + size * .5, py + size * .5); }
    if (at(tile.x, tile.y + 1)) { context.moveTo(px + size * .5, py + size * .5); context.lineTo(px + size * .5, py + size); }
    context.stroke();
    context.fillStyle = color;
    context.fillRect(px + size * .5 - width, py + size * .5 - width, width * 2, width * 2);
  }

  function drawDevelopmentWarning(px, py, size) {
    context.fillStyle = "rgba(184, 49, 42, .24)";
    context.fillRect(px + 2, py + 2, size - 4, size - 4);
    context.strokeStyle = "rgba(145, 37, 31, .7)";
    context.lineWidth = Math.max(1, size * .04);
    context.strokeRect(px + 3, py + 3, size - 6, size - 6);
  }

  function drawZonedPlot(tile, px, py, size) {
    const labels = { residentialLow: "L", residentialHigh: "H", commercial: "C", industrial: "I" };
    context.save();
    context.strokeStyle = "rgba(255,255,255,.58)";
    context.lineWidth = Math.max(1, size * .035);
    context.setLineDash([Math.max(2, size * .16), Math.max(2, size * .1)]);
    context.strokeRect(px + size * .11, py + size * .11, size * .78, size * .78);
    context.setLineDash([]);
    if (size >= 15) {
      context.fillStyle = "rgba(18,48,41,.48)";
      context.font = `900 ${Math.max(8, size * .25)}px Inter, sans-serif`;
      context.textAlign = "center";
      context.fillText(labels[tile.zone], px + size * .5, py + size * .59);
      context.textAlign = "start";
    }
    context.restore();
  }

  function drawBuilding(building, px, py, size) {
    if (!building) return;
    if (building.underConstruction) {
      const total = Math.max(1, building.constructionTotalDays ?? building.constructionDaysRemaining ?? 1);
      const progress = 1 - building.constructionDaysRemaining / total;
      const constructionSprite = constructionStageSprites[Math.min(constructionStageSprites.length - 1, Math.max(0, Math.floor(progress * constructionStageSprites.length)))] ?? constructionStageSprites[0];
      if (constructionSprite?.complete && constructionSprite.naturalWidth) {
        // Construction is a shared temporary state, not an industrial building
        // type. Draw it as a tall site overlay instead of crushing it into one tile.
        const spriteWidth = size * .92;
        const spriteHeight = spriteWidth * (constructionSprite.naturalHeight / constructionSprite.naturalWidth);
        const spriteX = px + (size - spriteWidth) / 2;
        const spriteY = py + size * 1.04 - spriteHeight;
        context.save();
        context.fillStyle = "rgba(19, 31, 30, .28)";
        context.fillRect(px + size * .1, py + size * .72, size * .8, size * .18);
        context.globalAlpha = .58 + progress * .42;
        context.drawImage(constructionSprite, spriteX, spriteY, spriteWidth, spriteHeight);
        context.restore();
        context.fillStyle = "rgba(30, 43, 42, .7)";
        context.fillRect(px + size * .12, py + size * .82, size * .76, Math.max(2, size * .08));
        context.fillStyle = "#e3bd42";
        context.fillRect(px + size * .12, py + size * .82, size * .76 * Math.max(.08, progress), Math.max(2, size * .08));
        return;
      }
      context.fillStyle = "rgba(210, 177, 83, .5)";
      context.fillRect(px + size * .12, py + size * .7, size * .76, size * .14);
      if (progress > .68) {
        context.fillStyle = `${BUILDING_COLORS[building.type] || "#777"}88`;
        context.fillRect(px + size * .18, py + size * .24, size * .64, size * .48);
      }
      context.strokeStyle = "#70452a";
      context.lineWidth = Math.max(2, Math.round(size * .05));
      if (progress > .28) {
        context.strokeRect(px + size * .16, py + size * .2, size * .68, size * .56);
        context.beginPath();
        context.moveTo(px + size * .2, py + size * .72); context.lineTo(px + size * .8, py + size * .24);
        context.moveTo(px + size * .2, py + size * .24); context.lineTo(px + size * .8, py + size * .72);
        context.stroke();
      }
      context.fillStyle = "#f7d85d";
      context.fillRect(px + size * .6, py + size * .08, size * .3, size * .18);
      return;
    }
    const variant = getBuildingVariant(building);
    if (building.type === BUILDING_TYPES.HOUSE) {
      drawResidentialLot(px, py, size, variant);
    } else {
      context.fillStyle = "rgba(17,31,28,.25)";
      context.fillRect(px + size * .18, py + size * .2, size * .74, size * .74);
      context.fillStyle = BUILDING_COLORS[building.type] || "#333";
      context.fillRect(px + size * .08, py + size * .12, size * .82, size * .78);
    }
    context.fillStyle = "rgba(255,255,255,.58)";
    if (building.type === BUILDING_TYPES.APARTMENT) {
      for (let row = 0; row < 2; row += 1) {
        for (let col = 0; col < 3; col += 1) {
          context.fillRect(px + size * (0.22 + col * 0.18), py + size * (0.23 + row * 0.24), size * 0.09, size * 0.11);
        }
      }
    } else if (building.type === BUILDING_TYPES.HOUSE) {
      const houseSprite = lowDensityHouseSprites[resolveResidentialFace(building)] ?? lowDensityHouseSprites.front;
      if (houseSprite.complete && houseSprite.naturalWidth) {
        // The authored facade is inset within the parcel so neighbouring homes
        // retain a visible yard gap instead of reading as one long sprite row.
        const spriteX = px + size * .08;
        const spriteY = py + size * .07;
        const spriteWidth = size * .84;
        const spriteHeight = size * .83;
        context.drawImage(houseSprite, spriteX, spriteY, spriteWidth, spriteHeight);
        // Retain the hand-drawn facade while settling its dark greys into the
        // existing residential palette instead of leaving a pasted-on sprite.
        context.save();
        context.globalCompositeOperation = "source-atop";
        context.fillStyle = "rgba(73, 122, 91, .16)";
        context.fillRect(spriteX, spriteY, spriteWidth, spriteHeight);
        context.restore();
      } else {
        const left = .14;
        const width = .72;
        const roof = "#704d3e";
        const wall = "#eee2bd";
        context.fillStyle = wall;
        context.fillRect(px + size * left, py + size * .38, size * width, size * .45);
        context.fillStyle = roof;
        // A stepped roof keeps the house in the same pixel grid as the sprites.
        context.fillRect(px + size * (left - .025), py + size * .32, size * (width + .05), size * .12);
        context.fillRect(px + size * (left + .07), py + size * .24, size * (width - .14), size * .1);
        context.fillRect(px + size * (left + .17), py + size * .16, size * (width - .34), size * .09);
        context.fillRect(px + size * (left + .27), py + size * .09, size * (width - .54), size * .08);
        context.fillStyle = "#285b60";
        context.fillRect(px + size * (left + .14), py + size * .5, size * .14, size * .14);
        context.fillRect(px + size * (left + width - .28), py + size * .5, size * .14, size * .14);
        context.fillStyle = "#9a6746";
        context.fillRect(px + size * (left + width * .58), py + size * .47, size * .13, size * .36);
      }
    } else if (building.type === BUILDING_TYPES.SHOP) {
      context.fillStyle = "#f4e6b3";
      context.fillRect(px + size * .12, py + size * .2, size * .76, size * .65);
      context.fillStyle = "#284f56";
      context.fillRect(px + size * .22, py + size * .48, size * .56, size * .28);
      context.fillStyle = "#e0ad2d";
      for (let col = 0; col < 4; col += 1) context.fillRect(px + size * (.16 + col * .19), py + size * .32, size * .1, size * .13);
    } else if (building.type === BUILDING_TYPES.FACTORY) {
      const orientation = resolveIndustrialFrontage(building);
      const sprites = industrialTypeOneSprites[orientation];
      const sprite = Array.isArray(sprites) ? sprites[getBuildingVariant(building) % sprites.length] : sprites;
      drawIndustrialParcel(px, py, size, orientation);
      if (sprite?.complete && sprite.naturalWidth) {
        // Keep the supplied pixel art crisp, but let the broader low-art parcel
        // establish its road access, scale, and shadow in the city style.
        const spriteX = px + size * .08;
        const spriteY = py + size * .015;
        const spriteWidth = size * .84;
        const spriteHeight = size * .98;
        context.drawImage(sprite, spriteX, spriteY, spriteWidth, spriteHeight);
        // This preserves the artist's detail while carrying the municipal teal
        // through the sprite, rather than leaving an unrelated grey asset on grass.
        context.save();
        context.globalCompositeOperation = "source-atop";
        context.fillStyle = "rgba(32, 111, 96, .18)";
        context.fillRect(spriteX, spriteY, spriteWidth, spriteHeight);
        context.restore();
        return;
      }
      drawIndustrialFallback(px, py, size, orientation);
    } else if (building.type === BUILDING_TYPES.POWER_PLANT) {
      context.fillStyle = "#f7d046";
      context.beginPath();
      context.moveTo(px + size * .54, py + size * .17);
      context.lineTo(px + size * .34, py + size * .5);
      context.lineTo(px + size * .5, py + size * .5);
      context.lineTo(px + size * .4, py + size * .78);
      context.lineTo(px + size * .7, py + size * .4);
      context.lineTo(px + size * .54, py + size * .4);
      context.closePath();
      context.fill();
    } else if (building.type === BUILDING_TYPES.WATER_TOWER) {
      context.fillStyle = "#d9f3ff";
      context.beginPath();
      context.arc(px + size * .5, py + size * .4, size * .24, 0, Math.PI * 2);
      context.fill();
      context.fillRect(px + size * .38, py + size * .55, size * .08, size * .25);
      context.fillRect(px + size * .56, py + size * .55, size * .08, size * .25);
    } else if (building.type === BUILDING_TYPES.BASIC_WATER_FILTER) {
      context.fillStyle = "#d9f3ff";
      context.fillRect(px + size * .2, py + size * .34, size * .6, size * .4);
      context.fillStyle = "#4fb6c2";
      context.fillRect(px + size * .28, py + size * .22, size * .44, size * .18);
      context.fillStyle = "#2d5960";
      context.fillRect(px + size * .36, py + size * .46, size * .28, size * .1);
    } else if (building.type === BUILDING_TYPES.SEWAGE_OUTFALL) {
      context.fillStyle = "#6c7564";
      context.fillRect(px + size * .2, py + size * .42, size * .6, size * .28);
      context.fillStyle = "#3f493d";
      context.fillRect(px + size * .3, py + size * .3, size * .4, size * .14);
      context.fillStyle = "#8e977d";
      context.fillRect(px + size * .68, py + size * .5, size * .2, size * .08);
    } else if (building.type === BUILDING_TYPES.ADVANCED_WATER_TREATMENT) {
      context.fillStyle = "#d7e8e7";
      context.fillRect(px + size * .18, py + size * .24, size * .64, size * .54);
      context.fillStyle = "#75aeb5";
      context.beginPath();
      context.arc(px + size * .38, py + size * .5, size * .16, 0, Math.PI * 2);
      context.arc(px + size * .62, py + size * .5, size * .16, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = "#2d5960";
      context.fillRect(px + size * .28, py + size * .68, size * .44, size * .08);
    } else if (building.type === BUILDING_TYPES.POLICE_STATION) {
      const sprite = policeStationSprites[Math.abs(building.x + building.y) % policeStationSprites.length];
      if (sprite?.complete && sprite.naturalWidth) {
        drawFittedSprite(sprite, px + size * .08, py + size * .12, size * .84, size * .76);
      } else {
        context.fillStyle = "#dfeaf0";
        context.fillRect(px + size * .22, py + size * .22, size * .56, size * .48);
        context.fillStyle = "#315b7a";
        context.fillRect(px + size * .43, py + size * .12, size * .14, size * .68);
        context.fillRect(px + size * .25, py + size * .36, size * .5, size * .14);
      }
    }
    if (building.kind === "residential" && building.householdIds.length === 0) {
      // A vacant home remains available, but is clearly distinct from an occupied one.
      context.fillStyle = "rgba(62, 70, 74, .58)";
      context.fillRect(px + size * .1, py + size * .12, size * .8, size * .72);
      context.strokeStyle = "rgba(235, 239, 235, .72)";
      context.lineWidth = Math.max(1, size * .022);
      context.strokeRect(px + size * .16, py + size * .2, size * .68, size * .56);
    }
    if (building.kind !== "service" && building.utilityGraceDays <= 0 && (!building.hasPower || !building.hasWater || !building.hasSewage)) {
      context.fillStyle = "#c62f26";
      context.beginPath();
      context.arc(px + size * .78, py + size * .2, Math.max(3, size * .13), 0, Math.PI * 2);
      context.fill();
      context.fillStyle = "white";
      context.font = `900 ${Math.max(7, size * .16)}px Inter, sans-serif`;
      context.textAlign = "center";
      context.fillText("!", px + size * .78, py + size * .25);
      context.textAlign = "start";
    }
  }

  function getBuildingVariant(building) {
    return Math.abs(building.x * 31 + building.y * 17 + String(building.id).length) % 3;
  }

  function drawResidentialLot(px, py, size, variant) {
    const inset = size * .07;
    context.fillStyle = "rgba(26, 58, 37, .24)";
    context.fillRect(px + inset, py + inset, size - inset * 2, size - inset * 2);
    context.fillStyle = ["#bad47d", "#b3cf7a", "#c4d98a"][variant];
    context.fillRect(px + size * .09, py + size * .09, size * .82, size * .82);
    context.fillStyle = "#e7dfa8";
    context.fillRect(px + size * .13, py + size * .83, size * .74, Math.max(1, Math.round(size * .045)));
    context.fillStyle = "#6f8d58";
    context.fillRect(px + size * .1, py + size * .1, size * .8, Math.max(1, Math.round(size * .025)));
    context.fillRect(px + size * .1, py + size * .1, Math.max(1, Math.round(size * .025)), size * .78);
    context.fillRect(px + size * .875, py + size * .1, Math.max(1, Math.round(size * .025)), size * .78);
  }

  function resolveIndustrialFrontage(building) {
    // Orientation belongs to the building, not the camera or a redraw. Older
    // saves already contain it; use a road lookup only as a migration fallback.
    if (["north", "south", "left", "right"].includes(building.orientation)) return building.orientation;
    const roadAt = (x, y) => state.world.map.tiles[y]?.[x]?.zone === ZONES.ROAD;
    const frontage = [
      ["north", roadAt(building.x, building.y - 1)],
      ["south", roadAt(building.x, building.y + 1)],
      ["left", roadAt(building.x - 1, building.y)],
      ["right", roadAt(building.x + 1, building.y)],
    ].find(([, connected]) => connected)?.[0];

    // Each supplied sprite is matched to the road-facing side of its parcel.
    return frontage ?? null;
  }

  function resolveResidentialFace(building) {
    // The supplied art is front/back, not compass-facing. Mailbox/garage means
    // the house front is visible, so use it when the road is below the lot.
    if (["front", "back", "left", "right"].includes(building.orientation)) return building.orientation;
    const roadAt = (x, y) => state.world.map.tiles[y]?.[x]?.zone === ZONES.ROAD;
    if (roadAt(building.x, building.y + 1)) return "front";
    if (roadAt(building.x, building.y - 1)) return "back";
    if (roadAt(building.x - 1, building.y)) return "left";
    if (roadAt(building.x + 1, building.y)) return "right";
    return "front";
  }

  function drawIndustrialFallback(px, py, size, orientation) {
    const horizontalFrontage = orientation === "left" || orientation === "right";
    context.fillStyle = "#5d6260";
    context.fillRect(px + size * .1, py + size * .18, size * .8, size * .67);
    context.fillStyle = "#7d8781";
    context.fillRect(px + size * .13, py + size * .2, size * .74, size * .18);
    context.fillStyle = "#343e40";
    context.fillRect(px + size * (horizontalFrontage ? .12 : .64), py + size * (horizontalFrontage ? .48 : .04), size * (horizontalFrontage ? .58 : .14), size * (horizontalFrontage ? .24 : .52));
    context.fillStyle = "#b8c4b9";
    for (let index = 0; index < 3; index += 1) {
      const offset = horizontalFrontage ? .2 + index * .19 : .18 + index * .16;
      context.fillRect(px + size * (horizontalFrontage ? offset : .18), py + size * (horizontalFrontage ? .3 : offset), size * .1, size * .1);
    }
    context.fillStyle = "#293639";
    context.fillRect(px + size * .25, py + size * .58, size * .16, size * .17);
    context.fillStyle = "#9ea7a2";
    context.fillRect(px + size * .16, py + size * .79, size * .68, size * .025);
    context.fillStyle = "#d2a34c";
    context.fillRect(px + size * .16, py + size * .78, size * .68, size * .04);
  }

  function drawIndustrialParcel(px, py, size, orientation) {
    context.fillStyle = "rgba(26, 43, 42, .24)";
    context.fillRect(px + size * .1, py + size * .13, size * .8, size * .74);
    context.fillStyle = "#7b8780";
    context.fillRect(px + size * .11, py + size * .12, size * .78, size * .74);
    context.fillStyle = "#59655f";
    context.fillRect(px + size * .14, py + size * .15, size * .72, size * .67);
    context.fillStyle = "rgba(205, 214, 202, .6)";
    context.fillRect(px + size * .17, py + size * .18, size * .66, size * .018);

    // The access spur is aligned to the road that gave this building its frontage.
    context.fillStyle = "#a7b0a7";
    if (orientation === "north") context.fillRect(px + size * .38, py, size * .24, size * .17);
    else if (orientation === "south") context.fillRect(px + size * .38, py + size * .83, size * .24, size * .17);
    else if (orientation === "left") context.fillRect(px, py + size * .38, size * .17, size * .24);
    else if (orientation === "right") context.fillRect(px + size * .83, py + size * .38, size * .17, size * .24);

    context.fillStyle = "#d3a249";
    context.fillRect(px + size * .18, py + size * .78, size * .2, size * .035);
    context.fillRect(px + size * .62, py + size * .78, size * .2, size * .035);
  }

  function drawFittedSprite(sprite, x, y, width, height) {
    const scale = Math.min(width / sprite.naturalWidth, height / sprite.naturalHeight);
    const drawWidth = sprite.naturalWidth * scale;
    const drawHeight = sprite.naturalHeight * scale;
    context.drawImage(sprite, x + (width - drawWidth) / 2, y + height - drawHeight, drawWidth, drawHeight);
  }

  function drawTraffic(view, world) {
    const journeys = world.traffic?.journeys ?? [];
    for (const journey of journeys) {
      drawVehicleOnRoute(view, journey, journey.sprite ?? 2, .18);
    }
    for (const incident of world.crime?.incidentArchive ?? []) {
      const response = incident.response;
      if (!response?.route?.length || !["dispatched", "arrived"].includes(response.status)) continue;
      const age = Math.max(0, world.day - (response.dispatchedDay ?? incident.day));
      if (response.status === "arrived" && age > (response.delayMinutes ?? 20) / 1440 + .08) continue;
      drawVehicleOnRoute(view, { route: response.route, id: incident.id, trafficRules: response.trafficRules }, 1, .28, response);
    }
  }

  function drawVehicleOnRoute(view, journey, spriteNumber, laneOffset, response = null) {
    const route = journey.route ?? [];
    if (route.length < 2) return;
    const pair = carSprites[Math.max(0, Math.min(carSprites.length - 1, spriteNumber - 1))];
    const position = routePosition(journey, response);
    if (!position) return;
    const { local, stopped } = position;
    const from = position.from ?? route[position.index];
    const to = position.to ?? route[position.index + 1];
    const headingWest = to.x < from.x;
    const sprite = headingWest ? pair.west : pair.east;
    if (!sprite?.complete || !sprite.naturalWidth) return;
    const cx = from.x + (to.x - from.x) * local + .5;
    const cy = from.y + (to.y - from.y) * local + .5;
    const horizontal = Math.abs(to.x - from.x) >= Math.abs(to.y - from.y);
    const maxLength = view.scale * .58;
    const maxWidth = view.scale * .24;
    const aspect = sprite.naturalWidth / sprite.naturalHeight;
    const drawWidth = Math.min(maxLength, maxWidth * aspect);
    const drawHeight = drawWidth / aspect;
    const parkingSide = ["home", "origin"].includes(position.phase) ? journey.trafficRules?.originParkingSide ?? "right" : journey.trafficRules?.parkingSide ?? "right";
    const side = stopped ? parkingSide : journey.trafficRules?.side ?? "right";
    const lane = laneVector(from, to, side, stopped ? .46 : laneOffset);
    const worldX = cx + lane.x;
    const worldY = cy + lane.y;
    const screenX = view.x + worldX * view.scale;
    const screenY = view.y + worldY * view.scale;
    if (position.parkedHome && position.cleanupEligible && canUnloadParkedCar(screenX, screenY)) {
      journey.readyForCleanup = true;
      return;
    }
    context.save();
    context.translate(screenX, screenY);
    if (!horizontal) context.rotate(to.y < from.y ? -Math.PI / 2 : Math.PI / 2);
    context.drawImage(sprite, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
    context.restore();
  }

  function routePosition(journey, response = null) {
    const route = journey.route ?? [];
    const travelSegments = route.length - 1;
    if (travelSegments <= 0) return null;
    if (response) {
      const progress = Math.min(.995, Math.max(0, (state.world.day - response.dispatchedDay) / Math.max(.001, response.arrivalDay - response.dispatchedDay)));
      const exact = progress * travelSegments;
      const index = Math.min(route.length - 2, Math.floor(exact));
      return { from: route[index], to: route[index + 1], local: exact % 1, stopped: false };
    }
    return journeyPosition(journey);
  }

  function canUnloadParkedCar(screenX, screenY) {
    const marginX = canvas.width * .1;
    const marginY = canvas.height * .1;
    return screenX < marginX
      || screenX > canvas.width - marginX
      || screenY < marginY
      || screenY > canvas.height - marginY;
  }

  function laneVector(from, to, side, amount) {
    const dx = Math.sign(to.x - from.x);
    const dy = Math.sign(to.y - from.y);
    const right = side === "left" ? -1 : 1;
    return { x: -dy * amount * right, y: dx * amount * right };
  }

  function advanceTraffic(seconds) {
    advanceJourneys(state.world.traffic?.journeys ?? [], seconds);
  }


  function drawGrid(view, width, height) {
    if (view.scale < 9) return;
    context.strokeStyle = "rgba(39,48,43,.09)";
    context.lineWidth = Math.max(1, camera.zoom * 0.45);
    for (let x = 0; x <= width; x += 1) {
      context.beginPath();
      context.moveTo(view.x + x * view.scale, view.y);
      context.lineTo(view.x + x * view.scale, view.y + height * view.scale);
      context.stroke();
    }
    for (let y = 0; y <= height; y += 1) {
      context.beginPath();
      context.moveTo(view.x, view.y + y * view.scale);
      context.lineTo(view.x + width * view.scale, view.y + y * view.scale);
      context.stroke();
    }
  }

  function drawSelection(view, world) {
    const drawBox = (tile, color, lineWidth, inset) => {
      if (!tile) return;
      context.strokeStyle = color;
      context.lineWidth = lineWidth;
      context.strokeRect(view.x + tile.x * view.scale + inset, view.y + tile.y * view.scale + inset, view.scale - inset * 2, view.scale - inset * 2);
    };
    drawBox(world.selectedTile, "#ffffff", 3, 2);
    drawBox(world.selectedTile, "#08735b", 1.5, 4);
    drawBox(world.hoveredTile, "rgba(255,255,255,.8)", 2, 3);
  }

  function drawDragPreview(view, world) {
    if (!world.dragPreview?.length) return;
    const color = {
      road: "rgba(66, 75, 84, .78)",
      residential: "rgba(114, 202, 86, .72)",
      residentialLow: "rgba(114, 202, 86, .72)",
      residentialHigh: "rgba(58, 157, 88, .78)",
      commercial: "rgba(255, 208, 58, .72)",
      industrial: "rgba(220, 112, 104, .72)",
      powerLine: "rgba(242, 207, 74, .78)",
      undergroundCable: "rgba(231, 193, 66, .78)",
      pipe: "rgba(82, 201, 223, .78)",
      bulldoze: "rgba(207, 49, 39, .55)",
      bulldozePower: "rgba(207, 49, 39, .55)",
      bulldozePipe: "rgba(207, 49, 39, .55)",
    }[world.selectedTool] ?? "rgba(255,255,255,.5)";
    context.fillStyle = color;
    for (const tile of world.dragPreview) {
      context.fillRect(view.x + tile.x * view.scale + 2, view.y + tile.y * view.scale + 2, view.scale - 4, view.scale - 4);
    }
  }

  function pointerInCanvas(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * (canvas.width / rect.width),
      y: (event.clientY - rect.top) * (canvas.height / rect.height),
    };
  }

  function eventToTile(event) {
    const point = pointerInCanvas(event);
    const view = getView();
    return {
      x: Math.floor((point.x - view.x) / view.scale),
      y: Math.floor((point.y - view.y) / view.scale),
    };
  }

  function zoomBy(factor, event = null) {
    const oldView = getView();
    const anchor = event ? pointerInCanvas(event) : { x: canvas.width / 2, y: canvas.height / 2 };
    const worldX = (anchor.x - oldView.x) / oldView.scale;
    const worldY = (anchor.y - oldView.y) / oldView.scale;
    camera.zoom = clamp(camera.zoom * factor, minimumZoom(), 4.5);
    const nextView = getView();
    camera.panX += anchor.x - (nextView.x + worldX * nextView.scale);
    camera.panY += anchor.y - (nextView.y + worldY * nextView.scale);
    clampPan();
    render();
    return camera.zoom;
  }

  function beginPan(event) {
    const point = pointerInCanvas(event);
    camera.dragging = true;
    camera.moved = false;
    camera.lastX = point.x;
    camera.lastY = point.y;
    camera.startX = point.x;
    camera.startY = point.y;
    camera.startPanX = camera.panX;
    camera.startPanY = camera.panY;
    canvas.classList.add("dragging");
  }

  function panTo(event) {
    if (!camera.dragging) return false;
    const point = pointerInCanvas(event);
    const dx = point.x - camera.startX;
    const dy = point.y - camera.startY;
    if (Math.hypot(dx, dy) > 12) camera.moved = true;
    if (camera.moved) {
      camera.panX = camera.startPanX + dx;
      camera.panY = camera.startPanY + dy;
    }
    camera.lastX = point.x;
    camera.lastY = point.y;
    clampPan();
    render();
    return true;
  }

  function endPan() {
    camera.dragging = false;
    canvas.classList.remove("dragging");
    return camera.moved;
  }

  function clampPan() {
    const view = getView();
    const map = state.world.map;
    const mapWidth = map.width * view.scale;
    const mapHeight = map.height * view.scale;
    const baseX = (canvas.width - mapWidth) / 2;
    const baseY = (canvas.height - mapHeight) / 2;
    // The world boundary, not the current town boundary, controls panning.
    // Players can inspect unowned generated terrain, but no more than half of
    // the camera may sit beyond the generated world edge.
    const marginX = canvas.width * .5;
    const marginY = canvas.height * .5;
    const minX = canvas.width - marginX - (baseX + map.width * view.scale);
    const maxX = marginX - baseX;
    const minY = canvas.height - marginY - (baseY + map.height * view.scale);
    const maxY = marginY - baseY;
    camera.panX = clamp(camera.panX, minX, maxX);
    camera.panY = clamp(camera.panY, minY, maxY);
  }

  function minimumZoom() {
    const map = state.world.map;
    const bounds = map.ownedBounds;
    const base = Math.min(canvas.width / map.width, canvas.height / map.height);
    const needed = Math.min(
      canvas.width / Math.max(1, bounds.maxX - bounds.minX + 7),
      canvas.height / Math.max(1, bounds.maxY - bounds.minY + 7),
    );
    return Math.max(.75, needed / Math.max(1, base));
  }

  function resetView() {
    camera.zoom = 2.15;
    camera.panX = 0;
    camera.panY = 0;
    render();
  }

  return { render, advanceTraffic, eventToTile, zoomBy, resetView, beginPan, panTo, endPan, getZoom: () => camera.zoom };
}
