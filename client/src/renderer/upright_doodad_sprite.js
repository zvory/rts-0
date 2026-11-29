import { uprightBodyCorners } from "./upright_unit_sprite.js";
import { applyWorldYDepth } from "./world_y_depth.js";

// Prewarp tree art in its existing sorted layer; shadows remain on the ground plane.
export function updateUprightDoodadSprite(pixi, renderer, instance, inView) {
  const { display, record, manifest } = instance;
  if (instance.uprightMesh) instance.uprightMesh.visible = false;
  if (!inView || !renderer?._experimentalGraphicsEnabled || !renderer._mapTiltDegrees
    || !record.typeId.startsWith("tree.")) return;
  const { width, height } = renderer.app.renderer.screen;
  const zoom = renderer.world.scale.x;
  const anchor = { x: record.x * zoom + renderer.world.x - width / 2,
    y: record.y * zoom + renderer.world.y - height / 2 };
  const offsets = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => ({
    x: (x - 0.5) * display.width * zoom,
    y: (y - manifest.anchorY) * display.height * zoom,
  }));
  const corners = uprightBodyCorners({ viewW: width, viewH: height,
    mapTilt: renderer._mapTiltDegrees }, anchor, offsets);
  if (!corners) return;
  if (!instance.uprightMesh) {
    instance.uprightMesh = new pixi.PerspectiveMesh({ texture: display.texture, verticesX: 8, verticesY: 8 });
    display.parent.addChild(instance.uprightMesh);
  }
  const mesh = instance.uprightMesh;
  mesh.position.set(record.x, record.y);
  applyWorldYDepth(mesh, record);
  mesh.tint = display.tint;
  mesh.setCorners(...corners.flatMap(p => [(p.x - anchor.x) / zoom, (p.y - anchor.y) / zoom]));
  mesh.visible = true;
  display.visible = false;
}
