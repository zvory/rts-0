// Recreate the matched 14-second unit readability review from the bundled Lab checkpoints.
import { withLab } from "./interact/review.ts";

const variant = process.argv[2] ?? "both";
if (!["day", "night", "both"].includes(variant) || process.argv.length > 3) {
  throw new Error("Usage: node scripts/battle-showcase.mjs [day|night|both]");
}

const viewport = { width: 496, height: 296, deviceScaleFactor: 2 };
const snapshot = {
  version: 1, focus: { x: 1664, y: 1004 }, framingScale: 0.47, boundsPolicy: "mapOverscroll",
};
for (const light of variant === "both" ? ["day", "night"] : [variant]) {
  const scenario = `battle-showcase-${light}`;
  await withLab(async lab => {
    // The room can advance while the client loads. Rewind to the saved opening.
    await lab.call("time", { control: { action: "seek", tick: 258 } });
    await lab.call("camera", { camera: { action: "set", snapshot } });
    const result = await lab.video(scenario, {
      seconds: 14, viewport, visualStartMs: 120000, preset: "quality",
      frames: [0, 60, 150, 240, 315, 419],
    });
    console.log(JSON.stringify({ scenario, ...result }));
  }, { map: "Classic", scenario, viewport });
}
