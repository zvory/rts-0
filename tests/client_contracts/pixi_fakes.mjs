class FakeGraphics {
  constructor() {
    this.pivot = { set: (x = 0, y = x) => { this.pivotX = x; this.pivotY = y; } };
    this.position = { set: (x = 0, y = 0) => { this.x = x; this.y = y; } };
    this.scale = { set: (x = 1, y = x) => { this.scaleX = x; this.scaleY = y; } };
  }
  addChild(child) { (this.children ??= []).push(child); return child; }
  cacheAsTexture(options) { this.cachedTextureOptions = options; }
  clear() { return this; }
  stroke() { return this; }
  fill() { return this; }
  cut() { this.calls?.push?.(["cut"]); return this; }
  beginHole() {}
  endHole() {}
  endFill() {}
  poly() { return this; }
  circle() { return this; }
  ellipse() { return this; }
  rect() { return this; }
  roundRect() { return this; }
  moveTo() { return this; }
  lineTo() { return this; }
  closePath() { return this; }
  arc() {}
}

export class RecordingGraphics extends FakeGraphics {
  constructor() {
    super();
    this.calls = [];
  }
  stroke(style) {
    this.calls.push(["lineStyle", style?.width, style?.color, style?.alpha]);
    return this;
  }
  moveTo(x, y) {
    this.calls.push(["moveTo", x, y]);
    return this;
  }
  lineTo(x, y) {
    this.calls.push(["lineTo", x, y]);
    return this;
  }
  closePath() {
    this.calls.push(["closePath"]);
    return this;
  }
  fill(style) {
    this.calls.push(["beginFill", style?.color, style?.alpha]);
    return this;
  }
  beginHole() {
    this.calls.push(["beginHole"]);
  }
  endHole() {
    this.calls.push(["endHole"]);
  }
  clear() {
    this.calls.push(["clear"]);
    return this;
  }
  circle(x, y, radius) {
    this.calls.push(["drawCircle", x, y, radius]);
    return this;
  }
  ellipse(x, y, rx, ry) {
    this.calls.push(["drawEllipse", x, y, rx, ry]);
    return this;
  }
  arc(x, y, radius, start, end, anticlockwise) {
    this.calls.push(["arc", x, y, radius, start, end, anticlockwise]);
  }
  rect(x, y, width, height) {
    this.calls.push(["drawRect", x, y, width, height]);
    return this;
  }
  poly(points) {
    this.calls.push(["drawPolygon", points]);
    return this;
  }
  roundRect(x, y, width, height, radius) {
    this.calls.push(["drawRoundedRect", x, y, width, height, radius]);
    return this;
  }
}

