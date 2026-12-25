// Standalone maintenance CLI. Only the fixed registry is in scope, never a
// worktree, published preview or a path supplied in an artifact's provenance.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { MEDIA_ID_RE } from "./media_inputs.ts";
import { MEDIA_STORE_ROOT, MAX_MEDIA_BYTES, type MediaArtifact } from "./media_store.ts";

const HOUR = 3600_000;
const BUDGET = 20 * 1024 ** 3;
const uid = process.getuid?.();

function checkDirectory(dir: string) {
  const stat = fs.lstatSync(dir);
  if (!stat.isDirectory() || (uid !== undefined && (stat.uid !== uid || stat.mode & 0o077))) {
    throw Error("Expected a private media directory owned by this user");
  }
  return stat;
}

function inspect(root: string, id: string) {
  if (!MEDIA_ID_RE.test(id)) throw Error("Invalid artifact ID");
  const dir = path.join(root, id);
  const stat = checkDirectory(dir);
  const files = new Set(fs.readdirSync(dir));
  let lastActivity = stat.mtimeMs;
  function regular(name: string) {
    if (!files.delete(name)) throw Error("Incomplete record");
    const file = fs.lstatSync(path.join(dir, name));
    if (!file.isFile() || file.nlink !== 1 || (uid !== undefined && file.uid !== uid)) throw Error("Unsafe file");
    lastActivity = Math.max(lastActivity, file.mtimeMs);
    return file.size;
  }
  const json = path.join(dir, "artifact.json");
  if (regular("artifact.json") > 4 * 1024 ** 2) throw Error("Invalid record length");
  const record: MediaArtifact = JSON.parse(fs.readFileSync(json, "utf8"));
  const created = Date.parse(record.createdAt);
  if (record.schemaVersion !== 1 || record.artifactId !== id || !["mp4", "webm"].includes(record.format)
      || typeof record.name !== "string" || !record.provenance || typeof record.provenance !== "object"
      || typeof record.lossless !== "boolean" || !Number.isFinite(created) || new Date(created).toISOString() !== record.createdAt) {
    throw Error("Invalid record");
  }
  const video = path.join(dir, `video.${record.format}`);
  const bytes = regular(path.basename(video));
  if (bytes < 1 || bytes > MAX_MEDIA_BYTES || bytes !== record.bytes) throw Error("Invalid video");
  // Historical captures may exceed today's 512 MiB encoder limit. No decoding.
  const sourceBytes = record.lossless ? regular("source.mkv") : 0;
  if (record.lossless && !sourceBytes) throw Error("Empty source");
  const pinned = files.has(".pinned");
  if (pinned && regular(".pinned") !== 0) throw Error("Unexpected pin contents");
  if (files.size) throw Error("Unknown contents");
  return { id, dir, json, video, record, created, pinned, bytes, sourceBytes, lastActivity, ino: stat.ino };
}
type Item = ReturnType<typeof inspect>;

// Serialize pin changes and cleanup. A crashed command leaves a visible lock
// which fails closed. Media readers touch the directory before checking it.
function exclusive<T>(root: string, id: string, run: () => T): T {
  if (!MEDIA_ID_RE.test(id)) throw Error("Invalid artifact ID");
  const lock = path.join(root, `.retiring-${id}`);
  fs.mkdirSync(lock, { mode: 0o700 });
  try { return run(); } finally { fs.rmdirSync(lock); }
}

export function pin(root: string, id: string, pinned: boolean) {
  checkDirectory(root);
  return exclusive(root, id, () => {
    const item = inspect(root, id);
    const marker = path.join(item.dir, ".pinned");
    if (item.pinned !== pinned) {
      if (pinned) fs.writeFileSync(marker, "", { flag: "wx", mode: 0o600 });
      else fs.unlinkSync(marker);
    }
    return { id, pinned };
  });
}

function expire(root: string, before: Item, whole: boolean) {
  exclusive(root, before.id, () => {
    const item = inspect(root, before.id);
    if (item.pinned || item.ino !== before.ino || item.lastActivity !== before.lastActivity
        || item.created !== before.created || item.sourceBytes !== before.sourceBytes
        || item.bytes !== before.bytes) throw Error("Artifact changed");
    if (whole) {
      fs.unlinkSync(item.video);
      fs.unlinkSync(item.json);
    } else {
      // Publish the updated record first so even older worktrees can still
      // inspect, republish and export the video after source expiration.
      const tmp = path.join(item.dir, ".metadata-new");
      fs.writeFileSync(tmp, JSON.stringify({ ...item.record, lossless: false }), { flag: "wx", mode: 0o600 });
      fs.renameSync(tmp, item.json);
    }
    if (item.sourceBytes) fs.unlinkSync(path.join(item.dir, "source.mkv"));
    if (whole) fs.rmdirSync(item.dir);
  });
}

export function sweep(root: string, { now = Date.now(), apply = false, since = 0, budget = BUDGET } = {}) {
  const items: Item[] = [];
  const actions: { id: string; action: string; reason: string; bytes: number }[] = [];
  const skipped = { invalid: 0, historical: 0, pinned: 0, active: 0, changedOrBusy: 0 };
  let bytes = 0;
  if (fs.existsSync(root)) {
    checkDirectory(root);
    for (const id of fs.readdirSync(root).filter(id => MEDIA_ID_RE.test(id))) {
      let item;
      try { item = inspect(root, id); } catch { skipped.invalid++; continue; }
      if (item.created < since) { skipped.historical++; continue; }
      if (item.pinned) { skipped.pinned++; continue; }
      bytes += item.bytes + item.sourceBytes;
      if (now - item.lastActivity < HOUR) { skipped.active++; continue; }
      items.push(item);
    }
  }
  const initialBytes = bytes;
  for (const item of items.sort((a,b) => a.created - b.created)) {
    const age = now - item.created;
    const whole = age >= 14 * 24 * HOUR;
    if (!whole && (!item.sourceBytes || age < 24 * HOUR || (age < 48 * HOUR && bytes <= budget))) continue;
    if (apply) {
      try { expire(root, item, whole); } catch { skipped.changedOrBusy++; continue; }
    }
    const removed = item.sourceBytes + (whole ? item.bytes : 0);
    bytes -= removed;
    actions.push({ id: item.id, action: whole ? "expire-artifact" : "expire-source",
      reason: whole || age >= 48 * HOUR ? "age" : "budget", bytes: removed });
  }
  return { apply, initialBytes, remainingBytes: bytes, budget, skipped, actions };
}

function main(args: string[]) {
  if (args.length === 2 && ["--pin", "--unpin"].includes(args[0])) {
    return pin(MEDIA_STORE_ROOT, args[1], args[0] === "--pin");
  }
  const apply = args[0] === "--apply";
  if (apply || args[0] === "--dry-run") args.shift();
  let since = 0;
  if (args.length) {
    since = Date.parse(args[1]);
    const utc = Number.isFinite(since) ? new Date(since).toISOString() : "";
    if (args.length !== 2 || args[0] !== "--since" ||
        !utc || (args[1] !== utc && args[1] !== utc.replace(".000Z", "Z"))) {
      throw Error("Expected [--dry-run|--apply] [--since ISO-UTC] or --pin|--unpin media_ID");
    }
  }
  return sweep(MEDIA_STORE_ROOT, { apply, since });
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  console.log(JSON.stringify(main(process.argv.slice(2))));
}
