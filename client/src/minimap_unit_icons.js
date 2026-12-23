import { drawMinimapModel, minimapModelSheet } from "./minimap_models.js";
import { MODEL_FRAMES } from "./minimap_model_frames.js";
import { KIND, SETUP } from "./protocol.js";

// Shared live/export unit presentation. Images are supplied by the host; no unit-dot fallback.
const SIZES = Object.freeze({
  worker: 9, rifleman: 9, panzerfaust: 10, machine_gunner: 12, tank: 26,
  scout_car: 18, command_car: 20, anti_tank_gun: 22, rocket_launcher: 25,
  scout_plane: 26, artillery: 26,
});

export function unitPngFacing(entity) {
  return (Number.isFinite(entity.facing) ? entity.facing : 0)
    - (entity.kind === "machine_gunner" ? Math.PI / 2 : 0);
}

export function unitPngSize(kind, canvasSize = 480) {
  return (SIZES[kind] || 18) * 1.35 * 1.5 * canvasSize / 480;
}

export class MinimapUnitIcons {
  constructor({ loadImage, loadModelSheet = null, createCanvas, animation = null, yieldToHost = defaultYieldToHost }) {
    this.animation = animation;
    this.loadImage = loadImage;
    this.loadModelSheet = loadModelSheet;
    this.createCanvas = createCanvas;
    this.yieldToHost = yieldToHost;
    this.entries = new Map();
    // kind -> color -> part -> entry. Per-frame draws resolve entries without building string keys.
    this.entriesByKind = new Map();
    this.primedAnimations = new Set();
    this.primedMasters = new Set();
    this.controller = new AbortController();
    // Portrait decoding is main-thread work (SVG parse, embedded sheet decode, rasterization).
    // Load one portrait per host task, parts a draw needs now before primed animation frames,
    // so first sight of an army never blocks presentation for seconds.
    this.urgentQueue = [];
    this.backgroundQueue = [];
    this.pumping = false;
  }

  _partEntries(kind, color) {
    let byColor = this.entriesByKind.get(kind);
    if (!byColor) this.entriesByKind.set(kind, byColor = new Map());
    let byPart = byColor.get(color);
    if (!byPart) byColor.set(color, byPart = new Map());
    return byPart;
  }

  _model({ kind, daoMaster }, color) {
    if (daoMaster) return null;
    const path = this.loadModelSheet && minimapModelSheet(kind, color);
    // A single entry owns all poses and the flash mask for one palette color.
    return path ? this.request("model-sheet", path) : null;
  }

  request(kind, color, part = null, { urgent = true } = {}) {
    const partKey = part || "portrait";
    const byPart = this._partEntries(kind, color);
    const existing = byPart.get(partKey);
    if (existing) {
      if (urgent && existing.queued && !existing.urgent) {
        existing.urgent = true;
        this.backgroundQueue.splice(this.backgroundQueue.indexOf(existing), 1);
        this.urgentQueue.push(existing);
      }
      return existing;
    }
    const key = `${kind}:${color}:${partKey}`;
    const entry = { key, kind, color, part, image: null, mask: null, error: null, queued: true, urgent };
    entry.promise = new Promise(resolve => { entry.settle = resolve; });
    this.entries.set(key, entry);
    byPart.set(partKey, entry);
    (urgent ? this.urgentQueue : this.backgroundQueue).push(entry);
    this._pump();
    return entry;
  }

  async _pump() {
    if (this.pumping) return;
    this.pumping = true;
    await Promise.resolve();
    while (!this.controller.signal.aborted) {
      const entry = this.urgentQueue.shift() || this.backgroundQueue.shift();
      if (!entry) break;
      entry.queued = false;
      await this._load(entry);
      if (this.urgentQueue.length || this.backgroundQueue.length) await this.yieldToHost();
    }
    this.pumping = false;
  }

