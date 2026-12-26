import { unitAnimationSeed } from "./rigs/unit_animation_timing.js";

// One full left/right cycle, measured before the per-unit display scale.
const STRIDE = 1.62;
const CONTACT = 21 / 52; // End the plant on a baked sample of the 26-frame run.

export function jogPhase(instance, entity, now, pixelsPerMeter) {
  const distance = Math.hypot(entity.x - instance.jogX, entity.y - instance.jogY);
  const elapsed = now - instance.jogTime;
  instance.jogX = entity.x;
  instance.jogY = entity.y;
  instance.jogTime = now;
  // Seed formations independently. Don't turn a teleport or a visibility gap into steps.
  if (!(elapsed >= 0 && elapsed <= 250 && distance < 32)) {
    instance.jogPhase = unitAnimationSeed(entity);
  } else {
    instance.jogPhase = (instance.jogPhase + distance / (STRIDE * pixelsPerMeter)) % 1;
  }
  return instance.jogPhase;
}

// Sample only at bake time and when reconstructing the start of a fall.
// Keep the authored upper-body motion and equipment grips together.
export function installJog(T, human, run) {
  const sample = run.sample;
  const coat = human.getObjectByName("Coat");
  const root = coat.parent;
  const upper = root.children.filter(n => /^(Coat|Skirt|Helmet|Rifle|MG42|arm_[lr]|sleeve_[lr]|hand_[lr])$/.test(n.name));
  const legs = ["l", "r"].map((side, index) => ({
    sign: index ? -1 : 1,
    thigh: human.getObjectByName("leg_" + side),
    shin: human.getObjectByName("boot_" + side),
    shoe: human.getObjectByName("shoe_" + side),
  }));
  const up = new T.Vector3(0, 1, 0);
  const axis = new T.Vector3(), bend = new T.Vector3();
  function connect(segment, end) {
    axis.subVectors(end, segment.position);
    segment.scale.y = axis.length();
    segment.quaternion.setFromUnitVectors(up, axis.normalize());
  }

  run.sample = time => {
    sample(time);
    const phase = time / run.duration;
    const hip = .80 - .032 * Math.cos(4 * Math.PI * (phase - .16));
    const shift = hip + .05 - coat.position.y;
    for (const part of upper) part.position.y += shift;
    for (const { sign, thigh, shin, shoe } of legs) {
      const step = (phase + (sign < 0 ? .5 : 0)) % 1;
      const swing = Math.max(0, (step - CONTACT) / (1 - CONTACT));
      const lift = Math.sin(Math.PI * swing) ** 2;
      // Slide back at exactly the body's forward speed until toe-off.
      // Smoothstep returns the boot with matching velocity at both ends.
      const forward = STRIDE * (CONTACT / 2 - step + swing * swing * (3 - 2 * swing));
      shoe.position.set(sign * .095, .082 + .17 * lift, forward / root.scale.z);
      shoe.rotation.set(.53 * lift * (1.5 - swing), 0, 0);
      thigh.position.set(sign * .105, hip, .01);

      // Two equal rigid segments, bending toward the model's forward axis.
      axis.subVectors(shoe.position, thigh.position);
      const height = Math.sqrt(Math.max(0, .42 ** 2 - axis.lengthSq() / 4));
      axis.normalize();
      bend.set(0, 0, 1).addScaledVector(axis, -axis.z).normalize();
      shin.position.lerpVectors(thigh.position, shoe.position, .5).addScaledVector(bend, height);
      connect(thigh, shin.position);
      connect(shin, shoe.position);
    }
  };
}
