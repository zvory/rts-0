// Bareheaded sapper. Distances are pixels, +Z faces forward.
export function build(THREE, kind) {
  const root = new THREE.Group();
  root.name = kind;
  const vec = (...args) => new THREE.Vector3(...args);
  const up = vec(0, 1, 0);
  const group = (parent, x = 0, y = 0, z = 0) => {
    const g = new THREE.Group();
    parent.add(g);
    g.position.set(x, y, z);
    return g;
  };
  const paint = (color) => new THREE.MeshStandardMaterial({ color, flatShading: true });
  const team = paint(0x357abe),
    shirt = paint(0xfff5d9),
    cuff = paint(0xd6cdb3);
  const leather = paint(0x663d28),
    sole = paint(0x32241f),
    brass = paint(0xe2ac53);
  const skin = paint(0xd88d5a),
    hair = paint(0x462719),
    wood = paint(0xb47339);
  const iron = paint(0x485865),
    steel = paint(0x99afbc);
  const sphere = new THREE.SphereGeometry(0.5, 10, 7);
  const cube = new THREE.BoxGeometry();
  const cylinder = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
  // The paints differ only by color, which each instance supplies separately.
  const shapes = new Map();
  function part(parent, geo, mat, x, y, z, w, h, d) {
    const mesh = new THREE.Mesh(geo, mat);
    let shape = shapes.get(geo);
    if (!shape) shapes.set(geo, shape = { id: shapes.size, copies: 0 });
    shape.copies++;
    mesh.userData.batchPart = shape;
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    parent.add(mesh);
    return mesh;
  }
  const torso = group(root);
  part(torso, sphere, team, 0, 0, 0, 10, 6, 7);
  part(torso, cylinder, shirt, 0, 6, 0, 10, 10, 7);
  part(torso, sphere, shirt, 0, 10, 0, 13, 7, 8);
  part(torso, cylinder, leather, 0, 1.7, 0, 10.8, 2, 7.7);
  part(torso, cube, brass, 0, 1.7, 3.8, 2.6, 1.8, 0.5);
  part(torso, cube, leather, -4.8, 1, -1.7, 2.5, 4, 3.5);
  part(torso, cube, wood, -5, 2, -1.9, 2.7, 1.5, 3.6);
  part(torso, cylinder, skin, 0, 13, 0, 4.5, 4, 4.5);
  const head = group(torso, 0, 14, 0.5);
  part(head, sphere, skin, 0, 3, 0, 8.2, 9.4, 8.6);
  part(head, sphere, hair, 0, 5, -0.6, 9, 6.2, 9);
  part(head, sphere, hair, 0, 3, -2, 8.4, 6.5, 5);
  part(head, sphere, hair, -0.7, 6, 2, 7.3, 4, 4).rotation.z = 0.2;
  part(head, sphere, skin, 0, 2.4, 4, 1.8, 2.2, 1.8);
  part(head, sphere, hair, 0, 1.45, 3.8, 4.1, 1, 1);
  const shovel = group(root);
  part(shovel, cylinder, wood, 0, 10, 0, 1.45, 21, 1.45);
  part(shovel, cylinder, iron, 0, 19, 0, 2, 4, 2);
  part(shovel, cylinder, wood, 0, -3, 0, 1.3, 5.5, 1.3).rotation.z = Math.PI / 2;
  const blade = new THREE.Shape();
  blade.moveTo(-3.8, 20);
  blade.lineTo(3.8, 20);
  blade.lineTo(3.5, 25);
  blade.quadraticCurveTo(3, 27, 0, 28);
  blade.quadraticCurveTo(-3, 27, -3.5, 25);
  blade.closePath();
  part(
    shovel,
    new THREE.ExtrudeGeometry(blade, {
      depth: 0.45,
      bevelThickness: 0.18,
      bevelSize: 0.15,
      bevelSegments: 1,
      curveSegments: 4,
    }),
    steel,
    0,
    0,
    -0.25,
    1,
    1,
    1,
  );
  part(shovel, cube, iron, 0, 20, 0, 8, 1, 1.6);
  part(shovel, sphere, iron, 0, 22, 0, 1.7, 6, 1.5);

  // Place two equal-length bones through the elbow/knee nearest the pole.
  function bend(upper, lower, from, to, pole, length) {
    const axis = to.clone().sub(from);
    const distance = axis.length();
    axis.normalize();
    const joint = pole
      .addScaledVector(axis, -pole.dot(axis))
      .normalize()
      .multiplyScalar(Math.sqrt(Math.max(0, length * length - (distance * distance) / 4)))
      .add(from)
      .addScaledVector(axis, distance / 2);
    function span(bone, a, b) {
      bone.position.copy(a);
      bone.scale.y = a.distanceTo(b);
      bone.quaternion.setFromUnitVectors(up, axis.subVectors(b, a).normalize());
    }
    span(upper, from, joint);
    span(lower, joint, to);
  }
  const limbs = [-1, 1].map((side) => {
    part(head, sphere, skin, side * 4, 2.6, 0, 1.6, 2.6, 1.8);
    part(head, sphere, sole, side * 1.55, 3.1, 3.94, 0.85, 1.1, 0.6);
    part(head, cube, hair, side * 1.55, 3.9, 3.86, 2.4, 0.58, 0.6).rotation.z = side * 0.13;
    part(shovel, cube, iron, side * 1.25, -1.5, 0, 0.7, 4, 0.7).rotation.z = side * 0.63;
    const thigh = group(root),
      shin = group(root),
      boot = group(root);
    part(thigh, sphere, team, 0, 0.47, 0, 5.7, 1.5, 6.3);
    part(shin, cylinder, team, 0, 0.35, 0, 4.7, 0.95, 5);
    part(shin, cylinder, leather, 0, 0.78, 0, 4.9, 0.56, 5.2);
    part(boot, sphere, leather, 0, -0.9, 1, 5.1, 3.8, 8.1);
    part(boot, cube, sole, 0, -2.4, 1, 4.9, 1.2, 7.4);
    const arm = group(root),
      forearm = group(root),
      hand = group(root);
    part(arm, sphere, shirt, 0, 0.21, 0, 5.4, 1.03, 5.7);
    part(arm, cylinder, cuff, 0, 0.55, 0, 5.2, 0.18, 5.4);
    part(arm, cylinder, skin, 0, 0.79, 0, 3.7, 0.51, 3.7);
    part(forearm, sphere, skin, 0, 0.4, 0, 4, 1.35, 4);
    part(hand, sphere, leather, 0, 0, 0, 4.1, 4.7, 4.3);
    return { side, thigh, shin, boot, arm, forearm, hand };
  });
  function update({ time = 0, moving = false, fire = 0, color }) {
    if (color != null) team.color.setHex(color);
    const run = moving ? 1 : 0;
    const work = moving ? 0 : fire;
    const phase = time * 13;
    const stride = run * Math.sin(phase);
    const dig = work * (0.5 - 0.5 * Math.cos(time * 6));
    const breath = 0.23 * Math.sin(time * 3);
    torso.position.y = 20 + breath - run * (1 + 1.3 * stride ** 2) - 2 * dig;
    torso.rotation.set(0.05 + run * 0.23 + dig * 0.6, -0.18 * stride, 0);
    head.rotation.x = -0.18 * run + 0.14 * dig;
    shovel.position.set(6 - 2 * work, torso.position.y + 9 + stride - 2 * dig, 8 + run * 3 + 2 * dig);
    shovel.rotation.set(-1.22 + stride * 0.1 + work * (3.45 + 0.58 * dig), 0, work * 0.3);
    for (const { side, thigh, shin, boot, arm, forearm, hand } of limbs) {
      const foot = boot.position;
      const lift = Math.max(0, side * Math.cos(phase)) * run;
      foot.set(side * 3, 3 + 7 * lift, side * (9 * stride - 3 * work));
      boot.rotation.x = lift * 0.75;
      bend(thigh, shin, vec(side * 2.6, torso.position.y, 0), foot, vec(side * 0.13, 0, 1), 8.8);
      const shoulder = vec(side * 5.6, 10.6, 0)
        .applyQuaternion(torso.quaternion)
        .add(torso.position);
      const grip = vec(0, side > 0 ? -3 : 10, 0)
        .applyQuaternion(shovel.quaternion)
        .add(shovel.position);
      if (side < 0) grip.lerp(vec(-7, torso.position.y - 1 + 3 * run, 4 + 9 * stride), 1 - work);
      hand.position.copy(grip);
      bend(arm, forearm, shoulder, grip, vec(side * 0.65, -1, -0.7), 7.7);
    }
  }
  update({});
  return { body: torso, weapon: shovel, limbs: limbs.map(l => ({ ...l, s: l.side })), root, update };
}