  async _load(entry) {
    let image;
    try {
      if (this.controller.signal.aborted) return;
      const { signal } = this.controller;
      image = entry.kind === "model-sheet"
        ? await this.loadModelSheet(entry.color, signal)
        : await this.loadImage(entry.kind, entry.color, { signal, minimapPart: entry.part });
      if (this.controller.signal.aborted) { image?.close?.(); return; }
      if (!image?.width || !image?.height) throw Error(`Empty minimap portrait: ${entry.kind}`);
      const mask = this.createCanvas();
      mask.width = image.width; mask.height = image.height;
      const context = mask.getContext("2d");
      context.drawImage(image, 0, 0);
      context.globalCompositeOperation = "source-in";
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, image.width, image.height);
      entry.image = image; entry.mask = mask;
    } catch (error) {
      image?.close?.();
      if (!this.controller.signal.aborted) entry.error = error;
    } finally {
      entry.settle();
    }
  }

  async prepare(requests) {
    const entries = requests.flatMap(request =>
      this._model(request, request.color) ?? this._parts(request).map(part => this.request(request.kind, request.color, part)));
    await Promise.all(entries.map(entry => entry.promise));
    const failed = entries.find(entry => entry.error);
    if (failed) throw failed.error;
  }

  readiness() {
    const entries = [...this.entries.values()];
    return {
      ready: entries.every(entry => entry.image && !entry.error),
      pendingAssets: entries.filter(entry => !entry.image && !entry.error).map(entry => ({ id: entry.key, status: "pending" })),
      failedAssets: entries.filter(entry => entry.error).map(entry => ({ id: entry.key, status: "failed", message: entry.error.message })),
    };
  }

  _sprite(entry, kind, canvasSize, flash) {
    if (entry.size !== canvasSize) {
      for (const sprite of entry.sprites || []) {
        if (sprite) { sprite.width = 0; sprite.height = 0; }
      }
      entry.size = canvasSize; entry.sprites = [];
    }
    const index = flash ? 1 : 0;
    if (entry.sprites[index]) return entry.sprites[index];
    const { image, mask } = entry;
    // Articulated layers reserve a shared square for rotations; compensate for its padding.
    const scale = unitPngSize(kind, canvasSize) * (entry.part && !entry.part.includes("frame:") ? 1.8 : 1)
      / Math.max(image.width, image.height);
    const width = image.width * scale, height = image.height * scale;
    const outline = canvasSize / 480;
    // Oversample the small cached portrait so rotation remains smooth at any device pixel ratio.
    const sprite = this.createCanvas();
    sprite.width = Math.ceil((width + outline * 2 + 2) * 4);
    sprite.height = Math.ceil((height + outline * 2 + 2) * 4);
    const ctx = sprite.getContext("2d");
    const cx = sprite.width / 2, cy = sprite.height / 2;
    for (let i = 0; i < 16; i++) {
      const angle = i * Math.PI / 8;
      ctx.drawImage(mask, cx - width * 2 + Math.cos(angle) * outline * 4,
        cy - height * 2 + Math.sin(angle) * outline * 4, width * 4, height * 4);
    }
    ctx.drawImage(flash ? mask : image, cx - width * 2, cy - height * 2, width * 4, height * 4);
    entry.sprites[index] = sprite;
    return sprite;
  }

  beginFrame(entities, state, now) {
    this.state = state;
    this.now = now;
    this.animation?.beginFrame(entities, state, now);
  }

  _parts({ kind, daoMaster }) {
    const parts = this.animation?.parts(kind, !!daoMaster);
    if (parts) return parts;
    if (kind === "tank") return ["hull", "turret"];
    if (kind === "anti_tank_gun") return ["packed-base", "packed-barrel", "deployed-base", "deployed-barrel"];
    return [null];
  }

  // Firing events can arrive through fog before we have drawn the owner's army.
  // Use the same palette sheet and lifetime as visible units.
  drawArtilleryMarker(context, color, width, height) {
    const image = this._model({ kind: KIND.ARTILLERY }, color)?.image;
    if (!image) return false;
    const [x, y, side] = MODEL_FRAMES["artillery-idle"];
    context.drawImage(image, x, y, side, side, -width / 2, -height / 2, width, height);
    return true;
  }

  draw(context, entity, color, point, canvasSize, flash = false) {
    const model = this._model(entity, color);
    if (model) {
      const sheet = flash ? model.mask : model.image;
      if (sheet) drawMinimapModel(context, sheet, entity, point, canvasSize, this.state, this.now);
      return;
    }
    const animated = this.animation?.layers(entity);
    if (animated) {
      // Live matches do not call prepare(). Load the bounded frame set on first sight,
      // so a later shot or setup transition does not start decoding a missing marker.
      const byPart = this._partEntries(entity.kind, color);
      // Adepts and Masters can share a kind and color but use different frames.
      const primed = entity.daoMaster ? this.primedMasters : this.primedAnimations;
      if (!primed.has(byPart)) {
        primed.add(byPart);
        for (const part of this._parts(entity)) this.request(entity.kind, color, part, { urgent: false });
      }
      const size = unitPngSize(entity.kind, canvasSize);
      for (const layer of animated) this._drawLayer(context, entity, color,
        { x: point.x + layer.x * size, y: point.y + layer.y * size },
        canvasSize, flash, layer.part, layer.rotation, layer);
      return;
    }
    const facing = unitPngFacing(entity);
    const weaponFacing = Number.isFinite(entity.weaponFacing) ? entity.weaponFacing : facing;
    let layers = [[null, facing]];
    if (entity.kind === "tank") layers = [["hull", facing], ["turret", weaponFacing]];
    if (entity.kind === "anti_tank_gun") {
      const deployed = [SETUP.DEPLOYED, SETUP.TEARING_DOWN].includes(entity.setupState);
      const pose = deployed ? "deployed" : "packed";
      const baseFacing = deployed && Number.isFinite(entity.setupFacing) ? entity.setupFacing : facing;
      layers = [[`${pose}-base`, baseFacing], [`${pose}-barrel`, deployed ? weaponFacing : facing]];
    }
    for (const [part, rotation] of layers) {
      this._drawLayer(context, entity, color, point, canvasSize, flash, part, rotation);
    }
  }

  _drawLayer(context, entity, color, point, canvasSize, flash, part, rotation, transform = null) {
    const entry = this.request(entity.kind, color, part);
    if (!entry.image) return;
    const sprite = this._sprite(entry, entity.kind, canvasSize, flash);
    // Callers draw with an identity transform. Resetting the only two properties touched here
    // replaces a full save()/restore() per layer; the transform calls and their order are unchanged.
    const alpha = context.globalAlpha;
    context.translate(point.x, point.y);
    context.rotate(rotation);
    if (transform) {
      context.scale(transform.scaleX, transform.scaleY);
      context.globalAlpha = alpha * transform.alpha;
    }
    context.drawImage(sprite, -sprite.width / 8, -sprite.height / 8, sprite.width / 4, sprite.height / 4);
    context.setTransform(1, 0, 0, 1, 0, 0);
    if (transform) context.globalAlpha = alpha;
  }

  destroy() {
    this.state = null;
    this.animation?.destroy();
    this.controller.abort();
    for (const entry of [...this.urgentQueue, ...this.backgroundQueue]) entry.settle();
    this.urgentQueue = []; this.backgroundQueue = [];
    for (const entry of this.entries.values()) {
      entry.image?.close?.();
      if (entry.mask) { entry.mask.width = 0; entry.mask.height = 0; }
      for (const sprite of entry.sprites || []) {
        if (sprite) { sprite.width = 0; sprite.height = 0; }
      }
      entry.image = null; entry.mask = null;
    }
    this.entries.clear();
    this.entriesByKind.clear();
    this.primedAnimations.clear();
    this.primedMasters.clear();
  }
}

function defaultYieldToHost() {
  return new Promise(resolve => setTimeout(resolve, 0));
}
