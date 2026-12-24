import { drawWorld } from "./world_projection.js";
// Full-battlefield plane; the HUD and marquee stay in screen space.
// Overscan prevents missing terrain at the far corners after perspective projection.
import { prepareTiltProjection, projectTiltPoint } from "../camera_tilt.js";

// The camera uses a virtual 2w × 2h sheet. Its far edge is the widest,
// and both side edges are straight, so two opposite corners bound the view.
export function visibleSheet(w, h, degrees, resolution) {
  const projection = prepareTiltProjection({ viewW: w, viewH: h, mapTilt: degrees });
  const far = projectTiltPoint(projection, { x: 0, y: 0 }, true);
  const near = projectTiltPoint(projection, { x: w, y: h }, true);
  // Allow for interpolation across mesh triangles and linear texture filtering.
  // Snap the crop to physical texels on the original sheet, even at fractional DPR.
  const padX = w / 1000 + 2 / resolution;
  const padY = h / 1000 + 2 / resolution;
  const left = Math.floor((w / 2 + far.x - padX) * resolution);
  const right = Math.ceil((w * 1.5 - far.x + padX) * resolution);
  const top = Math.floor((h / 2 + far.y - padY) * resolution);
  const bottom = Math.ceil((h / 2 + near.y + padY) * resolution);
  return {
    x: left / resolution, y: top / resolution,
    width: (right - left) / resolution, height: (bottom - top) / resolution,
  };
}

// Buildings test the same sheet separately, including during camera pans.
// Keep a single crop by viewport; the camera position only affects corners.
let lastCrop;

// The sheet encloses both the direct camera frustum and the fallback texture.
// Test the entire prewarped quad against one side, allowing a physical pixel
// for rounding. Keep drawing when a corner crosses the camera horizon.
export function outsideSheet(renderer, corners, crop = null) {
  const { screen: { width, height }, resolution } = renderer.app.renderer;
  if (!corners) return false;
  if (crop == null) {
    const tilt = renderer._mapTiltDegrees;
    if (!lastCrop || lastCrop.width !== width || lastCrop.height !== height ||
        lastCrop.resolution !== resolution || lastCrop.tilt !== tilt) {
      lastCrop = { width, height, resolution, tilt, crop: visibleSheet(width, height, tilt, resolution) };
    }
    crop = lastCrop.crop;
  }
  const left = crop.x - width / 2, top = crop.y - height / 2;
  const pad = 1 / resolution;
  // Reject only when every corner is beyond a common padded edge.
  let edges = 0b1111;
  for (const { x, y } of corners) {
    if (!(y < 3.5 * height)) return false;
    edges &= (x < left - pad ? 1 : 0) | (y < top - pad ? 2 : 0) |
      (x > left + crop.width + pad ? 4 : 0) | (y > top + crop.height + pad ? 8 : 0);
    if (!edges) return false;
  }
  return true;
}

export class MapTiltPresentation {
  constructor(app) {
    this.app = app;
    this.texture = null;
    this.mesh = null;
  }

  layout(w, h, degrees, resolution) {
    const crop = visibleSheet(w, h, degrees, resolution);
    const { width, height } = crop;
    if (!this.texture) {
      this.texture = PIXI.RenderTexture.create({ width, height, resolution });
      this.mesh = new PIXI.PerspectiveMesh({ texture: this.texture, verticesX: 32, verticesY: 32 });
      this.app.stage.addChildAt(this.mesh, 0);
      this.fullUvs = this.mesh.geometry.uvs;
    } else if (this.texture.width !== width || this.texture.height !== height
      || this.texture.source.resolution !== resolution) {
      // Keep the source alive: Pixi caches bind groups for this presented texture.
      this.texture.resize(width, height, resolution);
    }
    // Retain the full plane's triangle positions and diagonals. Rebuilding the
    // mesh on just the crop moves the interpolation grid and shifts unit edges.
    const projection = prepareTiltProjection({ viewW: w, viewH: h, mapTilt: degrees });
    const project = (x, y) => {
      const point = projectTiltPoint(projection, { x: w / 2 + x, y: h / 2 + y });
      return [point.x, point.y];
    };
    this.mesh.setCorners(...project(-w, -h), ...project(w, -h),
      ...project(w, h), ...project(-w, h));
    const uvs = new Float32Array(this.fullUvs.length);
    for (let i = 0; i < uvs.length; i += 2) {
      uvs[i] = (this.fullUvs[i] * 2 * w - crop.x) / width;
      uvs[i + 1] = (this.fullUvs[i + 1] * 2 * h - crop.y) / height;
    }
    this.mesh.geometry.uvs = uvs;
    this.sheet = { w, h, degrees, resolution, crop };
  }

