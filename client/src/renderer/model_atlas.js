import { ModelOutline, supportVertices } from "./model_outline.js";

// The page cap bounds render-target memory. More units spill into additional
// pages in the same frame. Each tile retains the single-model world projection.
export function atlasSide(size, maxPixels) {
  return Math.min(15, Math.floor(Math.min(maxPixels, 4800) / size));
}

export class ModelAtlas {
  constructor(T, gpu, scene, camera, size, soilY = -Infinity, mergeGeometries) {
    this.mergeGeometries = mergeGeometries;
    this.outline = new ModelOutline(T, camera, soilY);
    this.T = T;
    this.gpu = gpu;
    this.scene = scene;
    this.size = size;
    const gl = gpu.getContext();
    this.side = atlasSide(size, Math.min(gpu.capabilities.maxTextureSize,
      gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), ...gl.getParameter(gl.MAX_VIEWPORT_DIMS)));
    if (!this.side) throw new Error("Model tile exceeds GPU limits");
    this.camera = camera.clone();
    this.span = camera.right - camera.left;
    // Keep the page on the XZ ground plane so every model sees the same
    // trench height, sun direction and shadow receiver.
    this.groundScale = Math.sin(-camera.rotation.x);
    this.texel = this.span / size;
    this.rowStep = this.span / this.groundScale;
    const depth = this.rowStep * this.side + camera.far;
    this.camera.near = -depth;
    this.camera.far = depth;
    this.matrix = new T.Matrix4();
    this.inner = new T.Matrix4();
    this.batches = new Map();
    this.plans = new WeakMap();
    this.targets = [];
    this.pages = [];
    this.finalPage = null;
    this.pageIndex = 0;
  }

  positionTile(instance) {
    if (this.layout) {
      const rect = instance.packedTile;
      this.tileDx = (rect.x + rect.width / 2 - this.layout.limit / 2) * this.texel;
      this.tileDz = (rect.y + rect.top - this.layout.limit / 2) * this.texel / this.groundScale;
    } else {
      const middle = (this.side - 1) / 2;
      this.tileDx = (this.targets.length % this.side - middle) * this.span;
      this.tileDz = (Math.floor(this.targets.length / this.side) - middle) * this.rowStep;
    }
  }

  push(root, kind, instance, entrenched = false, shadow = null, pose, articulated = false) {
    if (this.targets.length === this.side ** 2) this.renderPage();
    this.positionTile(instance);
    const dx = this.tileDx, dz = this.tileDz;
    this.targets.push(instance);
    this.outline.begin(instance, entrenched, pose);
    if (shadow) shadow.groundScale = this.groundScale;
    // Vehicles reuse the stage but swap its child. Infantry poses the
    // same root repeatedly. Each builder fixes its hierarchy at creation.
    if (root.baked && !articulated) {
      root.baked.push(this, kind, entrenched, shadow, dx, dz);
      instance.modelBounds = this.outline.bounds;
      return;
    }
    const source = instance.model?.root ?? root;
    const plan = this.plans.get(source);
    const slots = plan?.kind === kind ? plan.slots : this.compile(source, root, kind);
    const slot = entrenched ? "trench" : "normal";
    for (let n = 0; n < slots.length; n++) {
      const item = slots[n];
      const mesh = item.node;
      item.visible = mesh.visible && (!item.parent || item.parent.visible);
      if (!item.visible) continue;
      if (mesh.matrixAutoUpdate) mesh.updateMatrix();
      if (item.parent) mesh.matrixWorld.multiplyMatrices(item.parent.node.matrixWorld, mesh.matrix);
      else mesh.matrixWorld.copy(mesh.matrix);
      if (!mesh.isMesh) continue;
      let batch = item[slot];
      if (!batch) {
        const key = kind + ":" + item.part + (entrenched ? ":trench" : "");
        batch = this.batches.get(key);
        if (!batch) {
          batch = this.createBatch(mesh, entrenched);
          this.batches.set(key, batch);
          this.scene.add(batch);
        }
        item[slot] = batch;
      }
      const count = mesh.isInstancedMesh ? mesh.count : 1;
      const color = mesh.material.color;
      const colors = batch.instanceColor.array;
      const matrices = batch.instanceMatrix.array;
      for (let i = 0; i < count; ++i) {
        let m = mesh.matrixWorld;
        if (mesh.isInstancedMesh) {
          mesh.getMatrixAt(i, this.inner);
          m = this.matrix.multiplyMatrices(m, this.inner);
        }
        if (this.outline.sampling && batch.support) this.outline.add(batch.support, m);
        const e = m.elements;
        if (shadow && batch.castShadow) shadow.layer.addModelPart(batch.geometry, e, shadow);
        const row = batch.count++;
        const c = row * 3;
        colors[c] = color.r;
        colors[c+1] = color.g;
        colors[c+2] = color.b;
        // Add tile offsets before rounding the translation to float32.
        const j = row * 16;
        for (let k = 0; k < 12; k++) matrices[j+k] = e[k];
        matrices[j+12] = e[12] + dx;
        matrices[j+13] = e[13];
        matrices[j+14] = e[14] + dz;
        matrices[j+15] = e[15];
      }
    }
    instance.modelBounds = this.outline.bounds;
  }

  compile(source, root, kind) {
    const slots = [];
    let part = 0;
    function visit(node, parent) {
      const item = { node, parent, part: node.isMesh ? part++ : -1, visible: true,
        normal: null, trench: null };
      slots.push(item);
      for (const child of node.children) visit(child, item);
    }
    visit(root, null);
    this.plans.set(source, { kind, slots });
    return slots;
  }

  createBatch(mesh, entrenched) {
    // Source instances may die while the batch stays live for other units.
    const material = mesh.material.clone();
    material.color.set(0xffffff);
    material.onBeforeCompile = mesh.material.onBeforeCompile;
    material.customProgramCacheKey = mesh.material.customProgramCacheKey;
    material.userData.entrenched = entrenched;
    const capacity = this.side ** 2 * (mesh.isInstancedMesh ? mesh.count : 1);
    const batch = new this.T.InstancedMesh(mesh.geometry.clone(), material, capacity);
    batch.setColorAt(0, mesh.material.color); // Allocate Three’s instanceColor buffer once.
    // Exclude transient emissive flashes and transparent effects.
    // Static builder tags apply to an entire attachment, including nested parts.
    let pickable = !material.isMeshBasicMaterial && !material.transparent;
    for (let part = mesh; pickable && part; part = part.parent) {
      if (part.userData.excludeFromPicking) pickable = false;
    }
    if (pickable) batch.support = supportVertices(batch.geometry);
    batch.count = 0;
    batch.frustumCulled = false;
    batch.castShadow = mesh.castShadow;
    batch.receiveShadow = mesh.receiveShadow;
    return batch;
  }

  renderPage(final = false) {
    const { targets, camera, gpu, size, span, side } = this;
    if (!targets.length) return;
    const cols = Math.min(side, targets.length);
    const rows = Math.ceil(targets.length / side);
    const width = this.layout?.width ?? cols * size;
    const height = this.layout?.height ?? rows * size;
    camera.left = -side * span / 2;
    camera.top = side * span / 2;
    camera.right = camera.left + (this.layout ? width * this.texel : cols * span);
    camera.bottom = camera.top - (this.layout ? height * this.texel : rows * span);
    camera.updateProjectionMatrix();
    if (gpu.domElement.width !== width || gpu.domElement.height !== height) gpu.setSize(width, height, false);
    for (const batch of this.batches.values()) {
      batch.visible = batch.count > 0;
      if (batch.visible) batch.instanceMatrix.needsUpdate = batch.instanceColor.needsUpdate = true;
    }
    gpu.render(this.scene, camera);
    // The last page (normally the only one) stays on the Three canvas.
    // Earlier pages need their own backing since the next draw overwrites it.
    const page = final
      ? (this.finalPage ??= createPage(gpu.domElement, true))
      : (this.pages[this.pageIndex++] ??= createPage(new OffscreenCanvas(width, height), false));
    page.present(gpu.domElement, targets, cols, size, this.layout);
    this.resetPage();
  }

  resetPage() {
    this.targets.length = 0;
    for (const batch of this.batches.values()) batch.count = 0;
  }

  flush() {
    try {
      this.renderPage(true);
    } finally {
      this.resetPage();
      this.pageIndex = 0;
    }
  }

  destroy() {
    this.finalPage?.destroy();
    this.finalPage = null;
    for (const page of this.pages) page.destroy();
    for (const batch of this.batches.values()) {
      batch.removeFromParent();
      batch.geometry.dispose();
      batch.material.dispose();
      batch.dispose();
    }
    this.batches.clear();
    this.pages.length = this.targets.length = 0;
  }
}

