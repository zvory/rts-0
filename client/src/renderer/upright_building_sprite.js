import { uprightBodyCorners } from "./upright_unit_sprite.js";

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
