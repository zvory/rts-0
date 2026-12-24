// Pixi 8.19 sprite batches accept quads without a display object per puff.
// Keep their native texture, transforms, color packing and draw order.
const bounds = { minX: -32, minY: -32, maxX: 32, maxY: 32 };
const exhaustPipe = {
  validateRenderable(run) { return run.count !== run.submitted; },
  updateRenderable(run) { run.submit(); },
  destroy() {},
};

export class ExhaustBatch {
  constructor(pixi, layer, renderer) {
    this.layer = layer;
    this.pixi = pixi;
    this.renderer = renderer;
    this.items = [];
    this.runs = [];
    this.used = 0;
    renderer.renderPipes.rtsExhaust = exhaustPipe;
  }

  // Another effect (e.g. a thrown sword) can enter the smoke layer between
  // pool expansions. Start a new run there instead of drawing across it.
  append(texture) {
    const P = this.pixi;
    let run = this.runs.at(-1);
    if (!run || this.layer.children.at(-1) !== run) {
      run = new P.Container();
      run.renderPipeId = "rtsExhaust";
      run.start = this.items.length;
      run.count = run.capacity = run.submitted = 0;
      run.submit = instructions => {
        const { batch, blendMode } = this.renderer.renderPipes;
        if (instructions) blendMode.pushBlendMode(run, run.groupBlendMode, instructions);
        const end = run.start + run.count;
        for (let i = run.start; i < end; ++i) {
          const quad = this.items[i];
          quad.transform.appendFrom(quad.local, run.groupTransform);
          quad.groupBlendMode = run.groupBlendMode;
          quad.groupColorAlpha = P.multiplyColors(quad.tint, run.groupColor)
            + ((Math.min(1, quad.alpha * run.groupAlpha) * 255 | 0) << 24);
          if (instructions) batch.addToBatch(quad, instructions);
          else quad._batcher.updateElement(quad);
        }
        if (instructions) blendMode.popBlendMode(instructions);
        run.submitted = run.count;
        run.didViewUpdate = false;
      };
      run.collectRenderablesSimple = run.submit;
      this.runs.push(run);
      this.layer.addChild(run);
    }
    run.capacity++;
    const item = new P.BatchableSprite();
    item.renderable = item;
    item.local = new P.Matrix();
    item.transform = new P.Matrix();
    item.roundPixels = this.renderer._roundPixels;
    item.bounds = bounds;
    item.texture = texture;
    this.items.push(item);
    return item;
  }

  push(texture, x, y, radius, tint, alpha) {
    const item = this.items[this.used++] ?? this.append(texture);
    item.local.set(radius / 32, 0, 0, radius / 32, x, y);
    item.tint = ((tint & 255) << 16) | (tint & 65280) | (tint >> 16);
    item.alpha = alpha;
  }

  finish() {
    for (const run of this.runs) {
      run.count = Math.max(0, Math.min(this.used - run.start, run.capacity));
      if (!run.count && !run.submitted || run.didViewUpdate) continue;
      if (run.parentRenderGroup) {
        run.didViewUpdate = true;
        run.parentRenderGroup.onChildViewUpdate(run);
      }
    }
  }

  destroy() {
    for (const run of this.runs) run.destroy();
    for (const item of this.items) item.destroy();
    this.items.length = this.runs.length = 0;
    delete this.renderer.renderPipes.rtsExhaust;
  }
}
