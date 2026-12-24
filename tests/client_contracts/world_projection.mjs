import assert from "node:assert/strict";
import { installWorldProjection, drawWorld } from "../../client/src/renderer/world_projection.js";
import { outsideSheet, presentBattlefield, visibleSheet } from "../../client/src/renderer/map_tilt.js";
import { tiltScreen } from "../../client/src/camera_tilt.js";
import { uprightBodyCorners, uprightRectCorners } from "../../client/src/renderer/upright_unit_sprite.js";

for (const mapTilt of [0, 22.5, 45]) {
  const view = { viewW: 1920, viewH: 1080, mapTilt };
  const offsets = [{ x: -7.1, y: -35 }, { x: 9, y: -35 }, { x: 9, y: 7.4 }, { x: -7.1, y: 7.4 }];
  for (const y of [-120, 540, 980, 5600]) {
    assert.deepEqual(uprightRectCorners(view, 857.3, y, -7.1, 9, -35, 7.4),
      uprightBodyCorners(view, { x: 857.3, y }, offsets));
  }
  for (const resolution of [1, 1.5, 2]) {
    const screen = { width: view.viewW, height: view.viewH };
    const owner = { _mapTiltDegrees: mapTilt, app: { renderer: { screen, resolution } } };
    const crop = visibleSheet(screen.width, screen.height, mapTilt, resolution);
    const left = crop.x - screen.width / 2 - 1 / resolution;
    const far = { x: left - .01, y: 0 };
    assert.equal(outsideSheet(owner, [far, far, far, far]), true);
    assert.equal(outsideSheet(owner, [far, far, far, { x: left, y: 0 }]), false);
    assert.equal(outsideSheet(owner, [far, far, far, { x: far.x, y: 3.5 * screen.height }]), false);
    assert.equal(outsideSheet(owner, [far, far, far, { x: 0, y: -1e4 }]), false);
  }
}

const previous = globalThis.PIXI;
globalThis.PIXI = { VERSION: "8.19.0", RenderContainer: class {
  constructor({ render }) { this.render = render; }
} };
try {
  let boundary, uniform;
  const target = { isRoot: true };
  const program = { vertex: "void main() {}" };
  const shader = {
    _createProgramData(p) {
      assert.match(p.vertex, /void rtsVertex/);
      return this.data = { program: {} };
    },
    _getProgramData() { return this.data; },
    _setProgram() {},
  };
  const renderer = {
    context: { webGLVersion: 2 }, screen: { width: 240, height: 160 },
    renderTarget: { renderTarget: target }, shader,
    gl: {
      getUniformLocation: () => 1,
      uniform2f(_, x, y) { uniform = [x, y]; },
    },
  };
  const app = { renderer, stage: { addChild(child) { boundary = child; } } };
  const camera = installWorldProjection(app);
  shader._createProgramData(program);
  assert.equal(program.vertex, "void main() {}");
  const world = { x: 140, y: 110, position: { set(x, y) { Object.assign(world, { x, y }); } } };
  const origin = { x: 0, y: 0, position: {
    set(x, y) { Object.assign(origin, { x, y }); },
  } };
  for (const mapTilt of [0, 35, 45]) {
    const owner = { app, world, _projectionOrigin: origin, _worldProjection: camera, _mapTiltDegrees: mapTilt };
    app.render = () => {
      assert.deepEqual([world.x + origin.x, world.y + origin.y], [20, 30]);
      shader._setProgram(program);
      const [cos, coefficient] = uniform;
      const projected = tiltScreen({ mapTilt, viewW: 240, viewH: 160 }, { x: 30, y: 46 });
      const w = 1 + 34 / 80 * coefficient;
      assert.ok(Math.abs(120 - 90 / w - projected.x) < 1e-9);
      assert.ok(Math.abs(80 - 34 * cos / w - projected.y) < 1e-9);
      target.isRoot = false;
      shader._setProgram(program);
      assert.deepEqual(uniform, [1, 0]);
      target.isRoot = true;
      shader._setProgram(program);
      assert.deepEqual(uniform, [cos, coefficient]);
      boundary.render();
      shader._setProgram(program);
      assert.deepEqual(uniform, [1, 0]);
    };
    drawWorld(owner);
    app.render = () => { throw Error("draw"); };
    assert.throws(() => drawWorld(owner), /draw/);
    assert.deepEqual([world.x, world.y, camera.degrees], [140, 110, 0]);
  }
  globalThis.PIXI.Rectangle = class {
    constructor(x, y, width, height) { Object.assign(this, { x, y, width, height }); }
  };
  renderer.resolution = 2;
  world.scale = { x: 2, y: 2 };
  const layer = { filterArea: null, getLocalBounds: () => ({
    minX: -10000, minY: -10000, maxX: 10000, maxY: 10000,
  }) };
  const filter = { clipToViewport: true };
  const owner = { app, world, _projectionOrigin: origin, _worldProjection: camera, _mapTiltDegrees: 45,
    layers: { concealmentUnitOutlines: layer }, _concealmentUnitOutlineFilter: filter };
  app.render = () => {
    assert.equal(filter.clipToViewport, false);
    const area = layer.filterArea;
    assert.ok(area.width < 240 && area.height < 160, "distant reveals cannot expand the filter to map size");
    for (const x of [0, 240]) for (const y of [0, 160]) {
      const ground = tiltScreen({ viewW: 240, viewH: 160, mapTilt: 45 }, { x, y }, true);
      const u = (ground.x - world.x - origin.x) / 2 - area.x;
      const v = (ground.y - world.y - origin.y) / 2 - area.y;
      assert.ok(u > 0 && u < area.width && v > 0 && v < area.height);
    }
    throw Error("projection interrupted");
  };
  assert.throws(() => presentBattlefield(owner), /projection interrupted/);
  assert.equal(layer.filterArea, null);
  assert.equal(filter.clipToViewport, true);

  // On the worker route, shifting the parent leaves the world position
  // stable for camera calculations, picking and offscreen work.
  const stationary = { x: world.x, y: world.y };
  world.position.set = () => assert.fail("projection dirtied the world camera");
  app.render = () => {
    assert.deepEqual([world.x, world.y], [stationary.x, stationary.y]);
    assert.deepEqual([origin.x, origin.y], [-renderer.screen.width / 2, -renderer.screen.height / 2]);
  };
  presentBattlefield(owner);
  presentBattlefield(owner);
  renderer.screen = { width: 317, height: 239 };
  app.render = () => {
    assert.deepEqual([origin.x, origin.y], [-158.5, -119.5]);
    throw Error("interrupted after resize");
  };
  assert.throws(() => presentBattlefield(owner), /interrupted after resize/);
  assert.equal(camera.degrees, 0);
  owner._mapTiltDegrees = 0;
  app.render = () => assert.deepEqual([origin.x, origin.y], [0, 0]);
  presentBattlefield(owner);
} finally {
  if (previous === undefined) delete globalThis.PIXI;
  else globalThis.PIXI = previous;
}
