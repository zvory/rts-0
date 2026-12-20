import { assert } from "./assertions.mjs";
import { TERRAIN_VARIANT_PALETTES } from "../../client/src/config.js";
import { TERRAIN } from "../../client/src/protocol.js";
import { buildCliffGroundMap } from "../../client/src/renderer/cliff_ground.js";
import { cliffLoamField } from "../../client/src/renderer/cliff_loam_field.js";
import {
  isImpassableTerrain,
  roadMarkingOrientation,
  terrainColor,
} from "../../client/src/renderer/terrain_palette.js";

const variants = [
  TERRAIN.GRAVEL_A, TERRAIN.GRAVEL_B, TERRAIN.GRAVEL_C,
  TERRAIN.DIRT_A, TERRAIN.DIRT_B, TERRAIN.DIRT_C,
  TERRAIN.MUD_A, TERRAIN.MUD_B, TERRAIN.MUD_C, TERRAIN.FROSTED_GROUND,
];

for (const code of variants) {
  const palette = TERRAIN_VARIANT_PALETTES[code];
  const color = terrainColor(code, 2, 3);
  assert(palette && (color === palette.base || color === palette.alt), `open terrain ${code} uses its production palette`);
  assert(!isImpassableTerrain(code), `open terrain ${code} renders as passable`);
  assert(roadMarkingOrientation(code) === null, `open terrain ${code} has no road marking`);
}

const loamTestMap = { width: 25, height: 9, terrain: Array(25 * 9).fill(TERRAIN.GRASS) };
const testIndex = (x, y) => y * loamTestMap.width + x;
loamTestMap.terrain[testIndex(6, 4)] = TERRAIN.DIRT_A;
loamTestMap.terrain[testIndex(21, 4)] = TERRAIN.DIRT_A;
assert(cliffLoamField(loamTestMap) === null, "standalone loam retains its existing material");
loamTestMap.terrain[testIndex(5, 4)] = TERRAIN.ROCK;
loamTestMap.terrain[testIndex(7, 4)] = TERRAIN.ROAD_BARE;
const field = cliffLoamField(loamTestMap);
const pixel = (x, y, channel) => field.pixels[((y - field.top) * field.cols + x - field.left) * 4 + channel];
assert(field.painted.size === 1 && field.painted.has(testIndex(6, 4)), "only loam near rock receives the cliff treatment");
assert(pixel(5, 4, 0) > 0 && pixel(5, 4, 3) === 255, "loam covers the cliff lip independently of the softened outer mask");
assert(pixel(6, 4, 0) < 255 && pixel(6, 4, 3) === 0, "the narrow contact strip softens into the grass");
assert(pixel(7, 4, 2) === 0, "the material mask protects the road");
assert(pixel(8, 4, 1) > 0 && pixel(8, 4, 0) === 0, "scree may cross the authored grass boundary");
const ground = buildCliffGroundMap(loamTestMap, field.painted);
assert(ground.terrain[testIndex(6, 4)] === TERRAIN.GRASS, "animated grass underlies the painted transition");
assert(ground.terrain[testIndex(21, 4)] === TERRAIN.DIRT_A, "standalone loam keeps its original underlay");
assert(loamTestMap.terrain[testIndex(6, 4)] === TERRAIN.DIRT_A, "the preview mask leaves the source terrain untouched");
