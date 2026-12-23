import { DirectGpu } from "./direct_gpu.js";
import { updateUprightUnitSprite } from "./upright_unit_sprite.js";

// Opaque bodies occupy disjoint intervals in a shared depth buffer. The first
// marker draws all of them. Later markers put ordinary Pixi draws between the
// right two bodies without switching targets or writing depth themselves.
export class DirectModels {
  constructor(owner) {
    this.owner = owner;
    this.gpu = new DirectGpu(owner);
    this.groups = [];
    this.markers = [];
    this.effects = [];
    this.pools = new Map();
    this.bodies = new Map();
  }

  reset() {
    for (const marker of this.markers) if (!marker.destroyed) marker.removeFromParent();
    for (const pool of this.pools.values()) {
      // Gradually give back surplus targets after a burst of reveals.
      if (pool.textures.length > pool.used && ++pool.idle === 60) {
        for (const texture of pool.textures.splice(pool.used)) texture.destroy(true);
        pool.idle = 0;
      }
      if (pool.textures.length === pool.used) pool.idle = 0;
      pool.used = 0;
    }
    this.groups.length = this.effects.length = 0;
    this.bodies.clear();
  }

  isolate(group, instance) {
    // Only a filtered or translucent model needs a Pixi texture. Reuse these
    // slots across entities and frames. No canvas transfer or pixel readback.
    const size = instance.kjKind ? 320 : 192;
    let pool = this.pools.get(size);
    if (!pool) this.pools.set(size, pool = { textures: [], used: 0, idle: 0 });
    const texture = pool.textures[pool.used++] ??= PIXI.RenderTexture.create({
      width: size, height: size, antialias: true, scaleMode: "nearest",
    });
    if (!this.effectRoot) {
      this.effectRoot = new PIXI.Container();
      this.effectRoot.addChild(new PIXI.RenderContainer({ render: () => {
        try { this.gpu.draw([this.effect], 1, true); }
        finally { this.gpu.finish(); }
      } }));
    }
    instance.directDepth = 0;
    this.effect = group;
    try {
      this.owner.app.renderer.render({ container: this.effectRoot, target: texture, clear: true });
    } finally {
      this.effect = null;
    }
    if (!instance.sprite) {
      instance.sprite = new PIXI.Sprite(texture);
      instance.container.addChild(instance.sprite);
      instance.strip = { frameWidth: size, frameHeight: size, uprightBillboard: true };
    }
    instance.sprite.texture = texture;
    instance.sprite.anchor.set(.5, instance.modelAnchor);
    instance.sprite.scale.set(instance.modelSize / size);
    instance.sprite.visible = true;
    this.effects.push(instance);
  }

  prepare() {
    for (const instance of this.effects) updateUprightUnitSprite(this.owner, instance);
    const { bodies, groups, markers, gpu } = this;
    for (const group of groups) {
      for (const body of group.targets) bodies.set(body.container, body);
    }
    if (!bodies.size) return;
    const layer = this.owner.layers.units;
    layer.sortChildren();
    let count = 0, slot = 0, previous;
    const place = (parent, run) => {
      let marker = markers[slot];
      if (!marker || marker.destroyed) {
        marker = markers[slot] = new PIXI.RenderContainer({render: () => marker.run()});
      }
      marker.run = run;
      parent.addChild(marker);
      slot++;
    };
    for (const child of layer.children) {
      const body = bodies.get(child);
      if (!body) {
        if (previous && child.visible && child.renderable && child.alpha > 0) {
          const depth = 1 - count / bodies.size;
          place(previous, () => gpu.marker(depth));
          previous = null;
        }
        continue;
      }
      if (!count) place(child, () => gpu.draw(groups, bodies.size));
      body.directDepth = 1 - (2 * count + 1) / bodies.size;
      previous = child;
      if (++count === bodies.size) {
        place(child, () => gpu.finish());
        break;
      }
    }
  }

  destroy() {
    this.reset();
    for (const marker of this.markers) if (!marker.destroyed) marker.destroy();
    this.effectRoot?.destroy({children:true});
    for (const pool of this.pools.values()) for (const texture of pool.textures) texture.destroy(true);
    this.gpu.destroy();
  }
}
