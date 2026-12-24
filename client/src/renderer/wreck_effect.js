import { particleMesh } from "./particle_mesh.js";
import { KIND } from "../protocol.js";

const guns = new Set([KIND.MORTAR_TEAM, KIND.ANTI_TANK_GUN, KIND.ARTILLERY]);
export const wreckKinds = new Set([
  ...guns,
  KIND.TANK,
  KIND.SCOUT_CAR,
  KIND.COMMAND_CAR,
  KIND.ROCKET_LAUNCHER,
]);

// Three deterministic wreck patterns. Their scatter and directions stay
// fixed across all particles' lifetimes, including secondary explosions.
const sparkCount = 31;
const patterns = Array.from({ length: 3 }, (_, slot) => ({
  seeds: Array.from({ length: sparkCount + 6 }, (_, n) => (((Math.sin(n * 71.34 + slot * 55) * 7123) % 1) + 1) % 1),
  rays: Array.from({ length: sparkCount }, (_, i) => {
    const angle = i * 2.4 + slot;
    return { cos: Math.cos(angle), sin: Math.sin(angle) };
  }),
}));
const fire = [
  [1.6, 0xff6414, 0.18],
  [1, 0xff8211, 0.6],
  [0.68, 0xffdd55, 0.85],
  [0.39, 0xfffee3, 1],
];

// Keep particles above opaque direct draws and isolated fading models alike.
export function drawWreckEffect(instance, kind, slot, age, night) {
  const { container } = instance;
  const g = (instance.plume ??= container.parent.addChild(particleMesh(PIXI)));
  g.position.copyFrom(container.position);
  g.zIndex = container.zIndex + 1;
  g.scale.copyFrom(container.scale);
  g.alpha = container.alpha;

  const truck = kind === KIND.ROCKET_LAUNCHER;
  const blast = kind === KIND.TANK && (night || slot === 0);
  const gun = guns.has(kind);
  const size = blast ? (night ? .96 : 1.1) : truck ? 0.87 : gun ? 0.42 : 0.65;
  if (gun) night?.flashes.push([container.x, container.y, 95 * size, 1.6, age, 320]);
  const { seeds, rays } = patterns[slot];
  // Small wind-driven sooty wisps with a warmer edge near the burst.
  for (let i = 0; i < 19; i++) {
    const u = (age - 32 * i) / (620 + seeds[i] * 370);
    if (u <= 0 || u >= 1) continue;
    const x = size * ((seeds[i + 2] - 0.5) * 26 + u * 23);
    const y = -size * (10 + u * (43 + seeds[i + 9] * 28));
    const r = size * (4 + 10 * u) * (0.6 + seeds[i + 4]);
    const a = (gun ? 0.13 : 0.28) * Math.sin(Math.PI * u);
    for (let k = 4; k > 0; k--) g.disk(x, y, (r * k) / 4, i % 3 ? 0x25242a : 0x625c53, a * 0.43);
  }
  function burst(ms, ox, oy, power) {
    if (ms < 0 || ms > 690) return;
    for (let i = 0; i < sparkCount; i++) {
      const f = seeds[i + 6],
        u = ms / (280 + 390 * f);
      if (u >= 1) continue;
      const { cos, sin } = rays[i],
        d = power * (22 + 45 * seeds[i]) * u * (2 - u);
      const x = ox + cos * d,
        y = oy + 0.66 * sin * d - power * 90 * u * (1 - u);
      const s = power * (0.6 + 1.2 * f) * (1 - u);
      g.spark(
        x,
        y,
        x - s * 3 * cos,
        y - s * 2 * sin + s * (1 - 2 * u),
        s,
        i % 4 ? (u < 0.35 ? 0xffed9d : 0xff9026) : 0x30241c,
        1 - u * u,
      );
    }
    for (let i = 0; i < 15; i++) {
      const u = (ms - seeds[i] * 55) / (125 + seeds[i + 1] * 135);
      if (u <= 0 || u >= 1) continue;
      // The flame cloud uses the same angles for every wreck.
      const { cos, sin } = patterns[0].rays[i];
      const x = ox + power * cos * u * 21,
        y = oy + power * (sin * 13 - 18) * u;
      const r = power * (6 + seeds[i + 9] * 12) * Math.sin(Math.PI * Math.sqrt(u));
      for (const [scale, color, a] of fire)
        g.disk(x, y, r * scale, color, a * (1 - u));
    }
  }
  burst(age, 0, -7, size * (blast || truck ? 1 : 0.68));
  if (blast) burst(age - (night ? 105 : 265), -6, -5, night ? .64 : .82);
  if (truck) for (let i = 0; i < 3; i++) burst(age - 170 - i * 103, -14 + i * 6, -15, 0.52);
  g.finish();
}
