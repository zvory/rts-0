// Approximate each rigid part once with support vertices in the 26 face,
// edge and corner directions of a cube. Unlike a box, these points lie on
// the mesh even when a barrel and its carriage share a batch.
export function supportVertices(geometry) {
  const position = geometry.getAttribute("position");
  const indices = new Set();
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
    if (!x && !y && !z) continue;
    let best = -Infinity, index = -1;
    for (let i = 0; i < position.count; i++) {
      const dot = x * position.getX(i) + y * position.getY(i) + z * position.getZ(i);
      if (dot > best) {
        best = dot;
        index = i;
      }
    }
    if (index >= 0) indices.add(index);
  }
  return Float32Array.from([...indices].flatMap(i => [position.getX(i), position.getY(i), position.getZ(i)]));
}

// Accumulate an eight-sided convex outline in the model camera
// coordinates before projection. No framebuffer reads or per-vertex allocations.
export class ModelOutline {
  constructor(T, camera, soilY) {
    this.view = new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.depthScale = 1 / ((camera.right - camera.left) * camera.projectionMatrix.elements[10]);
    this.originZ = this.view.elements[14];
    this.transform = new T.Matrix4();
    this.soilY = soilY;
  }

  // A cached pose is reusable only from the same perspective. The lens
  // object is mutable, so keep the last sampled coefficients by value.
  begin(instance, entrenched, pose) {
    // Falling models and buildings never publish a unit click shape.
    // Undefined still means sample an uncached pose, and zero is a valid pose.
    if (pose === null) {
      this.bounds = instance.modelBounds = null;
      this.sampling = false;
      return;
    }
    const p = instance.perspective;
    if (pose !== undefined && instance.outlinePose === pose &&
        instance.outlineX === p?.x && instance.outlineY === p?.y && instance.outlineScale === p?.scale &&
        instance.outlineTrench === entrenched && instance.modelBounds) {
      this.bounds = instance.modelBounds;
      this.sampling = false;
      return;
    }
    instance.modelBounds = null;
    instance.outlinePose = pose;
    instance.outlineTrench = entrenched;
    instance.outlineX = p?.x;
    instance.outlineY = p?.y;
    instance.outlineScale = p?.scale;
    this.reset(entrenched, p);
  }

  reset(entrenched, perspective) {
    this.perspective = perspective;
    this.sampling = true;
    this.clip = entrenched ? this.soilY : -Infinity;
    this.bounds = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
  }

  add(points, matrix) {
    const m = this.transform.multiplyMatrices(this.view, matrix).elements;
    const w = matrix.elements;
    const b = this.bounds;
    // Keep all eight extrema local while scanning a rigid part. Publish them
    // once, preserving the original projection and clipping arithmetic.
    let minU = b[0], maxU = b[1], minV = b[2], maxV = b[3];
    let minSum = b[4], maxSum = b[5], minDiff = b[6], maxDiff = b[7];
    const p = this.perspective;
    const clip = this.clip;
    const px = p?.x, py = p?.y, scale = p?.scale;

    for (let i = 0; i < points.length; i += 3) {
      const x = points[i], y = points[i+1], z = points[i+2];
      if (clip !== -Infinity && w[1]*x + w[5]*y + w[9]*z + w[13] < clip) continue;
      let u = (m[0]*x + m[4]*y + m[8]*z + m[12]) / 2;
      let v = -(m[1]*x + m[5]*y + m[9]*z + m[13]) / 2;
      if (p) {
        const depth = (m[2]*x + m[6]*y + m[10]*z + m[14] - this.originZ) * this.depthScale;
        const divisor = Math.max(.01, 1 - depth * scale);
        u = (u + px * depth) / divisor;
        v = (v + py * depth) / divisor;
      }
      u += .5;
      v += .5;
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
      minV = Math.min(minV, v);
      maxV = Math.max(maxV, v);
      minSum = Math.min(minSum, u+v);
      maxSum = Math.max(maxSum, u+v);
      minDiff = Math.min(minDiff, u-v);
      maxDiff = Math.max(maxDiff, u-v);
    }
    b[0] = minU; b[1] = maxU;
    b[2] = minV; b[3] = maxV;
    b[4] = minSum; b[5] = maxSum;
    b[6] = minDiff; b[7] = maxDiff;
  }
}

// 64 directions keep a long hull within a few pixels as it turns.
export function outlineDirection(angle) {
  return Math.round(angle * (32 / Math.PI)) & 63;
}

export function recordModelOutline(renderer, entity, instance) {
  if (!renderer._modelOutlines || entity.shotReveal || entity.visionOnly) return;
  const { container, modelAnchor, modelSize, modelBounds: bounds } = instance;
  if (!bounds || !(bounds[0] < bounds[1] && bounds[2] < bounds[3])) return;
  const span = modelSize * container.scale.x;
  // Click bounds use the uncropped square projection. Keep the actual foot
  // registration so the presented camera can apply its own tilt/depth.
  renderer._modelOutlines.set(entity.id, [
    container.x, container.y, span, 0.5, modelAnchor, ...bounds,
  ]);
}
