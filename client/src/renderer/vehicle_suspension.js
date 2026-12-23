import { KIND } from "../protocol.js";
import { modelScale } from "./lab_model_render.js";
import { angleDelta } from "./shared.js";

// Spring frequency (rad/s), launch impulse and outward lean. Heavy hulls
// take longer to settle, while tall trucks carry more weight into a bend.
const rides = {
  [KIND.TANK]:            { frequency: 12, pitch: 0.18, roll: 0.070 },
  [KIND.ROCKET_LAUNCHER]: { frequency: 14, pitch: 0.18, roll: 0.125 },
  [KIND.COMMAND_CAR]:     { frequency: 17, pitch: 0.19, roll: 0.105 },
  [KIND.SCOUT_CAR]:       { frequency: 20, pitch: 0.20, roll: 0.095 },
};

function spring() {
  return { angle: 0, velocity: 0 };
}

function advance(axis, dt, frequency, damping, target, impulse) {
  axis.velocity += frequency * impulse;
  axis.velocity += dt * frequency * (frequency * (target - axis.angle) - 2 * damping * axis.velocity);
  axis.angle += dt * axis.velocity;
}

function limit(value, max) {
  return Math.max(-max, Math.min(max, value));
}

export function vehicleSuspension(instance, { kind, x, y }, { now, carriageVisualFacing: facing, visualScale }) {
  const ride = rides[kind];
  if (!ride || !Number.isFinite(x + y + facing + now)) return;
  const scale = modelScale[kind] * (visualScale || 1);
  let state = instance.suspension;
  const dt = (now - state?.now) / 1000;
  const dx = x - state?.x;
  const dy = y - state?.y;
  const turn = angleDelta(state?.facing, facing);
  if (!state || dt < 0 || dt > 0.25 || dx * dx + dy * dy >= 32 ** 2 || Math.abs(turn) > 1.2) {
    // A seek or teleport must not wind the springs or spin the tires.
    instance.suspension = state = {
      x, y, facing, now, travel: 0, speed: 0, yaw: 0,
      pitch: spring(), roll: spring(), whipPitch: spring(), whipRoll: spring(),
    };
  } else if (dt > 0) {
    const heading = state.facing + turn / 2;
    const distance = dx * Math.cos(heading) + dy * Math.sin(heading);
    state.travel += distance / scale;
    state.x = x;
    state.y = y;
    state.facing = facing;
    state.now = now;

    // Filter signed velocity before differentiating so a repeated snapshot
    // doesn't look like a hard stop. Bound spring integration at low FPS.
    const steps = Math.ceil(dt * 120);
    const h = dt / steps;
    const blend = 1 - Math.exp(-h / 0.055);
    const speed = distance / dt;
    const yaw = turn / dt;
    for (let i = 0; i < steps; i++) {
      const delta = (speed - state.speed) * blend;
      state.speed += delta;
      state.yaw += (yaw - state.yaw) * blend;
      // Normalize against a 60 px/s start and a 2 rad/s corner. Increasing
      // world heading turns toward local -X, throwing the body toward +X.
      const launch = delta / 60;
      const corner = limit(state.speed * state.yaw / 120, 1);
      advance(state.pitch, h, ride.frequency, 0.52, 0, ride.pitch * launch);
      advance(state.roll, h, ride.frequency, 0.58, ride.roll * corner, 0);
      if (kind === KIND.COMMAND_CAR) {
        advance(state.whipPitch, h, 22, 0.22, 0, 0.64 * launch);
        advance(state.whipRoll, h, 22, 0.22, 0.27 * corner, 0);
      }
    }
  }
  // The front wheels follow the curvature of the driven path, including
  // reverse. Fade through zero at rest instead of dividing by tiny speeds.
  const curvature = -scale * state.yaw * state.speed / (state.speed ** 2 + 12 ** 2);
  return {
    wheelTravel: state.travel,
    curvature: kind === KIND.TANK ? 0 : curvature, // inverse model pixels
    ridePitch: limit(state.pitch.angle, 0.09),
    rideRoll: limit(state.roll.angle, 0.14),
    whipPitch: limit(state.whipPitch.angle, 0.38),
    whipRoll: limit(state.whipRoll.angle, 0.38),
  };
}
