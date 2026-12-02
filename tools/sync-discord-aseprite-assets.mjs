import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, extname, join, relative } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const DISCORD_API = "https://discord.com/api/v10";
const DEFAULT_GUILD_ID = "1544142062893404180";
const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const DEFAULT_OUTPUT_DIR = join(ROOT, "assets", "source", "aseprite");
const ASSET_EXTENSIONS = new Set([".aseprite", ".ase"]);
const MESSAGE_PAGE_SIZE = 100;

const token = process.env.DISCORD_BOT_TOKEN;
const guildId = process.env.DISCORD_GUILD_ID ?? DEFAULT_GUILD_ID;
const outputDir = process.env.DISCORD_ASEPRITE_DIR ?? DEFAULT_OUTPUT_DIR;
const downloadAll = process.env.DISCORD_ASEPRITE_DOWNLOAD_ALL === "1";
const allowedAuthorIds = new Set((process.env.DISCORD_ASEPRITE_AUTHOR_IDS ?? "")
  .split(",")
  .map((id) => id.trim())
  .filter(Boolean));

if (!token) {
  console.error("Missing DISCORD_BOT_TOKEN.");
  console.error("Use a bot token for a bot that is in Civic Consequences with View Channel and Read Message History.");
  process.exit(1);
}

function apiHeaders() {
  return {
    Authorization: `Bot ${token}`,
    "User-Agent": "CivicConsequencesAssetSync/1.0",
  };
}

async function discordFetch(path) {
  const response = await fetch(`${DISCORD_API}${path}`, { headers: apiHeaders() });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`Discord API ${response.status} ${response.statusText} for ${path}: ${body.slice(0, 300)}`);
  }
  return response.json();
}

async function hashFile(path) {
  const data = await readFile(path);
  return createHash("sha256").update(data).digest("hex");
}

async function listFiles(startDir, extensions) {
  const { readdir } = await import("node:fs/promises");
  const found = [];
  async function walk(dir) {
    let entries = [];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (error) {
      if (error.code === "ENOENT") return;
      throw error;
    }
    for (const entry of entries) {
      if (entry.name === "node_modules" || entry.name === ".git") continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(path);
      } else if (extensions.has(extname(entry.name).toLowerCase())) {
        found.push(path);
      }
    }
  }
  await walk(startDir);
  return found;
}

async function buildExistingHashIndex() {
  const files = await listFiles(ROOT, ASSET_EXTENSIONS);
  const byHash = new Map();
  for (const file of files) {
    const hash = await hashFile(file);
    const paths = byHash.get(hash) ?? [];
    paths.push(relative(ROOT, file));
    byHash.set(hash, paths);
  }
  return byHash;
}

function safeName(name) {
  return basename(name).replace(/[^a-zA-Z0-9._-]+/g, "-");
}

function attachmentLooksRelevant(attachment) {
  return ASSET_EXTENSIONS.has(extname(attachment.filename ?? "").toLowerCase());
}

function channelCanHaveMessages(channel) {
  return [0, 5, 10, 11, 12, 15, 16].includes(channel.type);
}

async function getAllChannels() {
  const channels = await discordFetch(`/guilds/${guildId}/channels`);
  return channels.filter(channelCanHaveMessages).sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
}

async function getMessages(channelId) {
  const messages = [];
  let before = "";
  while (true) {
    const query = new URLSearchParams({ limit: String(MESSAGE_PAGE_SIZE) });
    if (before) query.set("before", before);
    const page = await discordFetch(`/channels/${channelId}/messages?${query}`);
    if (!page.length) break;
    messages.push(...page);
    before = page[page.length - 1].id;
    if (page.length < MESSAGE_PAGE_SIZE) break;
  }
  return messages;
}

async function downloadAttachment(attachment, destination) {
  const response = await fetch(attachment.url, { headers: apiHeaders() });
  if (!response.ok || !response.body) {
    throw new Error(`Download failed for ${attachment.filename}: ${response.status} ${response.statusText}`);
  }
  const tempPath = `${destination}.download`;
  await pipeline(response.body, createWriteStream(tempPath));
  await rename(tempPath, destination);
}

function destinationFor(channel, message, attachment) {
  const prefix = `${channel.name}-${message.id}-${attachment.id}`;
  return join(outputDir, `${safeName(prefix)}-${safeName(attachment.filename)}`);
}

async function main() {
  await mkdir(outputDir, { recursive: true });
  const existingByHash = await buildExistingHashIndex();
  const channels = await getAllChannels();
  const manifest = {
    guildId,
    outputDir: relative(ROOT, outputDir),
    scannedAt: new Date().toISOString(),
    channelsScanned: [],
    downloaded: [],
    skippedDuplicates: [],
    duplicateDownloads: [],
    errors: [],
  };

  for (const channel of channels) {
    const channelRecord = { id: channel.id, name: channel.name, attachmentCandidates: 0 };
    manifest.channelsScanned.push(channelRecord);
    let messages = [];
    try {
      messages = await getMessages(channel.id);
    } catch (error) {
      manifest.errors.push({ channel: channel.name, channelId: channel.id, error: error.message });
      continue;
    }

    for (const message of messages) {
      for (const attachment of message.attachments ?? []) {
        if (!attachmentLooksRelevant(attachment)) continue;
        if (allowedAuthorIds.size && !allowedAuthorIds.has(message.author?.id)) continue;
        channelRecord.attachmentCandidates += 1;
        const destination = destinationFor(channel, message, attachment);
        try {
          await downloadAttachment(attachment, destination);
          const hash = await hashFile(destination);
          const duplicatePaths = existingByHash.get(hash);
          if (duplicatePaths?.length && !downloadAll) {
            await rm(destination);
            manifest.skippedDuplicates.push({
              filename: attachment.filename,
              channel: channel.name,
              messageId: message.id,
              authorId: message.author?.id,
              hash,
              matches: duplicatePaths,
            });
            continue;
          }
          if (duplicatePaths?.length) {
            manifest.duplicateDownloads.push({
              filename: attachment.filename,
              savedAs: relative(ROOT, destination),
              channel: channel.name,
              messageId: message.id,
              authorId: message.author?.id,
              hash,
              matches: duplicatePaths,
            });
          }
          existingByHash.set(hash, [relative(ROOT, destination)]);
          manifest.downloaded.push({
            filename: attachment.filename,
            savedAs: relative(ROOT, destination),
            channel: channel.name,
            messageId: message.id,
            authorId: message.author?.id,
            hash,
          });
        } catch (error) {
          manifest.errors.push({
            channel: channel.name,
            messageId: message.id,
            filename: attachment.filename,
            error: error.message,
          });
        }
      }
    }
  }

  const manifestPath = join(outputDir, "discord-aseprite-sync-manifest.json");
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Scanned ${manifest.channelsScanned.length} channels.`);
  console.log(`Downloaded ${manifest.downloaded.length} new Aseprite file(s).`);
  if (downloadAll) {
    console.log(`Downloaded ${manifest.duplicateDownloads.length} duplicate Aseprite file(s) for staged art verification.`);
  }
  console.log(`Skipped ${manifest.skippedDuplicates.length} duplicate Aseprite file(s) by SHA-256.`);
  console.log(`Manifest: ${relative(ROOT, manifestPath)}`);
  if (manifest.errors.length) {
    console.log(`Errors: ${manifest.errors.length}. See manifest for details.`);
  }
}

main().catch(error => {
  console.error(error.message);
  process.exit(1);
});
