import { drawCoals } from "./night_fire.js";
import { updateItemRadiance } from "./item_radiance.js";
import { KIND } from "../protocol.js";

const ease = (x) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};

// A unit can outlive its death event in the interpolated view. Keep the original
// instance in its normal fog/depth layer until the animation has finished.
export function unitFallsFor(renderer) {
  const pending = new Map();
  function finish(id, { instance }) {
    instance.plume?.destroy();
    instance.plume = null;
    pending.delete(id);
  }
  const pool = () => renderer._liveRigPools?.liveUnitRigs;
  const matches = (pose, decal) => pose && pose.owner === decal.owner && pose.kind === decal.kind;
  return {
    start(decal) {
      if (decal.kind === KIND.WORKER && !decal.cultivatorInfantry) return false;
      const id = decal.deathEntityId;
      if (!Number.isSafeInteger(id) || id <= 0) return false;
      const instance = pool()?.get(id);
      if (!instance?.container.visible || !matches(instance.lastPose, decal)) return false;
      if (pending.has(id)) return true;
      const quiet = decal.kind === KIND.TANK && decal.quietWreck === true;
      pending.set(id, { instance, pose: instance.lastPose, received: renderer.visualNow(), start: null, quiet });
      return true;
    },
    reset() {
      renderer._grassFires?.reset();
      renderer.coals?.destroy();
      renderer.coals = null;
      renderer.nightBurns?.clear();
      for (const [id, entry] of pending) finish(id, entry);
      for (const instance of pool()?.values() ?? []) instance.lastPose = null;
    },
    draw(now) {
      for (const [id, entry] of pending) {
        const { instance, pose } = entry;
        const live = renderer._seen.liveUnitRigs.has(id);
        if (
          now < entry.received ||
          pool()?.get(id) !== instance ||
          (live && (entry.start !== null || now - entry.received > 500 || !matches(instance.lastPose, pose)))
        ) {
          finish(id, entry);
          continue;
        }
        if (live) {
          entry.pose = instance.lastPose;
          continue;
        }
        if (renderer._night && !entry.quiet && entry.start === null &&
            [KIND.TANK, KIND.SCOUT_CAR, KIND.ROCKET_LAUNCHER].includes(pose.kind)) {
          const { x, y } = instance.container;
          const scale = pose.kind === KIND.TANK ? 1 : pose.kind === KIND.SCOUT_CAR ? .68 : .89;
          (renderer.nightBurns ??= new Map()).set(id, { x, y, start: now, facing: pose.facing ?? 0, scale });
        }
        entry.start ??= now;
        instance.lastPose = null;
        const age = now - entry.start;
        const rifle = (pose.kind === KIND.BINOCULARS || pose.kind === KIND.RIFLEMAN) && !pose.launcher;
        const duration = pose.wreck ? 1150 : pose.master ? 720 : rifle ? 650 : 710;
        if (age >= duration) {
          finish(id, entry);
          continue;
        }
        if (pose.master) drawSpirit(instance, pose.kind, age);
        else {
          const shadow =
            age < (pose.wreck ? 830 : rifle ? 500 : 530) &&
            pose.shadow?.layer && pose.shadow.layer === renderer._projectedUnitShadows
              ? pose.shadow
              : null;
          const opacity = pose.wreck ? 1 - ease((age - 830) / 320)
            : rifle ? Math.min(1, (650 - age) / 175) : 1 - ease((age - 520) / 190);
          instance.container.alpha = pose.alpha * opacity;
          pose.draw(renderer, instance, pose, age, shadow, entry.quiet);
          // Isolation slots change as other units fade. Rebind the halo to this
          // frame's body and restore its visibility before upright projection.
          if (pose.itemRadianceTier) updateItemRadiance(instance, pose, now);
        }
        renderer._seen.liveUnitRigs.add(id);
      }
      if (renderer._night) drawCoals(renderer, now);
    },
  };
}

function drawSpirit(instance, kind, age) {
  if (instance.trailSprite) instance.trailSprite.visible = false;
  const { container, sprite } = instance;
  const g = instance.dissolve ??= container.addChild(new PIXI.Graphics());
  g.clear();

  const wind = kind === "wind_adept",
    war = kind === "war_adept";
  const tint = wind ? 0xaafce8 : war ? 0xffbe59 : 0xe6adff;
  g.rotation = -container.rotation;
  const t = age / 720;
  sprite.alpha = 1 - ease((t - 0.1) / 0.53);
  if (t === 0) return;
  const glow = Math.sin(Math.PI * t);
  const r = war ? 29 * ease(t * 1.5) : wind ? 19 + 6 * t : 24 * (1 - ease(t));
  if (!wind) g.circle(0, 0, r).stroke({ width: 0.52, color: tint, alpha: 0.86 * glow });
  if (!wind && !war) g.circle(0, 0, r * 0.82).stroke({ width: 0.25, color: 0xfff4fa, alpha: glow });
  for (let i = 0; i < 32; i++) {
    const f = ((i * 17) % 31) / 31;
    const a = i * 2.4 + (wind ? 6 * t : war ? 0 : -3 * t);
    const d = war ? (9 + 27 * ease(t)) * (0.45 + 0.55 * f) : wind ? r * (0.32 + 0.74 * f) : r * f;
    const x = Math.cos(a) * d;
    const y = Math.sin(a) * d * (wind ? 0.56 : 1) - (war ? 0 : t * t * (wind ? 32 : 24));
    const s = (0.4 + 0.9 * f) * glow;
    if (wind) {
      g.moveTo(x, y)
        .quadraticCurveTo(
          x + Math.sin(a) * 6,
          y - Math.cos(a) * 3,
          x + Math.sin(a - 0.35) * 11,
          y - Math.cos(a - 0.35) * 6,
        )
        .stroke({ width: s * 0.6, color: i % 3 ? tint : 0xf0fff8, alpha: glow * 0.8 });
    } else {
      const w = war ? s * 0.6 : s;
      g.poly([x - w, y, x, y - 2 * s, x + w, y, x, y + 2 * s]).fill({
        color: i % 3 ? tint : 0xfffaec,
        alpha: glow,
      });
    }
  }
}
