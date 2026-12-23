import {panzerfaustLocalDirection} from './rigs/panzerfaust_cardinal_animation.js';
import {STRIP as experimentalPanzerfaust} from "./rigs/infantry_panzerfaust_55_metadata.js";
import {experimentalInfantryMuzzle} from "./rigs/infantry_pose_animation.js";
import {rigContainerScale} from "./rigs/animation.js";
import {uprightWorldPoint} from "./upright_unit_sprite.js";
import {EXPERIMENTAL_RIFLEMAN_TRENCH} from "../config.js";
import { drawRound } from "./panzerfaust_round.js";
import { gfxNoFill, gfxCircle, gfxPoly, gfxStrokeLine, gfxStrokePaths, gfxFill, gfxStroke } from "./native_graphics.js";
import {
  clamp01,
  hash2,
  rendererVisualNow,
  smoothstep01,
} from "./shared.js";

export function _drawPanzerfaustShots(state) {
  const g = this._feedbackGfx;
  if (!state || typeof state.livePanzerfaustShots !== "function") return;
  const now = rendererVisualNow(this);
  const shots = state.livePanzerfaustShots(now);
  const launchOrigins = this._experimentalPanzerfaustOrigins ??= new Map();
  const liveKeys = new Set(shots.map(shot => `${shot.from}:${shot.createdAt}:${shot.fromX}:${shot.fromY}`));
  for (const key of launchOrigins.keys()) if (!liveKeys.has(key)) launchOrigins.delete(key);
  if (!shots.length) return;

  for (const originalShot of shots) {
    let shot=originalShot;
    if (this._experimentalGraphicsEnabled) {
      const key = `${shot.from}:${shot.createdAt}:${shot.fromX}:${shot.fromY}`;
      if (!launchOrigins.has(key)) {
        const attacker = state.entityById?.(shot.from);
        const context = this._unitRenderContexts?.get?.(shot.from);
        const at = { x: shot.fromX, y: shot.fromY };
        let muzzle = at;
        const experimental = attacker && this._experimentalRiflemanFrameStrip?.(attacker, context);
        const pool = attacker?.shotReveal || attacker?.aboveFogReveal ? this._liveRigPools?.liveShotRevealRigs : this._liveRigPools?.liveUnitRigs;
        const instance = pool?.get?.(attacker?.id);
        const candidate = instance?.strip;
        if(candidate?.panzerfaustCardinalAnimation){
          const facing=Math.atan2(shot.toY-shot.fromY,shot.toX-shot.fromX),d=panzerfaustLocalDirection(candidate,{state:"idle",facing,weaponFacing:facing});
          muzzle=experimentalInfantryMuzzle(candidate,at,d*15+13,rigContainerScale(context),context?.occupiedTrench,EXPERIMENTAL_RIFLEMAN_TRENCH.sinkPx);
        }
        if (!candidate?.panzerfaustCardinalAnimation && experimental?.strip === experimentalPanzerfaust) {
          const facing = Math.atan2(shot.toY - shot.fromY, shot.toX - shot.fromX);
          const direction = ((Math.round((facing - Math.PI / 2) / (Math.PI / 8)) % 16) + 16) % 16;
          muzzle = experimentalInfantryMuzzle(experimentalPanzerfaust, at, direction * 16 + 12,
            rigContainerScale(context), context?.occupiedTrench, EXPERIMENTAL_RIFLEMAN_TRENCH.sinkPx);
        }
        // Freeze launch geometry, including the fallback when no shooter is visible.
        // Reproject for the current camera without following later shooter state.
        launchOrigins.set(key, instance?.launchMuzzle ?? muzzle);
      }
      const origin = uprightWorldPoint(this, { x: shot.fromX, y: shot.fromY }, launchOrigins.get(key));
      shot = { ...shot, fromX: origin.x, fromY: origin.y };
    }
    if (shot.contact) shot = { ...shot, toX: shot.contact.x, toY: shot.contact.y };
    const age = now - shot.createdAt;
    const dx = shot.toX - shot.fromX;
    const dy = shot.toY - shot.fromY;
    const len = Math.hypot(dx, dy);
    const angle = len > 0.001 ? Math.atan2(dy, dx) : 0;
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    const launchFade = 1 - clamp01(age / 180);

    if (launchFade > 0) {
      if(this._experimentalGraphicsEnabled){
        gfxStroke(g,0,0,0);gfxFill(g,0xffbc65,.55*launchFade);gfxPoly(g,[shot.fromX-ux*7,shot.fromY-uy*7,shot.fromX-ux*25-uy*5,shot.fromY-uy*25+ux*5,shot.fromX-ux*25+uy*5,shot.fromY-uy*25-ux*5]);gfxNoFill(g);
        gfxFill(g,0x99816a,.35*launchFade);gfxCircle(g,shot.fromX-ux*29,shot.fromY-uy*29,9*(1.5-launchFade));gfxNoFill(g);
      }
      gfxStroke(g, 0, 0x000000, 0);
      gfxFill(g, 0xfff1a8, 0.86 * launchFade);
      gfxPoly(g, [
        shot.fromX + ux * 3 - uy * 3.2,
        shot.fromY + uy * 3 + ux * 3.2,
        shot.fromX + ux * 20,
        shot.fromY + uy * 20,
        shot.fromX + ux * 4 + uy * 5.2,
        shot.fromY + uy * 4 - ux * 5.2,
      ]);
      gfxNoFill(g);
      gfxFill(g, 0x6f5c45, 0.22 * launchFade);
      gfxCircle(g, shot.fromX - ux * 2, shot.fromY - uy * 2, 7);
      gfxNoFill(g);
    }

    drawPanzerfaustProjectile(g, shot, now);
  }
}

