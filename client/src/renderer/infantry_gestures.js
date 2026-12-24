import { smokeSeconds, strideAngle, strideTicks, stepProgress } from "./infantry_watch.js";

// Extra rigid parts use the same baked joint palette as the GLB. Keep the
// ember and breath out of selection, shadow geometry and ordinary batches.
export function equipGestures(T, human) {
  const root = human.getObjectByName("Coat").parent;
  function prop(parent, geometry, options) {
    const mesh = new T.Mesh(geometry, new T.MeshStandardMaterial(options));
    parent.add(mesh);
    mesh.userData.gesture = true;
    mesh.userData.excludeFromPicking = true;
    return mesh;
  }
  const paper = prop(root, new T.CylinderGeometry(.014, .014, .15, 4), { color: 0xfff3d6 });
  const ember = prop(paper, new T.SphereGeometry(.019, 4, 4), { color: 0xff6410, emissive: 0xff4000, emissiveIntensity: 3 });
  ember.position.y = .078;
  const mist = Array.from({ length: 10 }, () => prop(root, new T.SphereGeometry(1, 6, 4),
    { color: 0xe5e9ea, transparent: true, opacity: .23, depthWrite: false, emissive: 0x67696b }));
  // The palette selects props by mask. Keep them hidden on articulated falls.
  paper.visible = false;
  for (const puff of mist) puff.visible = false;
  const rifle = human.getObjectByName("Rifle");
  const bolt = rifle && prop(rifle, new T.BoxGeometry(.2, .035, .035), { color: 0x89929c });
  let handle;
  if (bolt) {
    bolt.userData.gesture = false;
    bolt.position.set(.09, .069, 0);
    handle = prop(bolt, new T.BoxGeometry(.035, .035, .12), { color: 0x485264 });
    handle.position.set(-.07, 0, .06);
    handle.userData.gesture = false;
  }
  return { paper, mist, bolt, handle };
}

