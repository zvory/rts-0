import { FOREST_PARALLAX } from "./forest_fit.js";
import { ModelPage } from "./model_pixels.js";
import { visibleSheet } from "./map_tilt.js";
import { applyWorldYDepth } from "./world_y_depth.js";

const cos = Math.cos(35 * Math.PI / 180);
const sin = Math.sin(35 * Math.PI / 180);
const corners = [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]];
const PAGE_LIMIT = 2048;

// Project each elevated corner back to the virtual ground sheet along its camera ray.
// Off-axis displacement is relative to the centre of the doubled sheet, not the HUD.
function project(model, x, y, scale, view, parallax) {
  let left = 0, right = 0, top = 0, bottom = 0;
  const planes = model.cards.map(card => {
    const [cx, cy, cz] = card.center;
    const points = [];
    for (const [u, v] of corners) {
      const dx = cx + u * card.width;
      const dz = cz + (card.horizontal ? v * card.height : 0);
      const h = (cy - (card.horizontal ? 0 : v * card.height)) * scale;
      // Keep geometry finite when the viewport is briefly very short during resize.
      const t = Math.min(.9, h * view.depth * parallax);
      const px = ((dx * cos - dz * sin) * scale + x * t) / (1 - t);
      const py = ((dx * sin + dz * cos) * scale - h * view.tangent + y * t) / (1 - t);
      points.push(px, py);
      left = Math.min(left, px);
      right = Math.max(right, px);
      top = Math.min(top, py);
      bottom = Math.max(bottom, py);
    }
    return points;
  });
  if (x + right < view.left || x + left > view.right || y + bottom < view.top || y + top > view.bottom) {
    return null;
  }
  return { planes, left: Math.floor(left), top: Math.floor(top),
    size: Math.ceil(Math.max(right - left, bottom - top)) + 2 };
}

// One shared model page for visible trees. Keep the native world-pixel grid at normal
// framing and fit dense overviews inside the same bounded render target.
export class TreeCanopies {
  page = new ModelPage();
  slots = [];
  frames = new Map();

  constructor(pixi, shadows) {
    this.pixi = pixi;
    this.shadows = shadows;
    this.root = new pixi.Container();
  }

  invalidate() { this.key = null; }

  update(renderer, instances) {
    const degrees = renderer?._mapTiltDegrees;
    if (!degrees) {
      if (this.tilted) {
        this.tilted = false;
        for (const tree of instances.values()) this.remove(tree);
        this.releasePage();
      }
      return;
    }
    this.tilted = true;
    const { world, app } = renderer;
    const { width, height } = app.renderer.screen;
    const zoom = world.scale.x;
    const key = [degrees, width, height, zoom, world.x, world.y].join(":");
    if (key === this.key) return;
    if (!(width > 0 && height > 0 && zoom > 0)) {
      for (const tree of instances.values()) {
        if (tree.canopySprite) tree.canopySprite.visible = false;
      }
      this.key = key;
      return;
    }
    const angle = degrees * Math.PI / 180;
    const sheet = visibleSheet(width, height, degrees, 1);
    const view = {
      left: (sheet.x - width) / zoom, right: (sheet.x + sheet.width - width) / zoom,
      top: (sheet.y - height) / zoom, bottom: (sheet.y + sheet.height - height) / zoom,
      depth: zoom / (3 * height * Math.cos(angle)), tangent: Math.tan(angle),
    };
    const batch = [];
    for (const instance of instances.values()) {
      if (!instance.treeVariantKey) continue;
      if (instance.canopySprite) instance.canopySprite.visible = false;
      if (!instance.inView) continue;
      const record = instance.forestRoot ?? instance.record;
      const { variation, treeVariantKey } = instance;
      const { model, texture } = this.shadows.tiltedModel(treeVariantKey);
      const projection = project(model, record.x + (world.x - width) / zoom,
        record.y + (world.y - height) / zoom, variation, view, instance.forestRoot ? FOREST_PARALLAX : 1);
      if (projection) batch.push({ instance, texture, ...projection });
    }
    if (batch.length) this.draw(app.renderer, batch);
    this.key = key;
  }

  cardFrames(texture) {
    if (!this.frames.has(texture)) {
      this.frames.set(texture, Array.from({ length: 8 }, (_, i) => new this.pixi.Texture({
        source: texture.source,
        frame: new this.pixi.Rectangle(i % 4 * 256, Math.floor(i / 4) * 256, 256, 256),
      })));
    }
    return this.frames.get(texture);
  }

  draw(renderer, batch) {
    const columns = Math.ceil(Math.sqrt(batch.length));
    const stride = Math.min(256, Math.floor(PAGE_LIMIT / columns));
    if (this.page.stride && this.page.stride !== stride) {
      this.page.destroy();
      this.page = new ModelPage();
    }
    for (const [index, body] of batch.entries()) {
      if (!this.slots[index]) {
        const container = new this.pixi.Container();
        for (const texture of this.cardFrames(body.texture)) {
          container.addChild(new this.pixi.PerspectiveMesh({ texture, verticesX: 6, verticesY: 6 }));
        }
        this.slots.push(container);
      }
      body.container = this.slots[index];
      body.modelSize = stride;
    }
    this.page.layout(batch);
    try {
      for (const [index, body] of batch.entries()) {
        const { instance, texture, planes, left, top, size, container } = body;
        const view = this.page.views[index];
        const density = Math.min(1, (stride - 2) / size);
        const frames = this.cardFrames(texture);
        container.position.set(view.frame.x + 1, view.frame.y + 1);
        for (const [i, mesh] of container.children.entries()) {
          mesh.texture = frames[i];
          mesh.setCorners(...planes[i].map((n, j) => (n - (j % 2 ? top : left)) * density));
        }
        this.root.addChild(container);
        if (!instance.canopySprite) {
          instance.canopySprite = new this.pixi.Sprite(view);
          instance.display.parent.addChild(instance.canopySprite);
        }
        const sprite = instance.canopySprite;
        sprite.visible = true;
        sprite.texture = view;
        sprite.scale.set(1 / density);
        sprite.anchor.set((1 - left * density) / stride, (1 - top * density) / stride);
        const root = instance.forestRoot ?? instance.record;
        sprite.position.set(root.x, root.y);
        applyWorldYDepth(sprite, root);
      }
      renderer.render({ container: this.root, target: this.page.target, clear: true });
    } finally {
      this.root.removeChildren();
    }
  }

  remove(instance) {
    const sprite = instance.canopySprite;
    if (!sprite) return;
    sprite.parent?.removeChild(sprite);
    sprite.destroy();
    instance.canopySprite = null;
  }

  releasePage() {
    this.invalidate();
    this.page.destroy();
    this.page = new ModelPage();
    for (const slot of this.slots) slot.destroy({ children: true });
    this.slots.length = 0;
  }

  destroy() {
    this.releasePage();
    this.root.destroy();
    for (const frames of this.frames.values()) for (const frame of frames) frame.destroy(false);
    this.frames.clear();
  }
}
