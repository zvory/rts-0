import { particleMesh } from "./particle_mesh.js";

// Ground-space debris follows the hull orientation and stays under passing units.
export function drawCoals(renderer, now) {
  if (!renderer.nightBurns?.size) return;
  const mesh = (renderer.coals ??= renderer.layers.groundFeedback.addChild(particleMesh(PIXI)));
  for (const [id, burn] of renderer.nightBurns) {
    const age = (now - burn.start) / 1000;
    if (age >= 2.1 || age < 0) {
      renderer.nightBurns.delete(id);
      continue;
    }
    const { x, y, scale, facing } = burn;
    const c = Math.cos(facing),
      s = Math.sin(facing);
    let seed = id * 371;
    const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    for (let i = 0; i < 46; i++) {
      const u = (rand() - 0.55) * 41 * scale;
      const v = (rand() - 0.5) * 21 * scale;
      const px = x + u * c - v * s,
        py = y + u * s + v * c;
      const lifetime = 1.2 + rand() * 0.9;
      const size = (0.68 + rand() * 0.74) * scale;
      const heat = Math.max(0, Math.min(1, (lifetime - age) / 0.76, (age - 0.11) * 5));
      const flicker = 0.79 + 0.21 * Math.sin(age * 13 + i * 37);
      const a = heat * flicker;
      if (a <= 0) continue;
      mesh.disk(px, py, size * 3.2, 0xac310a, 0.16 * a);
      mesh.quad(px, py, size, size * 0.82, i % 4 ? 0xff7817 : 0xffd45a, a);
    }
  }
  mesh.finish();
}
