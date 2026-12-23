import { tankBelt } from "./tank_tracks.js";

// Mask-only geometry in the same metre-local spaces as the Tiger. Wheel hubs,
// grille slats and individual shoes cannot affect the broad outer contour.
// No extra scene nodes or draw calls. Reuse the animated joints for recoil.
export function tankShadowMesh(T, role) {
  const parts = [];
  const box = (x,y,z,w,h,d) => parts.push(new T.BoxGeometry(w,h,d).translate(x,y,z));
  function cylinder(x,y,z,r,h,axis="y",segments=10) {
    const g = new T.CylinderGeometry(r,r,h,segments);
    if (axis === "x") g.rotateZ(Math.PI/2);
    if (axis === "z") g.rotateX(Math.PI/2);
    parts.push(g.translate(x,y,z));
  }
  switch (role) {
    case "running":
      for (const x of [-1.426, 1.426]) {
        const r = tankBelt.radius + .071;
        box(x,.481,0,.7,2*r,tankBelt.straight);
        for (const sign of [-1,1]) cylinder(x,.481,sign*tankBelt.straight/2,r,.7,"x",12);
      }
      break;
    case "hull":
      box(0,.8,.08,2.32,.46,5.52);
      box(0,1.25,.03,3.32,.53,5.73);
      for (const sign of [-1,1]) {
        box(sign*1.74,1.14,0,.16,.39,4.94);
        box(sign*1.43,1.05,2.72,.78,.16,.66);
        cylinder(sign*.67,1.06,-2.94,.21,1,"y",8);
      }
      break;
    case "turret":
      cylinder(0,.425,-.095,1.25,.87,"y",16);
      box(0,.475,.53,2.32,.77,1.42);
      box(0,.51,-1.33,1.95,.58,.7);
      cylinder(-.51,1.04,-.39,.44,.4);
      box(0,.45,1.27,1.95,.79,.32);
      cylinder(0,.45,1.33,.386,1.86,"x");
      cylinder(0,.39,1.746,.276,.34,"z");
      break;
    case "barrel":
      cylinder(0,.39,2.14,.18,.65,"z");
      cylinder(0,.39,3.45,.12,2.1,"z");
      cylinder(0,.39,4.54,.18,.52,"z");
      break;
  }
  return parts;
}