// Shared flight and trail sampling keeps PNG rockets on the existing projectile animation.
export function rocketProjectilePose(shot, now) {
  const duration = Math.max(1, shot.durationMs || 1);
  const age = now - shot.createdAt;
  const t = clamp01(age / duration);
  const dx = shot.toX - shot.fromX;
  const dy = shot.toY - shot.fromY;
  const len = Math.hypot(dx, dy);
  const facing = len > 0.001 ? Math.atan2(dy, dx) : 0;
  return {
    x: shot.fromX + dx * t,
    y: shot.fromY + dy * t,
    facing,
    ux: Math.cos(facing),
    uy: Math.sin(facing),
    t,
    travelFade: 1 - smoothstep01(Math.max(0, t - 0.78) / 0.22),
    tail: Math.min(34, Math.max(14, len * 0.22)),
    expired: age > duration + 80,
  };
}

export function drawRocketProjectileTrail(g, pose) {
  const { x, y, ux, uy, tail, travelFade } = pose;
  gfxStrokeLine(g, x - ux * tail, y - uy * tail, x, y,
    3.2, 0x1d1812, 0.56 * travelFade);
  gfxStrokeLine(g, x - ux * tail * 0.72, y - uy * tail * 0.72, x, y,
    1.7, 0xffd65a, 0.86 * travelFade);
}

export function drawPanzerfaustProjectile(g, shot, now) {
  const pose = rocketProjectilePose(shot, now);
  if (pose.expired) return;
  drawRocketProjectileTrail(g, pose);
  if (pose.travelFade > 0) drawRound(g, pose);
}

