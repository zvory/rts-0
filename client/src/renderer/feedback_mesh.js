import { particleMesh } from "./particle_mesh.js";

// Only the immediate, solid-color primitives emitted by combat effects.
// Preserve painter order across shots, shells, impact fragments and tracers.
// A whole battlefield can exceed 65,535 vertices even with small individual effects.
export function feedbackMesh(P) {
  if (!P.buildLine || !P.buildPolygon) return new P.Graphics();
  const mesh = particleMesh(P, Uint32Array);
  const xy = [],
    elements = [],
    paths = [];
  let shape, points, x, y, w, h, path;
  mesh.clear = () => {
    paths.length = 0;
    shape = points = path = null;
    mesh.visible = false;
    return mesh;
  };
  mesh.rect = (a, b, width, height) => {
    shape = "rect";
    x = a;
    y = b;
    w = width;
    h = height;
    return mesh;
  };
  mesh.circle = (a, b, r) => {
    shape = "circle";
    x = a;
    y = b;
    w = r;
    return mesh;
  };
  mesh.poly = (vertices) => {
    shape = "poly";
    points = vertices;
    return mesh;
  };
  mesh.fill = ({ color, alpha = 1 }) => {
    if (shape === "rect") mesh.quad(x, y, w, h, color, alpha);
    else if (shape === "circle") mesh.disk(x, y, w, color, alpha);
    else if (shape === "poly") {
      xy.length = elements.length = 0;
      P.buildPolygon.triangulate(points, xy, 2, 0, elements, 0);
      mesh.triangles(xy, elements, color, alpha);
    }
    points = shape = null;
    return mesh;
  };
  mesh.moveTo = (a, b) => {
    path = [a, b];
    paths.push(path);
    return mesh;
  };
  mesh.lineTo = (a, b) => {
    path.push(a, b);
    return mesh;
  };
  mesh.stroke = ({ width, color, alpha = 1 }) => {
    for (const line of paths) {
      if (line.length === 4) mesh.spark(line[0], line[1], line[2], line[3], width, color, alpha);
      else {
        xy.length = elements.length = 0;
        P.buildLine(
          line,
          { width, alignment: 0.5, cap: "butt", join: "miter", miterLimit: 10 },
          false,
          false,
          xy,
          elements,
        );
        mesh.triangles(xy, elements, color, alpha);
      }
    }
    paths.length = 0;
    path = null;
    return mesh;
  };
  return mesh.clear();
}
