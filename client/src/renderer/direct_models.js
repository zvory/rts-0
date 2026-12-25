import { visibleSheet } from "./map_tilt.js";
import { DirectGpu } from "./direct_gpu.js";
import { bodyPixels, ModelPage } from "./model_pixels.js";
import { updateUprightUnitSprite } from "./upright_unit_sprite.js";

function present(instance, texture, size, night) {
  if (!instance.sprite) {
    instance.sprite = new PIXI.Sprite(texture);
    instance.container.addChild(instance.sprite);
    instance.strip = { uprightBillboard: true };
  }
  instance.strip.frameWidth = instance.strip.frameHeight = size;
  instance.sprite.texture = texture;
  const d = night?.darkness ?? 0;
  instance.sprite.tint = (Math.round(255 - 99*d) << 16) | (Math.round(255 - 72*d) << 8) | Math.round(255 - 32*d);
  instance.sprite.anchor.set(.5, instance.modelAnchor);
  instance.sprite.scale.set(instance.modelSize / size);
}

export class DirectModels {
  constructor(owner) {
    this.owner = owner;
    this.gpu = new DirectGpu(owner);
    this.groups = [];
    this.pages = new Map();
    this.effects = [];
    this.pools = new Map();
    this.root = new PIXI.Container();
    this.root.addChild(new PIXI.RenderContainer({ render: () => this.gpu.draw(this.group, this.views, this.page) }));
  }

  reset() {
    for (const [group, page] of this.pages) {
      if (++page.idle >= 60) {
        page.destroy();
        this.pages.delete(group);
      }
    }
    for (const pool of this.pools.values()) {
      if (pool.textures.length > pool.used && ++pool.idle === 60) {
        for (const texture of pool.textures.splice(pool.used)) texture.destroy(true);
        pool.idle = 0;
      }
      if (pool.textures.length === pool.used) pool.idle = 0;
      pool.used = 0;
    }
    this.groups.length = this.effects.length = 0;
  }

  render(group, target, views, page = null) {
    this.group = group;
    this.views = views;
    this.page = page;
    try {
      this.owner.app.renderer.render({ container: this.root, target, clear: true });
    } finally {
      this.group = this.views = this.page = null;
    }
  }

  isolate(group, instance) {
    // Item effects can inspect the sprite immediately, before the batch flush.
    const size = bodyPixels(instance);
    let pool = this.pools.get(size);
    if (!pool) this.pools.set(size, pool = { textures: [], used: 0, idle: 0 });
    const texture = pool.textures[pool.used++] ??= PIXI.RenderTexture.create({
      width: size, height: size, resolution: 1, antialias: !this.owner._lowGraphics, scaleMode: "nearest",
    });
    this.render(group, texture, [texture]);
    present(instance, texture, size, this.owner._night);
    instance.sprite.visible = true;
    this.effects.push(instance);
  }

  prepare() {
    for (const instance of this.effects) updateUprightUnitSprite(this.owner, instance);
    const tilt = this.owner._mapTiltDegrees;
    const { screen, resolution } = this.owner.app.renderer;
    const crop = tilt && visibleSheet(screen.width, screen.height, tilt, resolution);
    for (const group of this.groups) {
      if (!group.targets.length) continue;
      let page = this.pages.get(group);
      if (!page) this.pages.set(group, page = new ModelPage());
      page.idle = 0;
      page.layout(group.targets, !this.owner._lowGraphics);
      this.render(group, page.target, page.views, page);
      for (let i = 0; i < group.targets.length; i++) {
        const body = group.targets[i], view = page.views[i];
        present(body, view, view.frame.width, this.owner._night);
        // A queued page is presented before the world draw. Toggling both
        // objects off and on in between dirties Pixi's whole instruction list.
        if (!updateUprightUnitSprite(this.owner, body, null, crop)) {
          body.sprite.visible = true;
          if (body.uprightMesh) body.uprightMesh.visible = false;
          if (body.uprightGlowMesh) body.uprightGlowMesh.visible = false;
        }
      }
    }
  }

  clearTargets() {
    for (const page of this.pages.values()) page.destroy();
    this.pages.clear();
    for (const pool of this.pools.values()) for (const texture of pool.textures) texture.destroy(true);
    this.pools.clear();
  }

  destroy() {
    this.root.destroy({ children: true });
    this.clearTargets();
    this.gpu.destroy();
  }
}
