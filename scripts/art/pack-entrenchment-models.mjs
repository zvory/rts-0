import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { PNG } from "pngjs";
import { renderGuide } from "./unit-pose-guide/geometry.mjs";

const assetDirectory = new URL("../../client/assets/entrenchments/", import.meta.url);

const names = ["sod-scoop", "horseshoe-berm", "fieldstone-collar"];
const supersampling = 3;
const pixelsPerUnit = 6 * supersampling;
const size = 828;
const cellWidth = 276;
const cellHeight = 210;
const origin = [size / 2, size * 470 / 1024];
const cropX = Math.round(origin[0] - 22 * pixelsPerUnit);
const cropY = Math.round(origin[1] - 20 * pixelsPerUnit);
const settings = { heading: "east", elevationAboveGround: 55, size, pixelsPerUnit };
const atlasRows = 3;
const atlas = new PNG({ width: cellWidth * names.length, height: cellHeight * atlasRows });

function lipMask(model) {
  // Color-code the same depth-tested mesh. Only the near slope and the stones
  // may cover the body, so far-bank triangles remain behind it.
  const primitives = model.primitives.flatMap(part => {
    const near = [];
    const other = [];
    const canOcclude = /^(berm-top|disturbed-soil|fieldstone-)/.test(part.id);
    for (const face of part.faces) {
      const meanY = face.reduce((sum, index) => sum + part.vertices[index][1] / 3, 0);
      (canOcclude && meanY > 0 ? near : other).push(face);
    }
    return [[near, [255, 255, 255]], [other, [0, 0, 0]]]
      .filter(([faces]) => faces.length)
      .map(([faces, color]) => ({ ...part, faces, color }));
  });
  return renderGuide({ ...model, primitives }, settings).png;
}

for (const [column, name] of names.entries()) {
  const model = JSON.parse(readFileSync(new URL("references/" + name + ".json", assetDirectory), "utf8"));
  const base = renderGuide(model, settings).png;
  const mask = lipMask(model);
  for (let row = 0; row < atlasRows; row++) {
    for (let y = 0; y < cellHeight; y++) {
      for (let x = 0; x < cellWidth; x++) {
        const rgb = [0, 0, 0];
        let coverage = 0;
        for (let j = 0; j < supersampling; j++) {
          for (let i = 0; i < supersampling; i++) {
            const sx = cropX + x * supersampling + i;
            const sy = cropY + y * supersampling + j;
            const source = (sy * size + sx) * 4;
            if (!base.data[source + 3]) continue;
            // Reuse the cavity's own pixels to fade the occupant into its shadow
            // ahead of the hard clip. Away from a unit, both layers look identical.
            const localY = (sy + 0.5 - origin[1]) / pixelsPerUnit;
            const shadowFeather = row === 2 ? 1 : 5;
            const shadow = Math.max(0, Math.min(1, (localY + shadowFeather) / 7));
            const opacity = row === 0 || mask.data[source] ? 1 : shadow * shadow * (3 - 2 * shadow);
            for (let channel = 0; channel < 3; channel++) rgb[channel] += base.data[source + channel] * opacity;
            coverage += opacity;
          }
        }
        if (!coverage) continue;
        const dest = ((row * cellHeight + y) * atlas.width + column * cellWidth + x) * 4;
        atlas.data.set([
          ...rgb.map(value => Math.round(value / coverage)),
          Math.round(255 * coverage / supersampling ** 2),
        ], dest);
      }
    }
  }
}
const atlasPath = new URL("model-earthworks-v1.png", assetDirectory);
const provenancePath = new URL("model-earthworks-v1.json", assetDirectory);
const provenance = JSON.parse(readFileSync(provenancePath, "utf8"));
const bytes = PNG.sync.write(atlas);
const atlasSha256 = createHash("sha256").update(bytes).digest("hex");
if (process.argv.includes("--check")) {
  if (!readFileSync(atlasPath).equals(bytes)) throw new Error("The trench atlas needs to be repacked.");
  if (provenance.atlasSha256 !== atlasSha256) throw new Error("The trench atlas provenance checksum is stale.");
} else {
  writeFileSync(atlasPath, bytes);
  if (provenance.atlasSha256 !== atlasSha256) {
    writeFileSync(provenancePath, JSON.stringify({ ...provenance, atlasSha256 }, null, 2) + "\n");
  }
}
