import { drawWorld } from "./world_projection.js";
// Experimental full-battlefield plane; the HUD and marquee stay in screen space.
// Overscan prevents missing terrain at the far corners after perspective projection.
import { tiltScreen } from "../camera_tilt.js";

// The camera uses a virtual 2w × 2h sheet. Its far edge is the widest,
// and both side edges are straight, so two opposite corners bound the view.
function visibleSheet(w, h, degrees, resolution) {
  const state = { viewW: w, viewH: h, mapTilt: degrees };
  const far = tiltScreen(state, { x: 0, y: 0 }, true);
  const near = tiltScreen(state, { x: w, y: h }, true);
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
    const state = { viewW: w, viewH: h, mapTilt: degrees };
    const project = (x, y) => {
      const point = tiltScreen(state, { x: w / 2 + x, y: h / 2 + y });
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

export function presentBattlefield(renderer) {
  try {
    if (renderer._mapTiltDegrees) {
      if (renderer._worldProjection) return drawWorld(renderer);
      renderer._mapTiltPresentation ||= new MapTiltPresentation(renderer.app);
      renderer._mapTiltPresentation.present(renderer.world, renderer._mapTiltDegrees);
    } else {
      // Retain the source until renderer teardown, including preference off/on cycles.
      if (renderer._mapTiltPresentation?.mesh) renderer._mapTiltPresentation.mesh.visible = false;
      renderer.world.visible = true;
      renderer.app.render();
    }
  } finally {
    // A failed Pixi instruction can bypass the last unit marker.
    renderer._directModels?.gpu.finish();
  }
}
