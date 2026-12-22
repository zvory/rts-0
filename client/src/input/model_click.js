// Only refine already admitted units. Never introduce a target from renderer
// data or carry an outline across frames when the sprite fallback is active.
export function withModelOutlines(scene, outlines) {
  if (!(outlines instanceof Map) || !outlines.size || !scene) return scene;
  const proxies = scene.proxies.map(proxy => {
    const data = outlines.get(proxy.id);
    if (proxy.selectClass !== "unit" || !Array.isArray(data) || data.length !== 13 ||
        !data.every(Number.isFinite) || data[2] <= 0 || data[5] >= data[6] || data[7] >= data[8]) return proxy;
    return Object.freeze({ ...proxy, modelOutline: Object.freeze(data) });
  });
  return Object.freeze({ ...scene, proxies: Object.freeze(proxies) });
}

export function projectModelClick(proxy, projection) {
  const [x, y, span, ax, ay, left, right, top, bottom, minSum, maxSum, minDiff, maxDiff] = proxy.modelOutline;
  const foot = projection.project({ x, y, heightPx: 0 });
  if (!(foot.depth > 0) || foot.clip === "behindCamera" || foot.clip === "outsideDepth") return null;
  const scale = projection.camera.framingScale / foot.depth;
  const size = span * scale;
  const originX = foot.x - ax * size, originY = foot.y - ay * size;
  // Intersect consecutive axis and diagonal support lines. Move all eight
  // edges outward by the same CSS distance, independent of device resolution.
  function polygon(padding) {
    const p = padding / size, diagonal = Math.SQRT2 * p;
    const l = left - p, r = right + p, t = top - p, b = bottom + p;
    const lo = minSum - diagonal, hi = maxSum + diagonal;
    const min = minDiff - diagonal, max = maxDiff + diagonal;
    const point = (u, v) => Object.freeze({ x: originX + u * size, y: originY + v * size, depth: foot.depth });
    return Object.freeze([
      point(lo - t, t), point(max + t, t), point(r, r - max), point(r, hi - r),
      point(hi - b, b), point(min + b, b), point(l, l - min), point(l, lo - l),
    ]);
  }
  const halo = Math.max(3, (right - left) * size * 0.1);
  return {
    screenDirectClickPolygon: polygon(0),
    screenClickPolygon: polygon(halo),
    // A separate circle at the ground anchor could reach below boots or trench cover.
    clickMinScreenRadiusCssPx: 0,
    directClickMinScreenRadiusCssPx: 0,
  };
}
