import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";

const require = createRequire(import.meta.url);
const Aseprite = require("ase-parser");

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const DOWNLOADS_DIR = join(ROOT, "downloads", "aseprite-discord");
const PREVIEW_DIR = join(ROOT, "downloads", "aseprite-previews");
const INSTALLED_SOURCE_DIR = join(ROOT, "assets", "source", "aseprite", "verified-discord");
const INSTALLED_PREVIEW_DIR = join(ROOT, "assets", "source", "aseprite", "verified-previews");
const DEFAULT_INPUT_DIRS = [
  join(process.env.HOME ?? "", "Downloads"),
  join(ROOT, "assets", "source", "aseprite", "artwork"),
];
const INPUT_DIRS = (process.env.ASEPRITE_STAGE_INPUT_DIRS ?? DEFAULT_INPUT_DIRS.join(":"))
  .split(":")
  .filter(Boolean);
const ASEPRITE_EXTENSIONS = new Set([".aseprite", ".ase"]);
const PNG_EXTENSION = ".png";

function isAseprite(path) {
  return ASEPRITE_EXTENSIONS.has(extname(path).toLowerCase());
}

function isPng(path) {
  return extname(path).toLowerCase() === PNG_EXTENSION;
}

function safeName(name) {
  return basename(name).replace(/[^a-zA-Z0-9._ -]+/g, "-");
}

async function walk(dir, predicate) {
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
      if (entry.name === "node_modules" || entry.name === ".git") continue;
      const path = join(current, entry.name);
      if (entry.isDirectory()) {
        await visit(path);
      } else if (predicate(path)) {
        found.push(path);
      }
    }
  }
  await visit(dir);
  return found;
}

async function hashFile(path) {
  return createHash("sha256").update(await readFile(path)).digest("hex");
}

function hashPixels(width, height, data) {
  return createHash("sha256")
    .update(String(width))
    .update(":")
    .update(String(height))
    .update(":")
    .update(data)
    .digest("hex");
}

async function buildSourceHashIndex() {
  const files = await walk(join(ROOT, "assets", "source", "aseprite"), isAseprite);
  const byHash = new Map();
  for (const file of files) {
    const hash = await hashFile(file);
    const matches = byHash.get(hash) ?? [];
    matches.push(relative(ROOT, file));
    byHash.set(hash, matches);
  }
  return byHash;
}