export function installFakePixi() {
  const priorPixi = globalThis.PIXI;
  const priorWindow = globalThis.window;
  const priorOffscreenCanvas = globalThis.OffscreenCanvas;

  class FakeContainer {
    constructor() {
      this.children = [];
      this.position = { set: (x = 0, y = 0) => { this.x = x; this.y = y; } };
      this.scale = { set: (x = 1, y = x) => { this.scaleX = x; this.scaleY = y; } };
      this.visible = true;
    }
    addChild(...children) {
      for (const child of children) {
        this.children.push(child);
        child.parent = this;
      }
      return children[0];
    }
    addChildAt(child, index) {
      this.children.splice(index, 0, child);
      child.parent = this;
      return child;
    }
    setChildIndex(child, index) {
      this.removeChild(child);
      this.addChildAt(child, index);
    }
    removeChild(child) {
      this.children = this.children.filter((item) => item !== child);
      child.parent = null;
    }
    removeChildren() {
      const removed = this.children;
      for (const child of removed) child.parent = null;
      this.children = [];
      return removed;
    }
    destroy() {}
  }

  class PixiGraphics extends RecordingGraphics {
    constructor() {
      super();
      this.visible = true;
      this.alpha = 1;
    }
    destroy() {
      this.destroyed = true;
    }
  }

  class FakeText {
    constructor(options = {}) {
      this.text = options.text || "";
      this.style = options.style || {};
      this.visible = true;
      this.alpha = 1;
      this.position = { set: (x = 0, y = 0) => { this.x = x; this.y = y; } };
      this.scale = { set: (x = 1, y = x) => { this.scaleX = x; this.scaleY = y; } };
      this.anchor = { set: (x = 0, y = x) => { this.anchorX = x; this.anchorY = y; } };
    }
    destroy() {
      this.destroyed = true;
    }
  }

  class FakeApplication {
    constructor(options = {}) {
      this.options = options;
      this.renderCalls = 0;
      this.ticker = {
        started: false,
        startCalls: 0,
        stopCalls: 0,
        start: () => {
          this.ticker.started = true;
          this.ticker.startCalls += 1;
        },
        stop: () => {
          this.ticker.started = false;
          this.ticker.stopCalls += 1;
        },
      };
      this.stage = new FakeContainer();
      this.canvas = { style: {}, parentNode: null };
      this.renderer = {
        roundPixels: false,
        resize: (w, h) => {
          this.width = w;
          this.height = h;
        },
      };
    }
    async init(options = {}) {
      this.options = options;
    }
    render() {
      this.renderCalls += 1;
    }
    destroy() {
      this.destroyed = true;
    }
  }

  class FakeTexture {
    constructor(resource, options = {}) {
      this.resource = resource;
      this.options = options;
      this.updateCount = 0;
      this.sourceUpdateCount = 0;
      this.textureUpdateCount = 0;
      this.destroyed = false;
      this.source = {
        style: {},
        update: () => {
          this.updateCount += 1;
          this.sourceUpdateCount += 1;
        },
        destroy: () => {
          this.textureSourceDestroyed = true;
        },
      };
    }
    update() {
      this.updateCount += 1;
      this.textureUpdateCount += 1;
    }
    destroy(options) {
      this.destroyed = true;
      this.destroyOptions = options;
    }
    static from(resource, options = {}) {
      return new FakeTexture(resource, options);
    }
  }

  class FakeFilter {
    constructor(options = {}) {
      this.options = options;
      this.resources = options.resources || {};
      this.padding = 0;
    }
    destroy() { this.destroyed = true; }
  }

  class FakeGlProgram {
    constructor(options = {}) { this.options = options; }
    static from(options) { return new FakeGlProgram(options); }
  }

  class FakeUniformGroup {
    constructor(uniforms = {}) { this.uniforms = uniforms; }
  }

  class FakeRectangle {
    constructor(x = 0, y = 0, width = 0, height = 0) {
      this.x = x;
      this.y = y;
      this.width = width;
      this.height = height;
    }
  }

  class FakeSprite {
    constructor(texture) {
      this.texture = texture;
      this.visible = true;
      this.scale = { set: (x = 1, y = x) => { this.scaleX = x; this.scaleY = y; } };
      this.position = { set: (x = 0, y = 0) => { this.x = x; this.y = y; } };
      this.anchor = { set: (x = 0, y = x) => { this.anchorX = x; this.anchorY = y; } };
    }
    destroy(options) {
      this.destroyed = true;
      this.destroyOptions = options;
      if (options === true || options?.texture) {
        this.texture?.destroy?.(options);
      }
    }
  }

  globalThis.window = {
    ...(priorWindow || {}),
    devicePixelRatio: 1,
    innerWidth: 800,
    innerHeight: 600,
  };
  globalThis.PIXI = {
    Application: FakeApplication,
    Container: FakeContainer,
    Graphics: PixiGraphics,
    Text: FakeText,
    Texture: FakeTexture,
    BufferImageSource: class { constructor(options) { Object.assign(this, options); } destroy() {} },
    Assets: { load: async (resource) => FakeTexture.from(resource) },
    Rectangle: FakeRectangle,
    Sprite: FakeSprite,
    Filter: FakeFilter,
    BlurFilter: FakeFilter,
    AlphaFilter: FakeFilter,
    GlProgram: FakeGlProgram,
    UniformGroup: FakeUniformGroup,
    Geometry: class {
      constructor(options) { this.options = options; }
      destroy() { this.destroyed = true; }
    },
    Shader: { from(options) { return { options, destroy() { this.destroyed = true; } }; } },
    Mesh: class {
      constructor(options) { Object.assign(this, options); }
      destroy() { this.destroyed = true; }
    },
    SCALE_MODES: { NEAREST: "nearest" },
    TextureStyle: { defaultOptions: {} },
  };
  globalThis.OffscreenCanvas = class FakeOffscreenCanvas {
    constructor(width, height) {
      this.width = width;
      this.height = height;
      this.context = fakeCanvasContext(this);
    }
    getContext() { return this.context; }
  };

  return () => {
    if (priorPixi === undefined) delete globalThis.PIXI;
    else globalThis.PIXI = priorPixi;
    if (priorWindow === undefined) delete globalThis.window;
    else globalThis.window = priorWindow;
    if (priorOffscreenCanvas === undefined) delete globalThis.OffscreenCanvas;
    else globalThis.OffscreenCanvas = priorOffscreenCanvas;
  };
}

function fakeCanvasContext(canvas) {
  return {
    canvas,
    clipRects: [],
    clearRects: [],
    pendingRect: null,
    imageSmoothingEnabled: true,
    fillStyle: "",
    strokeStyle: "",
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    clearRect(x, y, width, height) { this.clearRects.push([x, y, width, height]); },
    fillRect() {},
    strokeRect() {},
    drawImage() {},
    putImageData() {},
    createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
    getImageData: (_x, _y, width = canvas.width, height = canvas.height) => ({
      data: new Uint8ClampedArray(width * height * 4),
    }),
    save() {},
    restore() {},
    setTransform() {},
    resetTransform() {},
    translate() {},
    rotate() {},
    scale() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    ellipse() {},
    rect(x, y, width, height) { this.pendingRect = [x, y, width, height]; },
    clip() { if (this.pendingRect) this.clipRects.push(this.pendingRect); },
    fill() {},
    stroke() {},
  };
}
