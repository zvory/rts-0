// Only refine already admitted units. Never introduce a target from renderer
// data or carry an outline across frames when the sprite fallback is active.
export function withModelOutlines(scene, outlines) {
  if (!(outlines instanceof Map) || !outlines.size || !scene) return scene;
  const proxies = scene.proxies.map(proxy => {
    const data = outlines.get(proxy.id);
    if (proxy.selectClass !== "unit" || !Array.isArray(data) || data.length !== 5 ||
        !data.every(Number.isFinite) || data[2] <= 0 || data[3] <= 0 || data[4] < 0) return proxy;
    return Object.freeze({ ...proxy, modelOutline: Object.freeze(data) });
  });
  return Object.freeze({ ...scene, proxies: Object.freeze(proxies) });
}

// The usual model path needs just a point and four bounds for the broad
// phase. Only survivors need the full polygons and overlap ranking.
export function modelClickMayContain(proxy, projection, point) {
  const [x, y, halfWidth, above, below] = proxy.modelOutline;
  const foot = projection.project({ x, y, heightPx: 0 });
  if (!(foot.depth > 0)) return false;
  const scale = projection.camera.framingScale / foot.depth;
  const width = halfWidth * scale;
  const pad = modelClickPadding(width);
  return Math.abs(point.x - foot.x) <= width + pad &&
    point.y >= foot.y - above * scale - pad && point.y <= foot.y + below * scale + pad;
}

const modelClickPadding = width => Math.max(4, width * 0.25);

export function projectModelClick(proxy, projection) {
  const [x, y, halfWidth, above, below] = proxy.modelOutline;
  const foot = projection.project({ x, y, heightPx: 0 });
  if (!(foot.depth > 0) || foot.clip === "behindCamera" || foot.clip === "outsideDepth") return null;
  const scale = projection.camera.framingScale / foot.depth;
  const width = halfWidth * scale;
  function rectangle(padding) {
    const dx = width + padding;
    const top = foot.y - above * scale - padding;
    const bottom = foot.y + below * scale + padding;
    const point = (x, y) => Object.freeze({ x, y, depth: foot.depth });
    return Object.freeze([
      point(foot.x - dx, top), point(foot.x + dx, top),
      point(foot.x + dx, bottom), point(foot.x - dx, bottom),
    ]);
  }
  return {
    screenDirectClickPolygon: rectangle(0),
    screenClickPolygon: rectangle(modelClickPadding(width)),
    clickMinScreenRadiusCssPx: 0,
    directClickMinScreenRadiusCssPx: 0,
  };
}
