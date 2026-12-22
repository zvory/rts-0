import { PLAYER_PALETTE } from "./config.js";
import { KIND, SETUP, WEAPON_KIND } from "./protocol.js";
import { MODEL_FRAMES } from "./minimap_model_frames.js";

const colors = new Set(PLAYER_PALETTE);
const kinds = new Set(Object.keys(MODEL_FRAMES).map(key => key.split("-")[0]));

export function minimapModelSheet(kind, color) {
  if (!kinds.has(kind)) return null;
  const hex = color?.toLowerCase?.();
  return colors.has(hex) ? "/assets/minimap-models-" + hex.slice(1) + ".webp" : null;
}

function step(value, last) {
  return Math.round(Math.max(0, Math.min(1, value)) * last);
}

export function minimapModelPose(entity, state, now) {
  const { kind, id } = entity;
  if (kind !== KIND.RIFLEMAN && kind !== KIND.MACHINE_GUNNER && kind !== KIND.PANZERFAUST) return "idle";
  const moving = entity.state === "move";
  const deployed = kind === KIND.MACHINE_GUNNER && entity.setupState === SETUP.DEPLOYED;
  const pose = moving ? "run" : deployed || entity.state === "attack" ? "shoot" : "idle";
  if (kind !== KIND.PANZERFAUST) return pose;
  // A rifle attack doesn't draw the launcher. Only the server windup and the
  // corresponding shot can do that, including the spent tube during recoil.
  if (Number.isFinite(entity.panzerfaustWindupProgress)) {
    return "windup" + step(entity.panzerfaustWindupProgress, 8);
  }
  if (state?.weaponRecoilKind?.(id) === WEAPON_KIND.PANZERFAUST_LOADED_SHOT &&
      state.weaponRecoil(id, kind, now) > 0) {
    return "launch" + step(state.weaponRecoilPhase(id, kind, now), 5);
  }
  return entity.panzerfaustLoaded ? pose : "empty" + pose;
}

function drawFrame(ctx, sheet, [x, y, side]) {
  ctx.drawImage(sheet, x, y, side, side, -side / 2, -side / 2, side, side);
}

export function drawMinimapModel(ctx, sheet, entity, point, size, state, now) {
  const facing = Number.isFinite(entity.facing) ? entity.facing : 0;
  const aim = Number.isFinite(entity.weaponFacing) ? entity.weaponFacing : facing;
  const kind = entity.kind;
  const scale = size / (244 * 4); // Four atlas pixels per CSS pixel at the default HUD size.
  ctx.save();
  ctx.translate(point.x, point.y);
  ctx.scale(scale, scale);
  const base = MODEL_FRAMES[kind + "-base"];
  if (base) {
    ctx.rotate(facing);
    drawFrame(ctx, sheet, base);
    // The scout car turret sits behind the center, the tank's just ahead of it.
    const pivot = base[3];
    ctx.translate(pivot, 0);
    ctx.rotate(aim - facing);
    ctx.translate(-pivot, 0);
    drawFrame(ctx, sheet, MODEL_FRAMES[kind + "-gun"]);
  } else {
    const pose = minimapModelPose(entity, state, now);
    const aiming = pose.endsWith("shoot") || pose.startsWith("windup") || pose.startsWith("launch");
    ctx.rotate(aiming ? aim : facing);
    drawFrame(ctx, sheet, MODEL_FRAMES[kind + "-" + pose]);
  }
  ctx.restore();
}