export function addGestures(T, human, actions, { paper, mist, bolt, handle }, kit) {
  const node = name => human.getObjectByName(name);
  const head = node("Helmet"), coat = node("Coat"), hand = node("hand_r");
  const arm = node("arm_r"), sleeve = node("sleeve_r");
  const up = new T.Vector3(0, 1, 0);
  const V = (...args) => new T.Vector3(...args);
  function link(segment, end) {
    const d = end.clone().sub(segment.position);
    segment.scale.y = d.length();
    segment.quaternion.setFromUnitVectors(up, d.normalize());
  }
  function reach(shoulder, forearm, fingers, target, bendDirection, weight) {
    if (!weight) return;
    const a = shoulder.position, b = forearm.position, c = fingers.position;
    const upperLength = shoulder.scale.y, lowerLength = forearm.scale.y;
    const pole = b.clone().sub(a).normalize().lerp(bendDirection, weight);
    c.lerp(target, weight);
    const axis = c.clone().sub(a);
    const distance = axis.length();
    axis.normalize();
    // Intersect the upper arm and forearm spheres in the elbow plane.
    const along = (upperLength ** 2 - lowerLength ** 2 + distance ** 2) / (2 * distance);
    const bend = Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2));
    pole.addScaledVector(axis, -pole.dot(axis)).normalize();
    b.copy(a).addScaledVector(axis, along).addScaledVector(pole, bend);
    link(shoulder, b);
    link(forearm, c);
  }
  const ease = T.MathUtils.smoothstep;
  if (bolt) {
    // Falls resample successive soldiers on one rig. Authored tracks do
    // not include the added bolt, so restore it before each base pose.
    for (const action of actions.values()) {
      const sample = action.sample;
      action.sample = t => {
        bolt.rotation.x = 0;
        bolt.position.x = .09;
        sample(t);
      };
    }
    const shoot = actions.get("shoot");
    actions.set("cycle", { duration: .95, steps: 114, once: true, sample(t) {
      shoot.sample(Math.min(.94, .35 + t));
      const grip = ease(t, .16, .31) - ease(t, .8, .95);
      const lift = ease(t, .29, .4) - ease(t, .71, .81);
      const pull = ease(t, .4, .54) - ease(t, .59, .72);
      head.position.add(V(.065, .085, -.065).multiplyScalar(grip));
      head.rotation.x += .22 * grip;
      bolt.rotation.x = -1.2 * lift;
      bolt.position.x = .09 - .18 * pull;
      const target = handle.position.clone().applyQuaternion(bolt.quaternion).add(bolt.position)
        .multiply(bolt.parent.scale)
        .applyQuaternion(bolt.parent.quaternion).add(bolt.parent.position);
      reach(arm, sleeve, hand, target, V(-.65, -1, -.21 * pull), grip);
      hand.rotateX(-lift);
    } });
  }
  const idle = actions.get("idle");
  const upper = coat.parent.children.filter(o => /^(Coat|Helmet|Rifle|MG42|arm_[lr]|sleeve_[lr]|hand_[lr])$/.test(o.name));
  if (kit) upper.push(kit.tube);
  const duration = strideTicks / 30;
  for (const sign of [-1, 1]) {
    actions.set(sign > 0 ? "stepRight" : "stepLeft", { duration, steps: strideTicks * 2, once: true, sample(t) {
      idle.sample(0);
      const u = t / duration;
      // Eyes and belt turn ahead of the boots. Transfer weight laterally
      // once through the pivot, without bouncing on each footfall.
      const pulse = Math.sin(Math.PI * u) ** 2;
      const shift = V(sign * .032 * Math.sin(2 * Math.PI * u), -.012 * pulse, .008 * pulse);
      const lead = -sign * .14 * pulse;
      const hip = new T.Quaternion().setFromAxisAngle(up, lead);
      for (const part of [...upper, node("Skirt")]) {
        part.position.applyQuaternion(hip).add(shift);
        part.quaternion.premultiply(hip);
      }
      head.rotateY(lead);
      for (const side of ["l", "r"]) {
        const first = (side === "r") === (sign > 0);
        const phase = T.MathUtils.clamp(2 * u - (first ? 0 : 1), 0, 1);
        const lift = Math.sin(Math.PI * phase) ** 2;
        // Cancel body yaw on the support foot. Swing the other boot
        // to its next ground position before transferring weight.
        const offset = sign * strideAngle * (stepProgress(u) - stepProgress(phase));
        const foot = node("shoe_" + side), shin = node("boot_" + side);
        foot.position.applyAxisAngle(up, offset);
        foot.quaternion.premultiply(new T.Quaternion().setFromAxisAngle(up, offset));
        foot.position.y += .023 * lift;
        shin.position.applyAxisAngle(up, offset * .55);
        shin.position.add(V(0, .009, .032).multiplyScalar(lift)).addScaledVector(shift, .5);
        node("leg_" + side).position.applyQuaternion(hip).add(shift);
        link(node("leg_" + side), shin.position);
        link(shin, foot.position);
      }
    } });
  }

  // The launcher carrier holds his rifle in the right hand.
  const side = kit ? "l" : "r";
  const sign = kit ? 1 : -1;
  const shoulder = node("arm_" + side), forearm = node("sleeve_" + side), fingers = node("hand_" + side);
  function takeDrag(mouth, out, hold, draw) {
    const a = shoulder.position, c = fingers.position;
    const rest = a.clone().add(V(sign * .17, -.26, .39));
    const target = rest.lerp(mouth.clone().addScaledVector(out, .075), draw);
    reach(shoulder, forearm, fingers, target, V(sign * .65, -1, .34), hold);
    fingers.quaternion.slerp(new T.Quaternion().setFromUnitVectors(up, out), hold);
    paper.position.copy(c);
    paper.quaternion.setFromUnitVectors(up, out);
    paper.scale.setScalar(hold);
  }

  const names = ["scan", "smoke"];
  if (actions.has("setup")) names.push("mountedScan", "mountedSmoke");
  for (const name of names) {
    const smoking = name === "smoke" || name === "mountedSmoke";
    const mounted = name.startsWith("mounted");
    const duration = smoking ? smokeSeconds : 7;
    // Interpolate the slow gestures at 15 samples/s to bound palette size.
    actions.set(name, { duration, smoking, steps: duration * (smoking ? 15 : 30), once: true, sample(t) {
      if (mounted) actions.get("setup").sample(1);
      else idle.sample(t % idle.duration);
      const settle = ease(t, .2, 1.4) - ease(t, duration - 1.7, duration - .2);
      const shift = smoking ? settle * (.52 + .48 * Math.cos(.58 * t)) : settle;
      const look = smoking ? settle * (.63 * Math.cos(.81 * t) + .37 * Math.sin(.37 * t))
        : shift * Math.cos((t - 1.4) * 1.27);
      const twist = new T.Quaternion().setFromAxisAngle(up, look * .23);
      if (mounted) {
        // Rise off the sights and lean away from the receiver. Keep the
        // supporting hand, firearm, tripod and both feet at their setup keys.
        head.position.add(V(-.085, .105, -.068).multiplyScalar(settle));
        head.rotateY(-.56 * settle);
      } else {
        for (const part of upper) {
          part.position.applyQuaternion(twist).add(V(.071 * shift, -.036 * shift, 0));
          part.quaternion.premultiply(twist);
        }
      }
      head.rotateY(look * (smoking ? .31 : .87));
      head.rotateX(.15 * look);
      if (!smoking) return;
      const hold = ease(t, .45, 1.2) - ease(t, duration - 1.45, duration - .55);
      // Keep the cigarette in hand between unevenly spaced draws.
      const lastDraw = [0, 9, 20, 32, 41, 53].findLast(start => start <= t);
      t -= lastDraw;
      const draw = ease(t, 1.25, 2.14) - ease(t, 3.38, 4.18);
      head.rotateX(.18 * draw - .27 * (ease(t, 3.4, 3.95) - ease(t, 4.4, 5.4)));
      const mouth = V(0, 0, .14).multiply(head.scale).applyQuaternion(head.quaternion).add(head.position);
      const out = V(sign * .47, -.17, .87).normalize().applyQuaternion(head.quaternion);
      takeDrag(mouth, out, hold, draw);
      mist.forEach((p, i) => {
        const age = (t - 3.68 - i * .095) / 1.72;
        p.position.copy(mouth).addScaledVector(out, .11 + .65 * age);
        p.position.y += .88 * age * age + .23 * age;
        p.position.x += .17 * Math.sin(age * 6 + i * .28) * age;
        p.scale.setScalar(age > 0 && age < 1 ? (.052 + .16 * age) * Math.sin(Math.PI * age) ** .55 : 0);
      });
    } });
  }
}
