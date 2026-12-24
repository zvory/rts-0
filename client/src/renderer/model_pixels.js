// One texture sample per world pixel. Camera zoom and display density only
// affect how Pixi presents the finished sprites.
export function modelPixels(span) {
  return Math.max(1, Math.round(span));
}

export function bodyPixels(body) {
  return modelPixels(body.modelSize * body.container.scale.x);
}

// A page belongs to one pose batch. Grow in whole rows and columns and reuse
// the views across frames, including changes of stance and unit order.
export class ModelPage {
  views = [];
  columns = 0;
  rows = 0;
  stride = 0;

  layout(bodies, antialias = true) {
    const columns = Math.ceil(Math.sqrt(bodies.length));
    const rows = Math.ceil(bodies.length / columns);
    let stride = this.stride;
    for (const body of bodies) stride = Math.max(stride, bodyPixels(body));
    if (columns > this.columns || rows > this.rows || stride > this.stride) {
      this.destroy();
      this.columns = Math.max(this.columns, columns);
      this.rows = Math.max(this.rows, rows);
      this.stride = stride;
      this.target = PIXI.RenderTexture.create({
        width: stride * this.columns, height: stride * this.rows,
        resolution: 1, antialias, scaleMode: "nearest",
      });
    }
    for (let i = 0; i < bodies.length; i++) {
      const size = bodyPixels(bodies[i]);
      if (this.views[i]?.frame.width === size) continue;
      this.views[i]?.destroy(false);
      this.views[i] = new PIXI.Texture({
        source: this.target.source,
        frame: new PIXI.Rectangle(i % this.columns * stride, Math.floor(i / this.columns) * stride, size, size),
      });
    }
  }

  destroy() {
    for (const view of this.views) view.destroy(false);
    this.views.length = 0;
    this.target?.destroy(true);
    this.target = null;
  }
}
