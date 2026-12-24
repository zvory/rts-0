import { buildingFinishes } from "./building_finishes.js";
import { combineBuildingParts, rodSides } from "./building_geometry.js";
export function fieldBuilding(T, root, seed, surfaces) {
  const V = T.Vector3;
  const { mats, finish, rand, texture } = buildingFinishes(T, surfaces, seed);
  const unit = new T.BoxGeometry();
  function mesh(geo, m, x, y, z, p = root) {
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
    const o = mesh(
      new T.CylinderGeometry(rTop, r, v.length(), rodSides(Math.max(r, rTop) * 7.45)),
      m,
      ...mid.toArray(),
      p,
    );
    o.quaternion.setFromUnitVectors(new V(0, 1, 0), v.normalize());
    return o;
  }
  function post(x, z, y, h, r, m, p, rt) {
    return rod([x, y, z], [x, y + h, z], r, m, p, rt);
  }
  const combine = parent => combineBuildingParts(T, parent);

  return { mats, mesh, box, rod, post, combine, rand, texture, finish };
}
