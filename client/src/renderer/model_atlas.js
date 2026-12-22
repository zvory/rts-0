import { ModelOutline, supportVertices } from "./model_outline.js";

// The page cap bounds render-target memory. More units spill into additional
// pages in the same frame. Each tile retains the single-model world projection.
export function atlasSide(size, maxPixels) {
  return Math.min(15, Math.floor(Math.min(maxPixels, 4800) / size));
}

export class ModelAtlas {
  constructor(T, gpu, scene, camera, size, soilY = -Infinity) {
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
    this.rowStep = this.span / this.groundScale;
    const depth = this.rowStep * this.side + camera.far;
    this.camera.near = -depth;
    this.camera.far = depth;
    this.matrix = new T.Matrix4();
    this.inner = new T.Matrix4();
    this.batches = new Map();
    this.targets = [];
    this.pages = [];
    this.finalPage = null;
    this.pageIndex = 0;
  }

  push(root, kind, instance, entrenched = false, shadow = null) {
    if (this.targets.length === this.side ** 2) this.renderPage();
    const index = this.targets.length;
    const middle = (this.side - 1) / 2;
    const dx = (index % this.side - middle) * this.span;
    const dz = (Math.floor(index / this.side) - middle) * this.rowStep;
    this.targets.push(instance);
    root.updateMatrixWorld(true);
    this.outline.reset(entrenched);
    if (shadow) shadow.groundScale = this.groundScale;
    // Each builder has a stable mesh order, including hidden rounds and
    // flashes. Snapshot transforms and paint before the next infantry pose.
    let part = 0;
    root.traverse((mesh) => {
      if (!mesh.isMesh) return;
      const key = kind + ":" + part++ + (entrenched ? ":trench" : "");
      for (let p = mesh; p; p = p.parent) if (!p.visible) return;
      let batch = this.batches.get(key);
      if (!batch) {
        batch = this.createBatch(mesh, entrenched);
        this.batches.set(key, batch);
        this.scene.add(batch);
      }
      const count = mesh.isInstancedMesh ? mesh.count : 1;
      for (let i = 0; i < count; ++i) {
        const m = this.matrix.copy(mesh.matrixWorld);
        if (mesh.isInstancedMesh) {
          mesh.getMatrixAt(i, this.inner);
          m.multiply(this.inner);
        }
        if (batch.support) this.outline.add(batch.support, m);
        // Capture before atlas packing, while the animated part is still in model space.
        if (shadow && batch.castShadow) shadow.layer.addModelPart(batch.geometry, m.elements, shadow);
        m.elements[12] += dx;
        m.elements[14] += dz;
        batch.setColorAt(batch.count, mesh.material.color);
        batch.setMatrixAt(batch.count++, m);
      }
    });
    instance.modelBounds = this.outline.bounds;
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
    const width = cols * size, height = rows * size;
    camera.left = -side * span / 2;
    camera.top = side * span / 2;
    camera.right = camera.left + cols * span;
    camera.bottom = camera.top - rows * span;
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
    page.present(gpu.domElement, targets, cols, size);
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
    present(input, targets, cols, size) {
      if (width !== input.width || height !== input.height) {
        width = input.width;
        height = input.height;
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
        const texture = views[index] ??= new PIXI.Texture({
          source: sheet.source,
          frame: new PIXI.Rectangle(index % cols * size, Math.floor(index / cols) * size, size, size),
        });
        instance.sprite.texture = texture;
        if (instance.uprightMesh) instance.uprightMesh.texture = texture;
      });
    },
    destroy() {
      for (const view of views) view.destroy();
      sheet.destroy(true);
    },
  };
}
