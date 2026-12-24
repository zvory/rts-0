// Wheels are built in units of axle height. Keep the complete tire radius
// and a few broad rotating spokes. Both faces can show when a gun breaks up.
export function carriageWheel(wheel, side, width, { cyl, box, team, steel, oil, rubber, edge }) {
  cyl(wheel, rubber, 0, 0, 0, 1, width, "x", 1, 16);
  for (const face of [-1, 1]) {
    const x = face * width / 2;
    cyl(wheel, steel, x, 0, 0, 0.65, 0.055, "x", 0.65, 12);
    cyl(wheel, oil, x * 1.09, 0, 0, 0.57, 0.04, "x", 0.57, 12);
  }
  const lip = side * width * 0.6;
  for (let i = 0; i < 4; i++) {
    box(wheel, steel, lip, 0, 0, 0.055, 1.13, 0.093, i * Math.PI / 4);
  }
  cyl(wheel, team, lip, 0, 0, 0.305, 0.15, "x");
  cyl(wheel, steel, lip + side * 0.095, 0, 0, 0.14, 0.095, "x");
  cyl(wheel, edge, lip + side * 0.15, 0, 0, 0.075, 0.04, "x", 0.075, 6);
}
