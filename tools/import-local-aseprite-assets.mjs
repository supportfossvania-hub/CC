import { createHash } from "node:crypto";
import { copyFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { basename, extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const DEFAULT_INPUT_DIR = join(process.env.HOME ?? "", "Downloads");
const DEFAULT_OUTPUT_DIR = join(ROOT, "assets", "source", "aseprite", "local-downloads");
const EXTENSIONS = new Set([".aseprite", ".ase"]);

const inputDir = process.env.ASEPRITE_IMPORT_DIR ?? DEFAULT_INPUT_DIR;
const outputDir = process.env.ASEPRITE_OUTPUT_DIR ?? DEFAULT_OUTPUT_DIR;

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
      const path = join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "node_modules" && entry.name !== ".git") await visit(path);
      } else if (predicate(path)) {
        found.push(path);
      }
    }
  }
  await visit(dir);
  return found;
}

async function hashFile(path) {
  const data = await readFile(path);
  return createHash("sha256").update(data).digest("hex");
}

function isAseprite(path) {
  return EXTENSIONS.has(extname(path).toLowerCase());
}

function safeName(name) {
  return basename(name).replace(/[^a-zA-Z0-9._ -]+/g, "-");
}

async function existingHashIndex() {
  const files = await walk(join(ROOT, "assets", "source", "aseprite"), isAseprite);
  const byHash = new Map();
  for (const file of files) {
    const hash = await hashFile(file);
    const list = byHash.get(hash) ?? [];
    list.push(relative(ROOT, file));
    byHash.set(hash, list);
  }
  return byHash;
}

async function main() {
  await mkdir(outputDir, { recursive: true });
  const byHash = await existingHashIndex();
  const inputs = await walk(inputDir, isAseprite);
  const manifest = {
    inputDir,
    outputDir: relative(ROOT, outputDir),
    importedAt: new Date().toISOString(),
    imported: [],
    skippedDuplicates: [],
  };

  for (const source of inputs) {
    const hash = await hashFile(source);
    const existing = byHash.get(hash);
    if (existing?.length) {
      manifest.skippedDuplicates.push({
        source,
        hash,
        matches: existing,
      });
      continue;
    }

    const destination = join(outputDir, safeName(source));
    await copyFile(source, destination);
    const installedPath = relative(ROOT, destination);
    byHash.set(hash, [installedPath]);
    manifest.imported.push({
      source,
      installedPath,
      hash,
    });
  }

  const manifestPath = join(outputDir, "local-aseprite-import-manifest.json");
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Checked ${inputs.length} local Aseprite file(s).`);
  console.log(`Imported ${manifest.imported.length} missing file(s).`);
  console.log(`Skipped ${manifest.skippedDuplicates.length} duplicate file(s) by SHA-256.`);
  console.log(`Manifest: ${relative(ROOT, manifestPath)}`);
}

main().catch(error => {
  console.error(error.stack ?? error.message);
  process.exit(1);
});
