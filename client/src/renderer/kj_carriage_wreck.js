// The renderer alternates live and destroyed instances on a single rig.
export function carriageReset(root, fixed) {
  const rest = [];
  root.traverse((part) => {
    if (part.isGroup && part !== root) rest.push([part, part.position.clone(), part.rotation.clone()]);
  });
  let dirty = false;
  return (wreckMs) => {
    if (dirty) {
      for (const [part, position, rotation] of rest) {
        part.position.copy(position);
        part.rotation.copy(rotation);
      }
      fixed.color.setHex(0xffffff);
    }
    dirty = wreckMs !== undefined;
  };
}

export function progress(ms, duration, delay = 0) {
  return Math.max(0, Math.min(1, (ms - delay) / duration));
}

// Parabolic flight with a smaller rebound on first contact.
export function bounce(ms, duration) {
  const t = progress(ms, duration);
  const b = progress(ms, duration * 0.34, duration);
  return 4 * (t * (1 - t) + 0.115 * b * (1 - b));
}

export function breakCarriage(ms, fixed, paint, flash, frame, wheels, arms, radius) {
  flash.visible = false;
  const burn = progress(ms, 350);
  fixed.color.setScalar(1 - 0.88 * burn);
  paint.color.multiplyScalar(1 - burn).addScalar(0.014 * burn);

  const drop = progress(ms, 310) ** 2;
  frame.position.y -= radius * 0.66 * drop;
  for (const { arm, s } of arms) {
    arm.rotation.x *= 1 - drop;
    arm.rotation.y -= s * (s < 0 ? 0.35 : 0.14) * progress(ms, 430);
  }
  for (const [index, wheel] of wheels.entries()) {
    const s = index ? 1 : -1;
    const duration = index ? 470 : 650;
    const t = progress(ms, duration);
    const roll = 1 - (1 - progress(ms, duration * 1.36)) ** 2;
    const tilt = Math.PI / 2 * progress(ms, duration * 0.72, duration * 0.28);
    wheel.position.x += s * radius * roll * (index ? 1.45 : 2.7);
    wheel.position.z += s * radius * roll * (index ? 2.3 : 3.2);
    wheel.position.y = radius * (Math.cos(tilt) + 0.36 * Math.sin(tilt) +
      (index ? 1.15 : 2.4) * bounce(ms, duration)) - frame.position.y;
    wheel.rotation.set(wheel.rotation.x + s * roll * 4, 0.58 * t, -s * tilt, "YZX");
  }
}
