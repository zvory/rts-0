import { industrialPaint, worksPaint } from "./building_palettes.js";
import { buildingFinishes } from "./building_finishes.js";
import { combineBuildingParts, rodSides } from "./building_geometry.js";
// Each scratch rig owns its materials, geometry and animated roof fans.
export function createIndustrialModel(T, roofColor, { works = false, surfaces } = {}) {
  const pi = Math.PI,
    V = T.Vector3,
    root = new T.Group();
  const palette = works ? worksPaint : industrialPaint;
  const { mats, finish, texture } = buildingFinishes(T, surfaces, palette.seed);
  for (const [name, color, spacing, brick] of palette.finishes) {
    finish(name, name === "roof" ? roofColor : color, spacing, brick);
    if (name === "trim") mats.lamp = new T.MeshBasicMaterial({ color: 0xd8ceac });
  }
  for (const m of Object.values(mats)) m.side = T.DoubleSide;

  const unit = new T.BoxGeometry();
  function primitives(parent) {
    function mesh(geo, m, x, y, z, p = parent) {
      const o = new T.Mesh(geo, mats[m] || m);
      o.position.set(x, y, z);
      p.add(o);
      o.castShadow = o.receiveShadow = true;
      return o;
    }
    function box(x, y, z, w, h, d, m, p) {
      const o = mesh(unit, m, x, y, z, p);
      o.scale.set(w, h, d);
      return o;
    }
    function rod(a, b, r, m, p, rTop = r) {
      const v = new V(...b).sub(new V(...a)),
        mid = new V(...a).addScaledVector(v, 0.5);
      const o = mesh(new T.CylinderGeometry(rTop, r, v.length(), rodSides(Math.max(r, rTop) * 7.95)), m, ...mid.toArray(), p);
      o.quaternion.setFromUnitVectors(new V(0, 1, 0), v.normalize());
      return o;
    }
    function post(x, z, y, h, r, m, p, rt) {
      return rod([x, y, z], [x, y + h, z], r, m, p, rt);
    }
    return { mesh, box, rod, post };
  }
  const { mesh, box, rod, post } = primitives(root);
  const combine = parent => combineBuildingParts(T, parent);

  function group() {
    const g = new T.Group();
    root.add(g);
    return g;
  }
  const rotors = [];
  function fan(x, y, z, r, interior) {
    const rotor = group();
    rotor.position.set(x, y, z);
    rotors.push(rotor);
    post(x, z, y - 0.1, 0.08, r, "door");
    if (interior) post(x, z, y - 0.019, 0.012, r * 0.86, interior.softGlass, interior.group);
    for (let i = 0; i < 5; i++) {
      const angle = (i * 2 * pi) / 5;
      box(
        Math.cos(angle) * r * 0.45,
        0,
        Math.sin(angle) * r * 0.45,
        r * 0.8,
        0.04,
        r * 0.31,
        "trim",
        rotor,
      ).rotation.y = -angle;
    }
    post(x, z, y, 0.085, r * 0.2, "gold");
    for (let j = -2; j <= 2; j++)
      box(x + j * r * 0.32, y + 0.09, z, 0.032, 0.036, r * 2 * Math.sqrt(1 - (j * 0.32) ** 2), "dark");
  }
  function litBay(x, y, z) {
    box(x, y, z, 1.55, 0.16, 0.45, "dark");
    box(x, y - 0.095, z, 1.42, 0.067, 0.4, "lamp");
  }
  function update(time, color) {
    mats.blue.color.setHex(color);
    for (const rotor of rotors) rotor.rotation.y = time * 3.6;
  }
  return { root, mats, texture, primitives, mesh, box, rod, post, combine, group, rotors, fan, litBay, update };
}
