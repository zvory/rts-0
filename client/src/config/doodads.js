// Client mirror of the server-validated static MapInfo doodad vocabulary. Keep the values in
// canonical server order so protocol parity detects additions, removals, and ordering drift.
export const DOODAD_TYPE = Object.freeze({
  TREE_OAK: "tree.oak",
  TREE_PINE: "tree.pine",
  TREE_SPRUCE: "tree.spruce",
  TREE_ALDER: "tree.alder",
  TREE_BIRCH: "tree.birch",
  WILDFLOWER_SINGLE: "wildflower.single",
  WILDFLOWER_CLUSTER: "wildflower.cluster",
  TANK_TRAP: "unit.tank_trap",
});

export const DOODAD_TYPE_IDS = Object.freeze(Object.values(DOODAD_TYPE));

// Authored tree geometry is shared by deterministic forest placement and rendering. Foliage
// bounds are world-pixel offsets from the grounded root anchor at the renderer's base size; they
// follow the visible canopies in the five normalized source sprites rather than their transparent PNG
// rectangles. Keeping this here prevents authoring from guessing independently of presentation.
export const TREE_DOODAD_GEOMETRY = Object.freeze({
  [DOODAD_TYPE.TREE_OAK]: treeGeometry(120.1843, 150.2304, 0.96875, -56.336, 56.336, -120.184, -14.084),
  [DOODAD_TYPE.TREE_PINE]: treeGeometry(114.3280, 142.9100, 0.96875, -53.591, 53.591, -118.794, -13.398),
  [DOODAD_TYPE.TREE_SPRUCE]: treeGeometry(120.2317, 150.2896, 0.96875, -49.783, 49.314, -140.896, -14.090),
  [DOODAD_TYPE.TREE_ALDER]: treeGeometry(102.6750, 128.3438, 0.96875, -45.321, 44.920, -120.322, -12.032),
  [DOODAD_TYPE.TREE_BIRCH]: treeGeometry(135.2191, 169.0239, 0.96875, -63.384, 63.384, -114.091, -15.846),
});

export function doodadSizeVariation(id) {
  return 0.92 + stableNoise(id, 31) * 0.16;
}

function treeGeometry(widthPx, heightPx, anchorY, left, right, top, bottom) {
  return Object.freeze({
    widthPx,
    heightPx,
    anchorY,
    foliage: Object.freeze({ left, right, top, bottom }),
  });
}

function stableNoise(id, salt) {
  let value = (Math.imul(id | 0, 0x45d9f3b) ^ salt) >>> 0;
  value = Math.imul(value ^ (value >>> 16), 0x45d9f3b) >>> 0;
  value ^= value >>> 16;
  return value / 0xffffffff;
}
