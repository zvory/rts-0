// Native 320px camera, with the original horizontal center and a raised
// top margin for gun elevation. Bounds include the rotating muzzle flashes.
// Unmeasured rigs keep the complete square. See gpu_models.mjs.
const small = { width: 144, height: 144, top: 84 };
const full = { width: 320, height: 320, top: 160 };
const tiles = new Map([
  ["tank", { width: 288, height: 248, top: 148 }],
  ["artillery", { width: 192, height: 184, top: 120 }],
  ["anti_tank_gun", small], ["command_car", small], ["scout_car", small],
  ["mortar_team", small], ["worker", small],
]);

export class VehicleTiles {
  constructor(limit) {
    this.limit = limit;
    // Eleven tank columns or 22 small columns. Bound height independently
    // so a long run of larger rigs spills before exceeding the GPU limit.
    this.rowWidth = Math.min(limit, 3168);
    this.shelves = new Map();
    this.reset();
  }

  reset() {
    this.width = this.height = 0;
    this.shelves.clear();
  }

  place(kind, instance) {
    const tile = tiles.get(kind) ?? full;
    let shelf = this.shelves.get(tile);
    if (!shelf || shelf.x + tile.width > this.rowWidth) {
      if (this.height + tile.height > this.limit) return false;
      shelf = { x: 0, y: this.height };
      this.height += tile.height;
      this.shelves.set(tile, shelf);
    }
    const rect = instance.packedTile ??= {};
    rect.x = shelf.x;
    rect.y = shelf.y;
    rect.width = tile.width;
    rect.height = tile.height;
    rect.top = tile.top;
    shelf.x += tile.width;
    this.width = Math.max(this.width, shelf.x);
    return true;
  }
}
