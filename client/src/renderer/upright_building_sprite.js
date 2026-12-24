import { visibleSheet } from "./map_tilt.js";
import { uprightBodyCorners } from "./upright_unit_sprite.js";

// The sheet encloses both the direct camera frustum and the fallback texture.
// Test the entire prewarped quad against one side, allowing a physical pixel
// for rounding. Keep drawing when a corner crosses the camera horizon.
function outsideSheet(renderer, corners) {
  const { screen: { width, height }, resolution } = renderer.app.renderer;
  // Camera depth is 1 - (y - height/2) * sin(tilt) / (3 * height).
  if (!corners || corners.some(p => !(p.y < 3.5 * height))) return false;
  const crop = visibleSheet(width, height, renderer._mapTiltDegrees, resolution);
  const left = crop.x - width / 2, top = crop.y - height / 2;
  const pad = 1 / resolution;
  return corners.every(p => p.x < left - pad) || corners.every(p => p.y < top - pad)
    || corners.every(p => p.x > left + crop.width + pad)
    || corners.every(p => p.y > top + crop.height + pad);
}

export function buildingOutsideView(renderer, instance) {
  const { container, modelSize, modelAnchor } = instance;
  const { screen: { width, height }, resolution } = renderer.app.renderer;
  const { world, _mapTiltDegrees: mapTilt } = renderer;
  const zoom = world.scale.x;
  const x = container.x * zoom + world.x, y = container.y * zoom + world.y;
  const span = modelSize * container.scale.x * zoom;
  const left = -span / 2, right = span / 2;
  const top = -modelAnchor * span, bottom = top + span;
  if (!mapTilt) {
    const pad = 1 / resolution;
    return x + right < -pad || x + left > width + pad || y + bottom < -pad || y + top > height + pad;
  }
  // A moving tool never changes its entire tile. Test the prewarped
  // corners again only when the tile or the camera projection changes.
  const last = instance.tileVisibility;
  if (last && last.x === x && last.y === y && last.span === span && last.top === top &&
      last.width === width && last.height === height && last.mapTilt === mapTilt &&
      last.resolution === resolution) return last.outside;
  const outside = outsideSheet(renderer, uprightBodyCorners({ viewW: width, viewH: height, mapTilt },
    { x: x - width / 2, y: y - height / 2 },
    [{x:left, y:top}, {x:right, y:top}, {x:right, y:bottom}, {x:left, y:bottom}]));
  instance.tileVisibility = { x, y, span, top, width, height, mapTilt, resolution, outside };
  return outside;
}

// Cancel the battlefield warp per atlas part, preserving animated pivots and paint order.
// The owning rig/container owns each mesh and releases it with its other children.
export function updateUprightBuildingSprite(renderer, container, record, enabled, anchor = container) {
  const sprite = record.display;
  if (record.uprightMesh) record.uprightMesh.visible = false;
  if (!enabled || !sprite.visible) return;
  const { width, height } = renderer.app.renderer.screen;
  const zoom = renderer.world.scale.x;
  const scale = container.scale.x;
  const origin = { x: anchor.x * zoom + renderer.world.x - width / 2,
    y: anchor.y * zoom + renderer.world.y - height / 2 };
  const frameWidth = sprite.texture.orig?.width ?? record.sprite?.frame.w ?? record.sprite?.frame.width;
  const frameHeight = sprite.texture.orig?.height ?? record.sprite?.frame.h ?? record.sprite?.frame.height;
  const cos = Math.cos(sprite.rotation), sin = Math.sin(sprite.rotation);
  const offsets = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => {
    const px = ((x - (sprite.anchor?.x || 0)) * frameWidth - (sprite.pivot?.x || 0)) * sprite.scale.x;
    const py = ((y - (sprite.anchor?.y || 0)) * frameHeight - (sprite.pivot?.y || 0)) * sprite.scale.y;
    return { x: ((sprite.x + px * cos - py * sin) * scale + container.x - anchor.x) * zoom,
      y: ((sprite.y + px * sin + py * cos) * scale + container.y - anchor.y) * zoom };
  });
  const corners = uprightBodyCorners({ viewW: width, viewH: height, mapTilt: renderer._mapTiltDegrees }, origin, offsets);
  if (!corners) return;
  if (anchor === container && outsideSheet(renderer, corners)) {
    sprite.visible = false;
    return;
  }
  if (!record.uprightMesh) {
    record.uprightMesh = new PIXI.PerspectiveMesh({ texture: sprite.texture, verticesX: 8, verticesY: 8 });
    const parent = sprite.parent;
    parent.addChildAt(record.uprightMesh, parent.children.indexOf(sprite) + 1);
  }
  const mesh = record.uprightMesh;
  mesh.texture = sprite.texture;
  mesh.tint = sprite.tint;
  mesh.alpha = sprite.alpha;
  mesh.blendMode = sprite.blendMode;
  mesh.visible = true;
  mesh.setCorners(...corners.flatMap(p => [
    ((p.x - origin.x) / zoom - container.x + anchor.x) / scale,
    ((p.y - origin.y) / zoom - container.y + anchor.y) / scale,
  ]));
  sprite.visible = false;
}
