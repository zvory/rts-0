import { sync, writeColor } from "./resident_stream.js";
import { ModelOutline, supportVertices } from "./model_outline.js";

// Bound per-draw palette memory. The renderer opens another group when full.
const SHADOW_SIDE = 15;
export const MODEL_BATCH_CAPACITY = SHADOW_SIDE ** 2;

export class ModelBatches {
  constructor(T, scene, camera, size, soilY = -Infinity, mergeGeometries) {
    this.mergeGeometries = mergeGeometries;
    this.outline = new ModelOutline(T, camera, soilY);
    this.T = T;
    this.scene = scene;
    this.camera = camera;
    this.size = size;
    this.capacity = MODEL_BATCH_CAPACITY;
    this.groundScale = Math.sin(-camera.rotation.x);
    this.selfShadow = false;
    this.offsets = null;
    this.matrix = new T.Matrix4();
    this.inner = new T.Matrix4();
    this.batches = new Map();
    // Pages retain past construction stages and unit families. Record only
    // the batches receiving a first instance this frame for stream updates.
    this.active = [];
    this.plans = new WeakMap();
    this.targets = [];
  }

  begin(instance, entrenched, pose, shadow) {
    const index = this.targets.length;
    if (index >= this.capacity) throw new RangeError("Model batch is full");
    this.targets.push(instance);
    this.outline.begin(instance, entrenched, pose);
    if (shadow) shadow.groundScale = this.groundScale;
    // Only directional self-shading needs spatial separation. The screen
    // shader removes these offsets, and terrain casts use local coordinates.
    if (!this.selfShadow || this.capacity === 1) return;
    if (!this.shadowGrid) {
      const span = this.camera.right - this.camera.left;
      const side = Math.sqrt(this.capacity);
      const mid = (side - 1) / 2;
      this.shadowGrid = Array.from({ length: this.capacity }, (_, i) => [
        (i % side - mid) * span,
        (Math.floor(i / side) - mid) * span / this.groundScale,
      ]);
    }
    this.offsets = this.shadowGrid;
    return this.offsets[index];
  }

  // A visible part may skip models, or repeat a model for every tread shoe.
  register(batch, row, copies = 1) {
    if (row === 0) {
      this.active.push(batch);
      batch.directCopies = copies;
      batch.directSlots ??= batch.streamOwner
        ? batch.streamOwner.directSlots
        : new Uint16Array(batch.instanceMatrix.count / copies);
    }
    if (!batch.streamOwner) batch.directSlots[row] = this.targets.length - 1;
  }

  push(root, kind, instance, entrenched = false, shadow = null, pose, articulated = false) {
    const offset = this.begin(instance, entrenched, pose, shadow);
    // Vehicles reuse the stage but swap its child. Infantry poses the
    // same root repeatedly. Each builder fixes its hierarchy at creation.
    if (root.baked && !articulated) {
      root.baked.push(this, kind, entrenched, shadow);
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
      if (item.pivotOwner) {
        mesh.matrixWorld.copy(item.pivotOwner.node.matrixWorld);
      } else {
        if (mesh.matrixAutoUpdate) mesh.updateMatrix();
        if (item.parent) mesh.matrixWorld.multiplyMatrices(item.parent.node.matrixWorld, mesh.matrix);
        else mesh.matrixWorld.copy(mesh.matrix);
      }
      if (!mesh.isMesh) continue;
      let batch = item[slot];
      if (!batch) {
        const part = mesh.userData.batchPart;
        const id = part?.copies > 1 ? "shared" + part.id : item.part;
        const key = kind + ":" + id + (entrenched ? ":trench" : "");
        batch = this.batches.get(key);
        if (!batch) {
          batch = this.createBatch(mesh, entrenched);
          if (item.pivotOwner) {
            batch.streamOwner = item.pivotOwner[slot];
            batch.instanceMatrix = batch.streamOwner.instanceMatrix;
          }
          this.batches.set(key, batch);
          this.scene.add(batch);
        }
        // Flash-mask writes depend on part order. Keep one shadow key per
        // source part and page even when the color pass combines them.
        if (part || kind === "rocket_launcher") {
          item.shadowGeometry = {
            attributes: batch.geometry.attributes, index: batch.geometry.index,
            // Pages pose the same scratch rig, including its unique beveled panels.
            shadowShape: part ?? mesh.geometry,
          };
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
        if (shadow && batch.castShadow) shadow.layer.addModelPart(item.shadowGeometry ?? batch.geometry, e, shadow);
        const row = batch.count++;
        this.register(batch, row);
        writeColor(colors, row, color);
        if (batch.streamOwner) continue;
        m.toArray(matrices, row * 16);
        if (offset) {
          matrices[row*16+12] = e[12] + offset[0];
          matrices[row*16+14] = e[14] + offset[1];
        }
      }
    }
    instance.modelBounds = this.outline.bounds;
  }

  compile(source, root, kind) {
    const slots = [];
    let part = 0;
    function visit(node, parent) {
      const item = { node, parent, part: node.isMesh ? part++ : -1, visible: true,
        normal: null, trench: null, pivotOwner: null };
      // Baked building siblings on one pivot always have identical matrices
      // and active rows. Keep individual draws, colors and shadow geometry.
      if (node.userData.buildingPivot && parent) {
        item.pivotOwner = parent.pivot ?? null;
        parent.pivot ??= item;
      }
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
    const copies = mesh.isInstancedMesh ? mesh.count : mesh.userData.batchPart?.copies ?? 1;
    const capacity = this.capacity * copies;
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
    batch.visible = false;
    batch.frustumCulled = false;
    batch.castShadow = mesh.castShadow;
    batch.receiveShadow = mesh.receiveShadow;
    return batch;
  }

  prepareBatches() {
    for (const batch of this.active) {
      batch.visible = true;
      if (!batch.streamOwner && !batch.fixedMatrix) sync(batch.instanceMatrix, batch.count);
      if (!batch.fixedColor && batch.instanceColor) sync(batch.instanceColor, batch.count);
    }
    return this.active;
  }

  reset() {
    this.targets.length = 0;
    this.offsets = null;
    for (const batch of this.active) {
      batch.count = 0;
      batch.visible = false;
    }
    this.active.length = 0;
  }

  destroy() {
    for (const batch of this.batches.values()) {
      batch.removeFromParent();
      batch.geometry.dispose();
      batch.material.dispose();
      batch.dispose();
    }
    this.active.length = 0;
    this.batches.clear();
    this.targets.length = 0;
  }
}
