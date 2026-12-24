// Reuse a dynamic colored mesh for a wreck or the airborne feedback layer.
// Vertices use Pixi's packed tint and opacity, with positions in layer space.
const vertex = `#version 300 es
precision highp float;
in vec2 aPosition;
in vec4 aColor;
uniform mat3 uProjectionMatrix, uWorldTransformMatrix, uTransformMatrix;
uniform vec4 uColor, uWorldColorAlpha;
out vec4 vColor;
void main(){
  gl_Position = vec4((uProjectionMatrix*uWorldTransformMatrix*uTransformMatrix*vec3(aPosition,1.)).xy,0.,1.);
  vColor = vec4(aColor.rgb * aColor.a, aColor.a) * uColor * uWorldColorAlpha;
}`;
const fragment = `#version 300 es
precision highp float;
in vec4 vColor;
out vec4 finalColor;
void main(){ finalColor = vColor; }`;

const rings = new Map();
function ring(steps) {
  if (rings.has(steps)) return rings.get(steps);
  const xy = new Float64Array(steps * 8);
  for (let i = 0; i < steps; i++) {
    const t = (Math.PI / 2) * (i / steps);
    let c = Math.cos(t),
      s = Math.sin(t);
    for (let q = 0; q < 4; ++q) {
      const offset = (q * steps + i) * 2;
      xy[offset] = c;
      xy[offset + 1] = s;
      const x = c;
      c = -s;
      s = x;
    }
  }
  rings.set(steps, xy);
  return xy;
}

function rgba(color, alpha) {
  return (color >>> 16) | (color & 0xff00) | ((color & 255) << 16) | ((alpha * 255) << 24);
}

export function particleMesh(P, IndexArray = Uint16Array) {
  const shader = P.Shader.from({ gl: { vertex, fragment, name: "effect-particles" }, resources: {} });
  let data = new Float32Array(3072),
    packed = new Uint32Array(data.buffer);
  let indices = new IndexArray(3072);
  const buffer = new P.Buffer({
    data,
    usage: P.BufferUsage.VERTEX | P.BufferUsage.COPY_DST,
    shrinkToFit: false,
  });
  const geometry = new P.Geometry({
    attributes: {
      aPosition: { buffer, format: "float32x2", stride: 12, offset: 0 },
      aColor: { buffer, format: "unorm8x4", stride: 12, offset: 8 },
    },
    indexBuffer: indices,
  });
  const mesh = new P.Mesh({ geometry, shader });
  let count = 0,
    used = 0;
  function reserve(n) {
    if ((count + n) * 3 <= data.length) return;
    // A wreck has at most 316 disks (under 80 vertices each) and 124 sparks.
    // It fits 16-bit indices. Whole-frame feedback uses 32 bits.
    const bigger = new Float32Array(Math.max(data.length * 2, (count + n) * 3));
    bigger.set(data);
    data = bigger;
    packed = new Uint32Array(data.buffer);
    const more = new IndexArray(bigger.length);
    more.set(indices);
    indices = more;
  }
  function point(x, y, color) {
    const i = count++ * 3;
    data[i] = x;
    data[i + 1] = y;
    packed[i + 2] = color;
  }
  mesh.quad = (x, y, w, h, tint, alpha) => {
    if (w <= 0 || h <= 0) return;
    const start = count,
      color = rgba(tint, alpha);
    reserve(4);
    point(x, y, color);
    point(x + w, y, color);
    point(x, y + h, color);
    point(x + w, y + h, color);
    indices[used++] = start;
    indices[used++] = start + 1;
    indices[used++] = start + 2;
    indices[used++] = start + 1;
    indices[used++] = start + 3;
    indices[used++] = start + 2;
  };
  mesh.triangles = (xy, elements, tint, alpha) => {
    reserve(xy.length / 2);
    const color = rgba(tint, alpha),
      start = count;
    for (let i = 0; i < xy.length; i += 2) point(xy[i], xy[i + 1], color);
    for (let i = 0; i < elements.length; i++) indices[used++] = start + elements[i];
  };
  mesh.disk = (x, y, r, tint, alpha) => {
    // Match the Pixi 8.19 quarter-circle subdivision at the original radius.
    const steps = Math.ceil(2.3 * Math.sqrt(2 * r));
    if (!steps) return;
    const shape = ring(steps),
      center = count,
      color = rgba(tint, alpha);
    reserve(1 + 4 * steps);
    point(x, y, color);
    // Write a complete fan with local cursors, then advance the shared
    // mesh counters once. The first triangle wraps to the final vertex.
    let vertex = count, index = used, previous = center + 4 * steps;
    for (let i = 0; i < shape.length; i += 2) {
      const offset = vertex * 3;
      data[offset] = x + r * shape[i];
      data[offset + 1] = y + r * shape[i + 1];
      packed[offset + 2] = color;
      indices[index++] = vertex;
      indices[index++] = center;
      indices[index++] = previous;
      previous = vertex++;
    }
    count = vertex;
    used = index;
  };
  mesh.spark = (x, y, u, v, w, tint, alpha) => {
    const dx = u - x,
      dy = v - y,
      len = Math.sqrt(dx * dx + dy * dy);
    if (len * w < 1e-8) return;
    const ox = (dy / len) * (w / 2),
      oy = (-dx / len) * (w / 2),
      color = rgba(tint, alpha);
    reserve(4);
    const start = count;
    point(x - ox, y - oy, color);
    point(x + ox, y + oy, color);
    point(u - ox, v - oy, color);
    point(u + ox, v + oy, color);
    for (let i = 0; i < 6; i++) indices[used++] = start + (i < 3 ? i : i - 2);
  };
  mesh.clearGeometry = () => {
    used = count = 0;
    mesh.visible = false;
    return mesh;
  };
  mesh.finish = () => {
    mesh.visible = used > 0;
    if (used) {
      buffer.setDataWithSize(data, count * 3, true);
      geometry.indexBuffer.data = indices.subarray(0, used);
    }
    used = count = 0;
  };
  mesh.on("destroyed", () => {
    geometry.destroy(true);
    shader.destroy();
  });
  return mesh;
}