export function _drawPanzerfaustImpacts(state) {
  const g = this._feedbackGfx;
  if (!state || typeof state.livePanzerfaustImpacts !== "function") return;
  const now = rendererVisualNow(this);
  const impacts = state.livePanzerfaustImpacts(now);
  for (const impact of impacts) {
    if (impact.strike) drawArmorStrike(g, impact, state.entityById?.(impact.strike.targetId), now - impact.createdAt);
  }
  if (this._compactImpacts?.updatePanzerfaust(impacts, now)) return;
  if (!impacts.length) return;

  for (const impact of impacts) {
    const age = now - impact.createdAt;
    if (impact.strike) continue;
    const t = clamp01(age / 720);
    const flashFade = 1 - smoothstep01(Math.max(0, t - 0.18) / 0.32);
    const dustFade = 1 - smoothstep01(Math.max(0, t - 0.32) / 0.68);
    const radius = 11 + t * 12;
    drawJaggedRing(g, impact.x, impact.y, radius * 0.72, 10, impact.seed + 3, 0.72, 1.18,
      3, 0xfff2d0, 0.92 * flashFade);
    gfxStroke(g, 0, 0x000000, 0);
    gfxFill(g, 0xffb22e, 0.26 * flashFade);
    drawJaggedBlob(g, impact.x, impact.y, radius * 1.25, 13, impact.seed + 11, 0.62, 1.0);
    gfxNoFill(g);
    gfxFill(g, 0x5f5141, 0.28 * dustFade);
    drawJaggedBlob(g, impact.x, impact.y, radius * 1.85, 17, impact.seed + 23, 0.58, 1.0);
    gfxNoFill(g);
    gfxFill(g, 0x201912, 0.18 * dustFade);
    drawJaggedBlob(g, impact.x, impact.y, radius * 0.9, 9, impact.seed + 31, 0.7, 1.0);
    gfxNoFill(g);
  }
}

function drawJaggedBlob(g, cx, cy, radius, points, seed, minScale, maxScale) {
  const poly = [];
  for (let i = 0; i < points; i += 1) {
    const a = (i / points) * Math.PI * 2;
    const n = hash2(seed + i * 17, seed - i * 31);
    const r = radius * (minScale + (maxScale - minScale) * n);
    poly.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  gfxPoly(g, poly);
}

function drawJaggedRing(g, cx, cy, radius, points, seed, minScale, maxScale, width, color, alpha) {
  const path = [];
  for (let i = 0; i <= points; i += 1) {
    const j = i % points;
    const a = (j / points) * Math.PI * 2;
    const n = hash2(seed + j * 19, seed + j * 7);
    const r = radius * (minScale + (maxScale - minScale) * n);
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    path.push([x, y]);
  }
  gfxStrokePaths(g, [path], width, color, alpha);
}

// The flash belongs to the collision. The cooling spot rides the struck plate.
function drawArmorStrike(g, hit, target, age) {
  if (age < 0 || age >= 1250) return;
  const strike = hit.strike;
  const visible = target && !target.shotReveal && !target.aboveFogReveal;
  if (!visible && age > 150) return;
  const turn = visible ? (target.facing || 0) - strike.facing : 0;
  const c = Math.cos(turn), s = Math.sin(turn);
  const x = visible ? target.x + strike.dx * c - strike.dy * s : hit.x;
  const y = visible ? target.y + strike.dx * s + strike.dy * c - 6 : hit.y;
  const u = Math.cos(strike.angle + turn), v = Math.sin(strike.angle + turn);
  const fade = 1 - smoothstep01(clamp01((age - 800) / 450));
  const heat = 1 - clamp01(age / 650);
  gfxStroke(g, 0);
  function spot(offset, radius, color, alpha) {
    gfxFill(g, color, alpha);
    drawJaggedBlob(g, x + u * offset, y + v * offset, radius, 13, hit.seed, 0.76, 1.1);
  }
  spot(3, 5.7, 0x311c18, 0.62 * fade);
  spot(3, 3.9, 0x130f11, fade);
  if (heat > 0) {
    spot(3, 3.6, 0xff4b10, heat);
    spot(3, 2.7 * heat, 0xffcb47, heat);
    spot(3, 1.7 + 0.9 * (1 - heat), 0x271413, 1 - heat ** 3);
  }
  // A very short tapered pulse along the incoming trajectory.
  if (age < 150) {
    const t = age / 150;
    const reach = 6 + 10 * Math.sin(Math.PI * Math.min(1, t * 1.6));
    for (const [width, color] of [[3.5, 0xff881c], [1.6, 0xfffee4]]) {
      const w = width * (1 - t);
      gfxFill(g, color, 1 - t * t);
      gfxPoly(g, [x - u * 4, y - v * 4, x - v * w, y + u * w,
        x + u * reach, y + v * reach, x + v * w, y - u * w]);
    }
  }
  gfxNoFill(g);
}
