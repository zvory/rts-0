import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MediaStore } from "../scripts/interact/media_store.ts";
import { pin, sweep } from "../scripts/interact/media_retention.ts";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rts-media-retention-"));
const root = path.join(tmp, `rts-interact-media-${process.getuid?.() ?? "local"}`);
const store = new MediaStore(root);
const now = Date.now();
const hour = 3600_000;
const outside = path.join(tmp, "private");
const provenance = { kind: "interactFixedCapture", media: { losslessPath: outside } };
async function fixture(name, age) {
  const video = path.join(tmp, name + ".mp4");
  const manifest = path.join(tmp, name + ".json");
  fs.writeFileSync(video, "clip");
  fs.writeFileSync(manifest, JSON.stringify(provenance));
  const item = await store.register(video, manifest, outside);
  const id = item.artifactId, dir = path.join(root, id);
  const date = new Date(now - age * hour);
  item.createdAt = date.toISOString();
  fs.writeFileSync(path.join(dir, "artifact.json"), JSON.stringify(item));
  for (const file of fs.readdirSync(dir)) fs.utimesSync(path.join(dir, file), date, date);
  fs.utimesSync(dir, date, date);
  return { id, item, dir, source: path.join(dir, "source.mkv") };
}

function cli(...args) {
  return spawnSync(process.execPath, ["scripts/interact/media_retention.ts", ...args], {
    encoding: "utf8", env: { ...process.env, TMPDIR: tmp, TEMP: tmp, TMP: tmp },
  });
}

try {
  fs.writeFileSync(outside, "source");
  const old = await fixture("old", 15 * 24);
  const expired = await fixture("expired", 48);
  const pressure = await fixture("pressure", 26);
  const recent = await fixture("recent", 23);
  const active = await fixture("active", 72);
  const pinned = await fixture("pinned", 400);
  const unknown = await fixture("unknown", 400);
  const unsafe = await fixture("unsafe", 400);
  const link = path.join(root, "media_" + "f".repeat(32));
  fs.symlinkSync(old.dir, link);
  fs.unlinkSync(unsafe.source);
  fs.symlinkSync(outside, unsafe.source);
  fs.writeFileSync(path.join(unknown.dir, "keep"), "keep");
  assert.throws(() => pin(root, "../outside", true));
  assert.throws(() => pin(root, link, true));
  assert.throws(() => pin(root, unsafe.id, true));
  assert.equal(JSON.parse(cli("--pin", pinned.id).stdout).pinned, true);
  store.read(active.id);
  const dry = JSON.parse(cli().stdout);
  assert.equal(dry.apply, false);
  assert.equal(dry.skipped.invalid, 3);
  assert.equal(dry.skipped.active, 1);
  assert.equal(dry.skipped.pinned, 1);
  assert.deepEqual(dry.actions.map(a => a.id), [old.id, expired.id]);
  assert.notEqual(cli("--apply", "--since", "broken").status, 0);
  assert.notEqual(cli("--apply", "--dry-run").status, 0);
  const historic = JSON.parse(cli("--apply", "--since", new Date(now).toISOString()).stdout);
  assert.equal(historic.actions.length, 0);
  assert.ok(fs.existsSync(old.dir) && fs.existsSync(expired.source));
  const lock = path.join(root, `.retiring-${expired.id}`);
  fs.mkdirSync(lock);
  assert.throws(() => pin(root, expired.id, true));
  const busy = sweep(root, { apply: true, now });
  assert.equal(busy.skipped.changedOrBusy, 1);
  assert.equal(fs.existsSync(old.dir), false);
  assert.equal(fs.existsSync(expired.source), true);
  fs.rmdirSync(lock);

  const result = sweep(root, { apply: true, now, budget: 0 });
  assert.deepEqual(result.actions.map(a => [a.id, a.reason]), [[expired.id, "age"], [pressure.id, "budget"]]);
  assert.equal(result.remainingBytes, 28);
  assert.equal(fs.existsSync(expired.source), false);
  const item = store.read(expired.id);
  assert.equal(item.lossless, false);
  assert.deepEqual(item.provenance, provenance);
  assert.equal(fs.readFileSync(store.file(item), "utf8"), "clip");
  assert.throws(() => store.file(expired.item, true), err => err.code === "losslessSourceRequired");
  for (const { source } of [unknown, unsafe, pinned, active, recent]) assert.equal(fs.readFileSync(source, "utf8"), "source");
  assert.equal(JSON.parse(cli("--unpin", pinned.id).stdout).pinned, false);
  assert.equal(sweep(root, { apply: true, now }).actions.length, 0);
  assert.ok(sweep(root, { now: now + 2 * hour }).actions.some(a => a.id === pinned.id));
  console.log("Interact retention passed for age, budget, pinning, source expiry, activity and unsafe records.");
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
