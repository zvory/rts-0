import assert from "node:assert/strict";
import { feedbackMesh } from "../../client/src/renderer/feedback_mesh.js";
import { drawMortarDust, drawMortarFlight } from "../../client/src/renderer/mortar_flight.js";
import { drawRocketExhaust } from "../../client/src/renderer/rocket_truck_flight.js";
import { drawPanzerfaustProjectile } from "../../client/src/renderer/panzerfaust_feedback.js";
import { _drawMortarImpacts, _drawArtilleryImpacts } from "../../client/src/renderer/feedback.js";
import { _drawSmokes } from "../../client/src/renderer/smoke_effect.js";

let releases = 0;
const P = {
  Shader: {
    from: () => ({
      destroy() {
        releases++;
      },
    }),
  },
  BufferUsage: { VERTEX: 1, COPY_DST: 2 },
  Geometry: class {
    constructor({ attributes }) {
      this.buffer = attributes.aPosition.buffer;
      this.indexBuffer = {};
    }
    destroy(buffers) {
      assert.equal(buffers, true);
      releases++;
    }
  },
  Buffer: class {
    setDataWithSize(data, size) {
      this.data = data;
      this.size = size;
    }
  },
  Mesh: class {
    constructor({ geometry }) {
      this.geometry = geometry;
    }
    on(event, callback) {
      assert.equal(event, "destroyed");
      this.destroy = callback;
    }
  },
  buildLine(line, style, closed, flip, xy, elements) {
    assert(line.length >= 6);
    assert.equal(style.join, "miter");
    assert.equal(closed, false);
    xy.push(...line);
    elements.push(0, 1, 2);
  },
  buildPolygon: {
    triangulate(points, out, stride, start, elements) {
      assert(points.length >= 6);
      out.push(...points);
      for (let i = 2; i < points.length / 2; i++) elements.push(0, i - 1, i);
    },
  },
};
const ground = {
  rect() {
    return this;
  },
  ellipse() {
    return this;
  },
  fill() {
    return this;
  },
};
const air = feedbackMesh(P);
const renderer = { _feedbackGfx: air, _groundFeedbackGfx: ground };
function check(mesh) {
  const { buffer, indexBuffer } = mesh.geometry;
  assert(mesh.visible && indexBuffer.data.length > 0);
  assert.equal(indexBuffer.data.length % 3, 0);
  for (const index of indexBuffer.data) assert(index < buffer.size / 3);
  for (let i = 0; i < buffer.size; i += 3) assert(Number.isFinite(buffer.data[i] + buffer.data[i + 1]));
}
drawMortarDust(renderer, { x: 101, y: 53, toX: 101, toY: 253, facing: 1.2, seed: 42 }, 0.3);
drawMortarFlight(renderer, { fromX: 40, fromY: 70, toX: 260, toY: 290 }, 0.43, 0xffcc22, 0.85);
drawRocketExhaust(air, { x: 10, y: 20, ux: 1, uy: 0 });
drawPanzerfaustProjectile(air, { createdAt: 0, durationMs: 100, fromX: 0, fromY: 23, toX: 32, toY: 78 }, 52);
air.finish();
check(air);
// A frame interrupted before finish must not leak geometry into the next frame.
air.clear().rect(0, 0, 5, 5).fill({ color: 0xff0000 });
air.moveTo(1, 1).lineTo(2, 2);
air.clear().moveTo(3, 3).lineTo(4, 4).stroke({ color: 0xffffff, width: 1 });
air.finish();
assert.equal(air.geometry.indexBuffer.data.length, 6);
assert.equal(air.geometry.buffer.size, 12);
air.clear();
air.finish();
assert(!air.visible);

// Keep order and full indices across the 16-bit boundary and a subsequent short frame.
for (let i = 0; i < 17000; i++) air.rect(i, 0, 1, 1).fill({ color: 0x123456, alpha: 0.5 });
air.finish();
check(air);
const { buffer, indexBuffer } = air.geometry;
assert.equal(new Uint32Array(buffer.data.buffer)[2], 0x7f563412);
assert.equal(indexBuffer.data.at(-2), 67999);
air.clear().moveTo(0, 0).lineTo(3, 2).moveTo(8, 10).lineTo(3, 9).stroke({ color: 0xffffff, width: 2 });
air.finish();
assert.equal(indexBuffer.data.length, 12);
air.clear().moveTo(1, 2).lineTo(3, 4).lineTo(5, 1).stroke({ color: 0, width: 2 });
air.finish();
check(air);
assert.equal(indexBuffer.data.length, 3);
// Exercise both the loading-time vector fallback and artillery shock waves.
const impact = { createdAt: 0, x: 55, y: 67, radiusTiles: 3, seed: 8 };
renderer.visualNow = () => 150;
for (const draw of [_drawMortarImpacts, _drawArtilleryImpacts]) {
  air.clear();
  draw.call(renderer, { liveMortarImpacts: () => [impact], liveArtilleryImpacts: () => [impact] });
  air.finish();
  check(air);
}
air.destroy();
assert.equal(releases, 2);
// Smoke keeps its own layer, including the elevated contours at tilt.
const smoke = feedbackMesh(P);
const view = {
  _smokeGfx: smoke, visualNow: () => 450,
  world: { x: 0, y: 0, scale: { x: 1 } },
  app: { renderer: { screen: { width: 640, height: 480 } } },
};
const state = { smokes: [
  { id: 1, x: 230, y: 195, radiusTiles: 2 },
  { id: 2, x: 275, y: 210, radiusTiles: 3 },
] };
for (const tilt of [0, 35, 45]) {
  view._mapTiltDegrees = tilt;
  smoke.clear();
  _drawSmokes.call(view, state);
  smoke.finish();
  check(smoke);
  // Compare the stream to the original Graphics calls in painter order.
  // The polygon stub above emits a triangle fan for each contour.
  const { buffer, indexBuffer } = smoke.geometry;
  const colors = new Uint8Array(buffer.data.buffer);
  let vertex = 0, index = 0;
  const graphics = {
    poly(points) { this.points = points; },
    fill({ color, alpha }) {
      const start = vertex;
      for (let i = 0; i < this.points.length; i += 2, vertex++) {
        assert.equal(buffer.data[vertex * 3], Math.fround(this.points[i]));
        assert.equal(buffer.data[vertex * 3 + 1], Math.fround(this.points[i + 1]));
        const offset = vertex * 12 + 8;
        assert.deepEqual([...colors.subarray(offset, offset + 4)],
          [color >> 16, (color >> 8) & 255, color & 255, Math.floor(alpha * 255)]);
        if (i >= 4) {
          assert.equal(indexBuffer.data[index++], start);
          assert.equal(indexBuffer.data[index++], vertex - 1);
          assert.equal(indexBuffer.data[index++], vertex);
        }
      }
    },
  };
  _drawSmokes.call({ ...view, _smokeGfx: graphics }, state);
  assert.equal(vertex * 3, buffer.size);
  assert.equal(index, indexBuffer.data.length);
  assert.equal(index, state.smokes.length * (tilt ? 753 : 315));
  smoke.clear();
  _drawSmokes.call(view, { smokes: [] });
  smoke.finish();
  assert(!smoke.visible);
}
smoke.destroy();
assert.equal(releases, 4);
console.log("Combat feedback stream checks passed");
