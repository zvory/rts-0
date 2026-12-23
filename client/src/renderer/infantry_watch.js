import { KIND, SETUP, STATE } from "../protocol.js";
import { unitAnimationSeed } from "./rigs/unit_animation_timing.js";

export const strideTicks = 14;
export const strideAngle = Math.PI / 6;

export function stepProgress(u) {
  return u * u * (3 - 2 * u);
}

export const smokeSeconds = 60;
const minute = 1800;
const infantry = new Set([KIND.RIFLEMAN, KIND.PANZERFAUST, KIND.MACHINE_GUNNER]);

function schedule(unit, tick, sequence) {
  const seed = unit.id + Math.imul(sequence, 0x9e3779b9);
  const roll = unitAnimationSeed({ id: seed });
  return {
    sequence,
    start: tick + Math.ceil(-minute * Math.log1p(-roll)),
    smoke: unitAnimationSeed({ id: seed ^ 0x5721 }) < 0.48,
    side: roll < 0.5 ? 1 : -1,
  };
}

// Use only visible squadmates. Weight the closest ones most heavily.
function outward(unit, units, facing, side) {
  let x = 0, y = 0;
  for (const other of units) {
    if (other.owner !== unit.owner || !infantry.has(other.kind)) continue;
    const dx = unit.x - other.x, dy = unit.y - other.y;
    const d = Math.hypot(dx, dy);
    if (d > 0 && d < 140) {
      x += dx * (1 / d - 1 / 140);
      y += dy * (1 / d - 1 / 140);
    }
  }
  if (Math.hypot(x, y) < 0.1) return side * 1.15;
  const delta = Math.atan2(y, x) - facing;
  return Math.atan2(Math.sin(delta), Math.cos(delta));
}

export function watchPose(instance, unit, frame, idle, facing) {
  const tick = frame?.tick;
  if (!idle || unit.state !== STATE.IDLE || unit.targetId != null || !Number.isFinite(tick)) {
    instance.watch = null;
    return null;
  }
  if (!instance.watch || tick < instance.watch.last || unit.x !== instance.watch.x || unit.y !== instance.watch.y) {
    instance.watch = { ...schedule(unit, tick + minute, tick), x: unit.x, y: unit.y };
  }
  const w = instance.watch;
  w.last = tick;
  if (tick < w.start) return null;
  // Automatic setup happens during the initial quiet minute. A deployed
  // operator can look around but must keep the weapon on its bearing.
  const mounted = unit.setupState === SETUP.DEPLOYED;
  if (unit.setupState && unit.setupState !== SETUP.PACKED && !mounted) return null;
  w.steps ??= mounted ? 0 : Math.round(outward(unit, frame.units, facing, w.side) / strideAngle);
  const age = tick - w.start;
  const turning = Math.abs(w.steps) * strideTicks;
  const returning = turning + (w.smoke ? smokeSeconds : 7) * 30;
  if (age >= returning + turning) {
    Object.assign(w, schedule(unit, tick, w.sequence + 1), { steps: null, base: null });
    return null;
  }
  const yaw = w.steps * strideAngle;
  if (age >= turning && age < returning) {
    const clip = mounted ? (w.smoke ? "mountedSmoke" : "mountedScan") : (w.smoke ? "smoke" : "scan");
    return { clip, t: (age - turning) / 30, yaw };
  }
  const back = age >= returning;
  const travel = back ? age - returning : age;
  const sign = Math.sign(w.steps) * (back ? -1 : 1);
  const phase = travel % strideTicks;
  const steps = Math.floor(travel / strideTicks) + stepProgress(phase / strideTicks);
  return {
    clip: sign > 0 ? "stepRight" : "stepLeft",
    t: phase / 30,
    yaw: (back ? yaw : 0) + sign * steps * strideAngle,
  };
}
