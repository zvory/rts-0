import { KIND, TERRAIN } from "../../protocol.js";
import { mulberry32 } from "./selection.js";

export const cell = 128;
export const poses = 8;
// Minimum transparent margin across all eight projections. Checked
// against the baked PNG so a new model cannot be cut off at a patch edge.
export const margins = {
  turret: 28, barrel: 40, track: 20, radio: 30, machineGun: 44,
  artillery: 30, anti_tank_gun: 40, rack: 28, silo: 18, stack: 28,
  skylight: 22, roof: 12, dome: 26, deck: 18, canopy: 36, beam: 34, bit: 50,
};
export const wreckageRows = Object.keys(margins);
const parts = new Map([
  [KIND.COMMAND_CAR, "radio"],
  [KIND.SCOUT_CAR, "machineGun"],
  [KIND.ROCKET_LAUNCHER, "rack"],
  [KIND.ARTILLERY, "artillery"],
  [KIND.ANTI_TANK_GUN, "anti_tank_gun"],
  [KIND.FACTORY, "skylight"],
  [KIND.BARRACKS, "roof"],
  [KIND.RESOURCE_DEPOT, "silo"],
  [KIND.STEELWORKS, "stack"],
  [KIND.ENGINEERING_COMPLEX, "dome"],
  [KIND.OBSERVATION_POST, "deck"],
  [KIND.TRAINING_CENTRE, "canopy"],
  [KIND.PUMP_JACK, "beam"],
  [KIND.STEEL_MINE, "bit"],
]);
const tankParts = ["track", "turret", "barrel"];
const turn = 2 * Math.PI;

// Each cell already includes a projected contact shadow. Never rotate it
// in screen space. Pick a yaw baked before projection instead.
export function stampWreckage(layer, decal, dirty) {
  if (!layer.wreckageAtlas) return;
  const rng = mulberry32((decal.seed ?? decal.id ?? 1) ^ 0x5cab);
  const part = decal.kind === KIND.TANK ? tankParts[Math.floor(rng() * 3)] : parts.get(decal.kind);
  const row = wreckageRows.indexOf(part);
  if (row < 0) return;
  const building = decal.decalClass === "buildingScorch";
  const facing = (part === "track" ? decal.facing : decal.weaponFacing) ?? 0;
  const yaw = building ? rng() * turn : Math.PI / 2 - facing + (rng() - 0.5) * Math.PI;
  const column = ((Math.round((yaw * poses) / turn) % poses) + poses) % poses;
  const spread = building ? Math.min(decal.footprintWidth, decal.footprintHeight) * 0.3 : 16;
  const offset = v => Math.round(v + (rng() - 0.5) * spread - cell / 2);
  const left = offset(decal.x), top = offset(decal.y);
  const map = layer._map;
  const tile = Number.isFinite(map.tileSize) && map.tileSize > 0 ? map.tileSize : 32;
  const span = 4 * tile;
  // Full model resolution only on occupied patches. Skip transparent
  // padding so small parts don't allocate neighboring chunks.
  const padding = margins[part];
  const start = v => Math.max(0, Math.floor((v + padding) / span) * span);
  const end = (v, limit) => Math.min(v + cell - padding, limit * tile);
  for (let y = start(top); y < end(top, map.height); y += span) {
    for (let x = start(left); x < end(left, map.width); x += span) {
      const key = x + "," + y;
      let chunk = layer.wreckage.get(key);
      if (!chunk) {
        chunk = createPatch(layer, x, y, tile, span);
        if (!chunk) continue;
        layer.wreckage.set(key, chunk);
      }
      chunk.ctx.drawImage(layer.wreckageAtlas, column * cell, row * cell, cell, cell,
        left - x, top - y, cell, cell);
      dirty.add(chunk.texture);
    }
  }
}

function createPatch(layer, x, y, tile, span) {
  const map = layer._map;
  const canvas = layer.createCanvas();
  canvas.width = canvas.height = span;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.beginPath();
  for (let dy = 0; dy < span; dy += tile) {
    for (let dx = 0; dx < span; dx += tile) {
      const tx = (x + dx) / tile, ty = (y + dy) / tile;
      if (tx < map.width && ty < map.height && map.terrain?.[ty * map.width + tx] !== TERRAIN.WATER)
        ctx.rect(dx, dy, tile, tile);
    }
  }
  ctx.clip();
  const texture = layer.pixi.Texture.from(canvas);
  texture.source.scaleMode = "nearest";
  const sprite = new layer.pixi.Sprite(texture);
  sprite.position.set(x, y);
  if (layer.water) layer.sprite.addChildAt(sprite, layer.sprite.children.length - 1);
  else layer.sprite.addChild(sprite);
  return { ctx, texture };
}