  present(world, degrees) {
    const { renderer } = this.app;
    const { width: w, height: h } = renderer.screen;
    const { resolution } = renderer;
    const sheet = this.sheet;
    if (!sheet || sheet.w !== w || sheet.h !== h || sheet.degrees !== degrees
      || sheet.resolution !== resolution) {
      this.layout(w, h, degrees, resolution);
    }
    const { x, y } = world;
    const { crop } = this.sheet;
    this.mesh.visible = true;
    world.position.set(x - crop.x, y - crop.y);
    world.visible = true;
    try {
      renderer.render({ container: world, target: this.texture, clear: true });
      world.visible = false;
      this.app.render();
    } finally {
      world.position.set(x, y);
      world.visible = true;
    }
  }

  destroy() {
    this.mesh?.destroy();
    this.texture?.destroy(true);
    this.sheet = null;
    this.fullUvs = null;
    this.mesh = null;
    this.texture = null;
  }
}

// Pixi normally clips filter inputs to the unprojected framebuffer. On a
// tilted map, visible ground extends beyond it. Bound the shared reveal
// filter to the visible sheet so distant units cannot allocate a map-sized
// texture. The outline layer has the same local coordinates as the world.
function drawProjectedWorld(renderer) {
  const layer = renderer.layers.concealmentUnitOutlines;
  const filter = renderer._concealmentUnitOutlineFilter;
  const bounds = layer.getLocalBounds();
  if (!(bounds.minX < bounds.maxX && bounds.minY < bounds.maxY)) return drawWorld(renderer);
  const { screen, resolution } = renderer.app.renderer;
  const crop = visibleSheet(screen.width, screen.height, renderer._mapTiltDegrees, resolution);
  const { x, y, scale } = renderer.world;
  const left = Math.max(bounds.minX, (crop.x - x) / scale.x);
  const top = Math.max(bounds.minY, (crop.y - y) / scale.y);
  const right = Math.min(bounds.maxX, (crop.x + crop.width - x) / scale.x);
  const bottom = Math.min(bounds.maxY, (crop.y + crop.height - y) / scale.y);
  if (right <= left || bottom <= top) return drawWorld(renderer);
  const previousArea = layer.filterArea;
  const previousClip = filter.clipToViewport;
  try {
    layer.filterArea = new PIXI.Rectangle(left, top, right - left, bottom - top);
    filter.clipToViewport = false;
    return drawWorld(renderer);
  } finally {
    layer.filterArea = previousArea;
    filter.clipToViewport = previousClip;
  }
}

export function presentBattlefield(renderer) {
  if (!renderer._mapTiltDegrees || !renderer._worldProjection) {
    renderer._projectionOrigin?.position.set(0, 0);
  }
  if (renderer._mapTiltDegrees) {
    if (renderer._worldProjection) return drawProjectedWorld(renderer);
    renderer._mapTiltPresentation ||= new MapTiltPresentation(renderer.app);
    renderer._mapTiltPresentation.present(renderer.world, renderer._mapTiltDegrees);
  } else {
    if (renderer._mapTiltPresentation?.mesh) renderer._mapTiltPresentation.mesh.visible = false;
    renderer.world.visible = true;
    renderer.app.render();
  }
}
