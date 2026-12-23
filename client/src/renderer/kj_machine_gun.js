// Geometry is batched by the host vehicle. Only the receiver slides on the pivot.
export function machineGun(T, turret, { make, box, cyl, black, steel }) {
  const brass = 0xc2843a;
  const leather = 0x854529;
  const gun = make(turret);
  cyl(turret, steel, 0, -0.085, 0, 0.157, 0.354, "x");
  box(gun, black, 0, 0.106, 0.081, 0.27, 0.296, 0.791);
  box(gun, steel, 0, 0.268, 0.081, 0.298, 0.069, 0.676);
  box(gun, leather, 0, 0.073, -0.468, 0.145, 0.201, 0.335);
  box(gun, 0x616643, -0.268, 0.083, 0.161, 0.302, 0.309, 0.434);
  for (let j = 0; j < 4; j++) cyl(gun, brass, -0.207, 0.223, 0.022 + j * 0.077, 0.037, 0.249, "x");
  cyl(gun, black, 0, 0.119, 1.093, 0.082, 1.347, "z");
  for (let j = 0; j < 7; j++) cyl(gun, steel, 0, 0.119, 0.52 + j * 0.125, 0.095, 0.065, "z");
  cyl(gun, steel, 0, 0.119, 1.731, 0.109, 0.172, "z");
  cyl(gun, black, 0, 0.119, 1.823, 0.062, 0.024, "z");

  const flash = make(gun, 0, 0.119, 1.836);
  const flame = new T.Mesh(new T.ConeGeometry(0.197, 0.728, 7), new T.MeshBasicMaterial({ color: 0xffb332 }));
  flame.rotation.x = Math.PI / 2;
  flame.position.z = 0.364;
  flash.add(flame);
  const spark = new T.Mesh(new T.OctahedronGeometry(0.179), new T.MeshBasicMaterial({ color: 0xfff7cb }));
  spark.scale.set(1.35, 1.35, 1.91);
  spark.position.z = 0.184;
  flash.add(spark);
  flash.visible = false;
  return { gun, flash };
}
