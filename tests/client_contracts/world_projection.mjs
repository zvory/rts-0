import assert from "node:assert/strict";
import { installWorldProjection, drawWorld } from "../../client/src/renderer/world_projection.js";
import { tiltScreen } from "../../client/src/camera_tilt.js";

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
  for (const mapTilt of [0, 35, 45]) {
    const owner = { app, world, _worldProjection: camera, _mapTiltDegrees: mapTilt };
    app.render = () => {
      assert.deepEqual([world.x, world.y], [20, 30]);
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
} finally {
  if (previous === undefined) delete globalThis.PIXI;
  else globalThis.PIXI = previous;
}
