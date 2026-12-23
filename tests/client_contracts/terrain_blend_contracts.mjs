import { buildCliffGroundMap } from "../../client/src/renderer/cliff_ground.js";
import { roadField } from "../../client/src/renderer/road.js";
import { assert } from "./assertions.mjs";
import { TERRAIN } from "../../client/src/protocol.js";
import { drawTerrainTile } from "../../client/src/renderer/terrain.js";
import {
  groundTransitionEdges,
  impassableEdgeDirections,
  terrainBlendRank,
  terrainMaterial,
} from "../../client/src/renderer/terrain_palette.js";

const materialMap = {
  width: 3,
  height: 2,
  terrain: [
    TERRAIN.ROAD_BARE, TERRAIN.GRASS, TERRAIN.GRAVEL_A,
    TERRAIN.ROCK, TERRAIN.WATER, TERRAIN.WATER,
  ],
};
assert(
  terrainMaterial(TERRAIN.ROAD_BARE) === terrainMaterial(TERRAIN.ROAD_HORIZONTAL),
  "road markings share one terrain blend material",
);
assert(
  terrainBlendRank(TERRAIN.ROAD_BARE) < terrainBlendRank(TERRAIN.GRASS) &&
    terrainBlendRank(TERRAIN.GRASS) < terrainBlendRank(TERRAIN.GRAVEL_A) &&
    terrainBlendRank(TERRAIN.MUD_C) < terrainBlendRank(TERRAIN.FROSTED_GROUND),
  "terrain blend precedence is stable from road through frost",
);
assert(
  groundTransitionEdges(materialMap, 0, 0, TERRAIN.ROAD_BARE).map(({ direction }) => direction).join(",") === "east",
  "higher-ranked grass creeps into neighboring road",
);
assert(
  groundTransitionEdges(materialMap, 1, 0, TERRAIN.GRASS).map(({ direction }) => direction).join(",") === "east",
  "higher-ranked gravel creeps into neighboring grass without a reverse double band",
);
assert(
  impassableEdgeDirections(materialMap, 1, 1, TERRAIN.WATER).includes("west") &&
    !impassableEdgeDirections(materialMap, 0, 1, TERRAIN.ROCK).includes("east"),
  "water owns one dark rock/water separator instead of both blockers doubling it",
);
assert(
  !impassableEdgeDirections(materialMap, 2, 1, TERRAIN.WATER).includes("west"),
  "matching impassable terrain has no internal outline",
);

class TerrainContext {
  constructor() { this.calls = []; }
  set fillStyle(value) { this.calls.push(["style", value]); }
  fillRect(...args) { this.calls.push(["rect", ...args]); }
}

const blendMap = { width: 2, height: 1, terrain: [TERRAIN.ROAD_BARE, TERRAIN.FROSTED_GROUND] };
const first = new TerrainContext();
const repeated = new TerrainContext();
const uniform = new TerrainContext();
drawTerrainTile(first, blendMap, 0, 0, 8);
drawTerrainTile(repeated, blendMap, 0, 0, 8);
drawTerrainTile(uniform, { width: 2, height: 1, terrain: [TERRAIN.ROAD_BARE, TERRAIN.ROAD_BARE] }, 0, 0, 8);
assert(JSON.stringify(first.calls) === JSON.stringify(repeated.calls), "stochastic terrain blending is deterministic");
assert(first.calls.length > uniform.calls.length, "distinct ground materials receive an opaque stochastic transition mask");

const markedRoad = new TerrainContext();
drawTerrainTile(markedRoad, {
  width: 1,
  height: 2,
  terrain: [TERRAIN.ROAD_HORIZONTAL, TERRAIN.GRASS],
}, 0, 0, 8);
assert(
  JSON.stringify(markedRoad.calls.at(-1)) === JSON.stringify(["rect", 0, 3, 8, 1]),
  "road markings remain legible above neighboring terrain transition pixels",
);

const field = roadField({
  width: 5, height: 1, tileSize: 32,
  terrain: [TERRAIN.WATER, TERRAIN.ROAD_BARE, TERRAIN.ROAD_VERTICAL, TERRAIN.ROAD_BARE, TERRAIN.GRASS],
});
assert(field.positions.length === 12 && field.positions[0] === 32 && field.positions[2] === 160,
  "road verge includes adjacent turf and excludes water");
assert(field.cells[4] === 255 && field.cells[8] === 255 && field.cells[16] === 0,
  "the filtered road mask is continuous across paint and ends at grass");
assert(field.cells[5] === 0 && field.cells[9] === 2 && field.cells[13] === 0,
  "only the marked tile carries paint orientation");
assert(!roadField({ width: 1, height: 1, tileSize: 32, terrain: [TERRAIN.GRASS] }).positions.length,
  "roadless maps need no road mesh");

const cliffRoad = {
  width: 4, height: 1, tileSize: 32,
  terrain: [TERRAIN.ROAD_HORIZONTAL, TERRAIN.ROCK, TERRAIN.ROAD_DIAGONAL_NW_SE, TERRAIN.ROAD_DIAGONAL_NE_SW],
};
const underlay = roadField({ ...cliffRoad, cliffGroundMap: buildCliffGroundMap(cliffRoad) });
assert(underlay.cells[4] === 255 && underlay.cells[5] === 0,
  "cliff underlay continues the pavement without inventing lane markings");
assert(underlay.cells[1] === 1 && underlay.cells[9] === 3 && underlay.cells[13] === 4,
  "horizontal and diagonal markings retain their authored directions");
