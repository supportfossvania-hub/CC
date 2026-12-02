import { createRequire } from "node:module";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";

const require = createRequire(import.meta.url);
const Aseprite = require("ase-parser");

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const inputDir = process.env.ASEPRITE_PREVIEW_INPUT_DIR ?? join(ROOT, "assets", "source", "aseprite", "discord-authors");
const outputDir = process.env.ASEPRITE_PREVIEW_OUTPUT_DIR ?? join(ROOT, "artifacts", "aseprite-previews");
const contactSheetPath = process.env.ASEPRITE_CONTACT_SHEET ?? join(outputDir, "contact-sheet.png");
const EXTENSIONS = new Set([".aseprite", ".ase"]);

async function walk(dir) {
  const found = [];
  async function visit(current) {
    let entries = [];
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch (error) {
      if (error.code === "ENOENT") return;
      throw error;
    }
    for (const entry of entries) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) {
        await visit(path);
      } else if (EXTENSIONS.has(extname(entry.name).toLowerCase())) {
        found.push(path);
      }
    }
  }
  await visit(dir);
  return found.sort();
}

function blendPixel(dst, dstOffset, src, srcOffset, opacity = 255) {
  const srcAlpha = (src[srcOffset + 3] / 255) * (opacity / 255);
  if (srcAlpha <= 0) return;
  const dstAlpha = dst[dstOffset + 3] / 255;
  const outAlpha = srcAlpha + dstAlpha * (1 - srcAlpha);
  if (outAlpha <= 0) return;
  dst[dstOffset] = Math.round((src[srcOffset] * srcAlpha + dst[dstOffset] * dstAlpha * (1 - srcAlpha)) / outAlpha);
  dst[dstOffset + 1] = Math.round((src[srcOffset + 1] * srcAlpha + dst[dstOffset + 1] * dstAlpha * (1 - srcAlpha)) / outAlpha);
  dst[dstOffset + 2] = Math.round((src[srcOffset + 2] * srcAlpha + dst[dstOffset + 2] * dstAlpha * (1 - srcAlpha)) / outAlpha);
  dst[dstOffset + 3] = Math.round(outAlpha * 255);
}

async function render(sourcePath) {
  const ase = new Aseprite(await readFile(sourcePath), basename(sourcePath));
  ase.parse();
  const png = new PNG({ width: ase.width, height: ase.height });
  const cels = [...(ase.frames[0]?.cels ?? [])].sort((a, b) => {
    const orderA = a.layerIndex + a.zIndex;
    const orderB = b.layerIndex + b.zIndex;
    return orderA - orderB || a.zIndex - b.zIndex;
  });

  for (const cel of cels) {
    const layer = ase.layers[cel.layerIndex];
    if (!cel.rawCelData || layer?.flags?.visible === false) continue;
    for (let y = 0; y < cel.h; y += 1) {
      const targetY = cel.ypos + y;
      if (targetY < 0 || targetY >= ase.height) continue;
      for (let x = 0; x < cel.w; x += 1) {
        const targetX = cel.xpos + x;
        if (targetX < 0 || targetX >= ase.width) continue;
        blendPixel(
          png.data,
          (targetY * ase.width + targetX) * 4,
          cel.rawCelData,
          (y * cel.w + x) * 4,
          cel.opacity ?? 255,
        );
      }
    }
  }

  return png;
}

function drawChecker(png) {
  for (let y = 0; y < png.height; y += 1) {
    for (let x = 0; x < png.width; x += 1) {
      const offset = (y * png.width + x) * 4;
      const color = (Math.floor(x / 8) + Math.floor(y / 8)) % 2 ? 210 : 235;
      png.data[offset] = color;
      png.data[offset + 1] = color;
      png.data[offset + 2] = color;
      png.data[offset + 3] = 255;
    }
  }
}

function blit(source, target, left, top, scale) {
  for (let y = 0; y < source.height; y += 1) {
    for (let x = 0; x < source.width; x += 1) {
      const srcOffset = (y * source.width + x) * 4;
      if (source.data[srcOffset + 3] === 0) continue;
      for (let sy = 0; sy < scale; sy += 1) {
        for (let sx = 0; sx < scale; sx += 1) {
          const tx = left + x * scale + sx;
          const ty = top + y * scale + sy;
          if (tx < 0 || ty < 0 || tx >= target.width || ty >= target.height) continue;
          const dstOffset = (ty * target.width + tx) * 4;
          target.data[dstOffset] = source.data[srcOffset];
          target.data[dstOffset + 1] = source.data[srcOffset + 1];
          target.data[dstOffset + 2] = source.data[srcOffset + 2];
          target.data[dstOffset + 3] = source.data[srcOffset + 3];
        }
      }
    }
  }
}

async function main() {
  await mkdir(outputDir, { recursive: true });
  const files = await walk(inputDir);
  const rendered = [];
  for (const file of files) {
    const png = await render(file);
    const out = join(outputDir, `${basename(file, extname(file))}.png`);
    await writeFile(out, PNG.sync.write(png));
    rendered.push({ file, out, png });
  }

  const columns = 4;
  const cell = 180;
  const scale = 2;
  const rows = Math.max(1, Math.ceil(rendered.length / columns));
  const sheet = new PNG({ width: columns * cell, height: rows * cell });
  drawChecker(sheet);
  rendered.forEach(({ png }, index) => {
    const col = index % columns;
    const row = Math.floor(index / columns);
    const left = col * cell + Math.max(0, Math.floor((cell - png.width * scale) / 2));
    const top = row * cell + Math.max(0, Math.floor((cell - png.height * scale) / 2));
    blit(png, sheet, left, top, scale);
  });
  await writeFile(contactSheetPath, PNG.sync.write(sheet));
  console.log(`Rendered ${rendered.length} preview(s).`);
  console.log(`Contact sheet: ${contactSheetPath}`);
}

main().catch((error) => {
  console.error(error.stack ?? error.message);
  process.exit(1);
});
