import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PNG } from "pngjs";
import { MediaFinisher } from "../scripts/interact/media_finish.ts";
import { reviewSheet } from "../scripts/interact/review_sheet.ts";

const media = new MediaFinisher();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rts-review-test-"));
const cleanup = [tmp];
async function render(name, count) {
  const file = path.join(tmp, name);
  const manifest = path.join(tmp, "manifest.json");
  fs.writeFileSync(manifest, "{}");
  await media.run(media.ffmpeg, [
    "-loglevel", "error", "-nostdin", "-f", "lavfi", "-i", "color=black:s=64x48:r=30",
    "-vf", "drawbox=color=white:t=fill:enable='eq(n,3)'", "-frames:v", String(count), file,
  ], 15_000);
  const { artifactId } = await media.store.register(file, manifest);
  cleanup.push(path.join(media.store.root, artifactId));
  return artifactId;
}
async function readSheet(id, frames) {
  const sheet = await reviewSheet(id, { frames });
  assert.ok(path.isAbsolute(sheet));
  cleanup.push(path.dirname(sheet));
  return PNG.sync.read(fs.readFileSync(sheet));
}
try {
  const id = await render("clip.mp4", 9);
  const sample = await readSheet(id);
  assert.deepEqual([sample.width, sample.height], [964, 482]);
  const selected = await readSheet(id, [1, 3, 6, 8]);
  assert.deepEqual([selected.width, selected.height], [642, 482]);
  const red = (x, y) => selected.data[(y * selected.width + x) * 4];
  assert.ok(red(160, 120) < 10 && red(482, 120) > 245 && red(160, 362) < 10 && red(482, 362) < 10);
  const single = await readSheet(await render("single.webm", 1));
  assert.deepEqual([single.width, single.height], [320, 240]);
  for (const frames of [[], [1, 1], [2, 0], [9], [-1], [0.5], ["0"], Array(2), Array(13).fill(1)]) {
    await assert.rejects(reviewSheet(id, { frames }), { code: "invalidInput" });
  }
  await assert.rejects(reviewSheet("../escape"), { code: "invalidInput" });
  console.log("Interact review sheet sampling, local MP4/WebM inspection and input bounds passed");
} finally {
  for (const dir of cleanup) fs.rmSync(dir, { recursive: true, force: true });
}