function createPage(canvas, direct) {
  const bitmap = direct ? null : canvas.getContext("bitmaprenderer");
  const context = direct || bitmap ? null : canvas.getContext("2d");
  let width = canvas.width, height = canvas.height;
  const sheet = PIXI.Texture.from(canvas);
  sheet.source.scaleMode = "nearest";
  const views = [];
  return {
    present(input, targets, cols, size, layout) {
      if (width !== input.width || height !== input.height) {
        width = input.width;
        height = input.height;
        if (!direct) { canvas.width = width; canvas.height = height; }
        sheet.source.resize(width, height);
        for (const view of views) view.update();
      }
      if (bitmap) bitmap.transferFromImageBitmap(input.transferToImageBitmap());
      else if (context) {
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.drawImage(input, 0, 0);
      }
      sheet.source.update();
      targets.forEach((instance, index) => {
        const tile = layout && instance.packedTile;
        const tileWidth = tile ? tile.width : size;
        const tileHeight = tile ? tile.height : size;
        const x = tile ? tile.x : index % cols * tileWidth;
        const y = tile ? tile.y : Math.floor(index / cols) * tileHeight;
        const texture = views[index] ??= new PIXI.Texture({
          // A sprite can keep the same texture while its atlas slot moves
          // or changes size. Notify attached views even on identity reuse.
          dynamic: true,
          source: sheet.source,
          frame: new PIXI.Rectangle(x, y, tileWidth, tileHeight),
        });
        const rect = texture.frame;
        if (rect.x !== x || rect.y !== y || rect.width !== tileWidth || rect.height !== tileHeight) {
          rect.x = x;
          rect.y = y;
          rect.width = tileWidth;
          rect.height = tileHeight;
          texture.updateUvs();
          texture.update();
        }
        instance.sprite.texture = texture;
        if (instance.itemGlow) instance.itemGlow.texture = texture;
        if (instance.uprightGlowMesh) instance.uprightGlowMesh.texture = texture;
        if (instance.uprightMesh) instance.uprightMesh.texture = texture;
      });
    },
    destroy() {
      for (const view of views) view.destroy();
      sheet.destroy(true);
    },
  };
}