async function buildPngPixelHashIndex() {
  const files = await walk(join(ROOT, "assets"), isPng);
  const byHash = new Map();
  for (const file of files) {
    try {
      const png = PNG.sync.read(await readFile(file));
      const hash = hashPixels(png.width, png.height, png.data);
      const matches = byHash.get(hash) ?? [];
      matches.push(relative(ROOT, file));
      byHash.set(hash, matches);
    } catch {
      // Ignore non-standard PNGs rather than blocking asset import.
    }
  }
  return byHash;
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

async function renderAsepritePreview(sourcePath, destinationPath) {
  const buffer = await readFile(sourcePath);
  const ase = new Aseprite(buffer, basename(sourcePath));
  ase.parse();
  const png = new PNG({ width: ase.width, height: ase.height });
  const frame = ase.frames[0];
  const cels = [...(frame?.cels ?? [])].sort((a, b) => {
    const orderA = a.layerIndex + a.zIndex;
    const orderB = b.layerIndex + b.zIndex;
    return orderA - orderB || a.zIndex - b.zIndex;
  });

  for (const cel of cels) {
    if (!cel.rawCelData || !cel.w || !cel.h) continue;
    const layer = ase.layers[cel.layerIndex];
    if (layer?.flags && layer.flags.visible === false) continue;
    for (let y = 0; y < cel.h; y += 1) {
      const targetY = cel.ypos + y;
      if (targetY < 0 || targetY >= ase.height) continue;
      for (let x = 0; x < cel.w; x += 1) {
        const targetX = cel.xpos + x;
        if (targetX < 0 || targetX >= ase.width) continue;
        const sourceOffset = (y * cel.w + x) * 4;
        const targetOffset = (targetY * ase.width + targetX) * 4;
        blendPixel(png.data, targetOffset, cel.rawCelData, sourceOffset, cel.opacity ?? 255);
      }
    }
  }

  await writeFile(destinationPath, PNG.sync.write(png));
  return {
    width: ase.width,
    height: ase.height,
    frames: ase.numFrames,
    pixelHash: hashPixels(png.width, png.height, png.data),
  };
}

async function uniqueDestination(dir, name) {
  const parsed = safeName(name);
  const extension = extname(parsed);
  const stem = parsed.slice(0, parsed.length - extension.length);
  let candidate = join(dir, parsed);
  let index = 2;
  while (true) {
    try {
      await readFile(candidate);
      candidate = join(dir, `${stem}-${index}${extension}`);
      index += 1;
    } catch (error) {
      if (error.code === "ENOENT") return candidate;
      throw error;
    }
  }
}

async function main() {
  await mkdir(DOWNLOADS_DIR, { recursive: true });
  await mkdir(PREVIEW_DIR, { recursive: true });
  await mkdir(INSTALLED_SOURCE_DIR, { recursive: true });
  await mkdir(INSTALLED_PREVIEW_DIR, { recursive: true });

  const existingSourceHashes = await buildSourceHashIndex();
  const existingPngHashes = await buildPngPixelHashIndex();
  const stagedHashes = new Map();
  const manifest = {
    inputDirs: INPUT_DIRS,
    stagingDir: relative(ROOT, DOWNLOADS_DIR),
    previewDir: relative(ROOT, PREVIEW_DIR),
    installedSourceDir: relative(ROOT, INSTALLED_SOURCE_DIR),
    installedPreviewDir: relative(ROOT, INSTALLED_PREVIEW_DIR),
    generatedAt: new Date().toISOString(),
    checked: [],
    installed: [],
    deletedDuplicates: [],
    previewErrors: [],
  };

  const candidates = [];
  for (const inputDir of INPUT_DIRS) {
    candidates.push(...await walk(inputDir, isAseprite));
  }

  for (const source of candidates.sort()) {
    const sourceHash = await hashFile(source);
    const existingSourceMatches = existingSourceHashes.get(sourceHash) ?? [];
    const stagedMatches = stagedHashes.get(sourceHash) ?? [];
    const sourceIsAlreadyStaged = resolve(source).startsWith(`${resolve(DOWNLOADS_DIR)}/`);
    const stagedPath = sourceIsAlreadyStaged ? source : await uniqueDestination(DOWNLOADS_DIR, safeName(source));
    if (!sourceIsAlreadyStaged) {
      await copyFile(source, stagedPath);
    }
    stagedHashes.set(sourceHash, [...stagedMatches, relative(ROOT, stagedPath)]);

    const previewPath = join(PREVIEW_DIR, `${basename(stagedPath, extname(stagedPath))}.png`);
    let preview = null;
    let existingPreviewMatches = [];
    try {
      preview = await renderAsepritePreview(stagedPath, previewPath);
      existingPreviewMatches = existingPngHashes.get(preview.pixelHash) ?? [];
    } catch (error) {
      manifest.previewErrors.push({
        stagedPath: relative(ROOT, stagedPath),
        source,
        error: error.message,
      });
    }

    manifest.checked.push({
      source,
      stagedPath: relative(ROOT, stagedPath),
      sourceHash,
      existingSourceMatches,
      existingPreviewMatches,
      preview,
    });

    if (existingSourceMatches.length || existingPreviewMatches.length || stagedMatches.length) {
      await rm(stagedPath, { force: true });
      if (preview) await rm(previewPath, { force: true });
      manifest.deletedDuplicates.push({
        source,
        sourceHash,
        duplicateReasons: [
          ...(existingPreviewMatches.length ? ["preview-pixel-hash"] : []),
          ...(existingSourceMatches.length ? ["source-hash"] : []),
          ...(stagedMatches.length ? ["same-run-source-hash"] : []),
        ],
        existingSourceMatches,
        existingPreviewMatches,
        stagedMatches,
      });
      continue;
    }

    const installedSource = await uniqueDestination(INSTALLED_SOURCE_DIR, basename(stagedPath));
    await copyFile(stagedPath, installedSource);
    let installedPreview = null;
    if (preview) {
      installedPreview = await uniqueDestination(INSTALLED_PREVIEW_DIR, basename(previewPath));
      await copyFile(previewPath, installedPreview);
      existingPngHashes.set(preview.pixelHash, [relative(ROOT, installedPreview)]);
    }
    existingSourceHashes.set(sourceHash, [relative(ROOT, installedSource)]);
    manifest.installed.push({
      source,
      sourceHash,
      installedSource: relative(ROOT, installedSource),
      installedPreview: installedPreview ? relative(ROOT, installedPreview) : null,
      preview,
    });
  }

  const manifestPath = join(DOWNLOADS_DIR, "staged-aseprite-verification-manifest.json");
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Checked ${manifest.checked.length} Aseprite candidate(s).`);
  console.log(`Generated ${manifest.checked.length - manifest.previewErrors.length} PNG preview(s).`);
  console.log(`Installed ${manifest.installed.length} missing file(s).`);
  console.log(`Deleted ${manifest.deletedDuplicates.length} duplicate staged file(s).`);
  console.log(`Manifest: ${relative(ROOT, manifestPath)}`);
  if (manifest.previewErrors.length) {
    console.log(`Preview errors: ${manifest.previewErrors.length}. See manifest.`);
  }
}

main().catch(error => {
  console.error(error.stack ?? error.message);
  process.exit(1);
});
