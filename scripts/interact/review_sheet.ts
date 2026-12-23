import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MediaFinisher } from "./media_finish.ts";
import { mediaError } from "./media_inputs.ts";

/** Read a registered video locally. Only the small sheet is exposed for inspection. */
export async function reviewSheet(artifactId: string, options: { frames?: number[] } = {}): Promise<string> {
  const media = new MediaFinisher();
  const source = media.store.file(media.store.read(artifactId));
  const { frames: total } = await media.probe(source);
  const count = Math.min(total, 6);
  const requested = options.frames === undefined
    ? Array.from({ length: count }, (_, i) => Math.round(i * (total - 1) / Math.max(1, count - 1)))
    : options.frames;
  const frames = Array.isArray(requested) && requested.length <= 12 ? Array.from(requested) : [];
  if (!frames.length || frames.some((n, i) => !Number.isInteger(n) || n < 0 || n >= total || (i > 0 && n <= frames[i - 1]))) {
    throw mediaError("invalidInput", `Choose 1–12 strictly increasing frame indices from 0 to ${total - 1}.`);
  }

  const columns = frames.length === 4 ? 2 : Math.min(3, frames.length);
  const rows = Math.ceil(frames.length / columns);
  const filter = [
    `select='${frames.map(n => `eq(n,${n})`).join("+")}'`,
    "scale=320:240:force_original_aspect_ratio=decrease:force_divisible_by=2",
    "setsar=1",
    `tile=${columns}x${rows}:nb_frames=${frames.length}:padding=2`,
  ].join(",");
  const work = fs.mkdtempSync(path.resolve(os.tmpdir(), "rts-review-"));
  const sheet = path.join(work, "review.png");
  try {
    await media.run(media.ffmpeg, [
      "-hide_banner", "-loglevel", "error", "-nostdin", "-xerror", "-i", source,
      "-map", "0:v:0", "-vf", filter, "-frames:v", "1", "-update", "1", sheet,
    ], 30_000);
    if (!fs.existsSync(sheet) || !fs.statSync(sheet).size) {
      throw mediaError("mediaProcessingFailed", "No review sheet was produced.");
    }
    return sheet;
  } catch (error) {
    fs.rmSync(work, { recursive: true, force: true });
    throw error;
  }
}
