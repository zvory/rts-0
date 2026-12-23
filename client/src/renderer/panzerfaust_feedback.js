import {panzerfaustLocalDirection} from './rigs/panzerfaust_cardinal_animation.js';
import {STRIP as experimentalPanzerfaust} from "./rigs/infantry_panzerfaust_55_metadata.js";
import {experimentalInfantryMuzzle} from "./rigs/infantry_pose_animation.js";
import {rigContainerScale} from "./rigs/animation.js";
import {uprightWorldPoint} from "./upright_unit_sprite.js";
import {EXPERIMENTAL_RIFLEMAN_TRENCH} from "../config.js";
import { drawRound } from "./panzerfaust_round.js";
import { gfxNoFill, gfxCircle, gfxPoly, gfxStrokePaths, gfxFill, gfxStroke } from "./native_graphics.js";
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

export function drawPanzerfaustProjectile(g, shot, now) {
  const t = clamp01((now - shot.createdAt) / Math.max(1, shot.durationMs || 1));
  if (t >= 1) return;
  const dx = shot.toX - shot.fromX;
  const dy = shot.toY - shot.fromY;
  const len = Math.hypot(dx, dy);
  if (len < 0.001) return;
  drawRound(g, {
    x: shot.fromX + dx * t, y: shot.fromY + dy * t,
    ux: dx / len, uy: dy / len,
    travelFade: 1 - smoothstep01((t - 0.92) / 0.08),
  });
}

export function _drawPanzerfaustImpacts(state) {
  const g = this._feedbackGfx;
  if (!state || typeof state.livePanzerfaustImpacts !== "function") return;
  const now = rendererVisualNow(this);
  const impacts = state.livePanzerfaustImpacts(now).filter(hit => hit.createdAt <= now);
  for (const impact of impacts) {
    if (Number.isFinite(impact.backAngle)) drawArmorStrike(g, impact, now - impact.createdAt);
  }
  if (this._compactImpacts?.updatePanzerfaust(impacts, now)) return;
  if (!impacts.length) return;

  for (const impact of impacts) {
    const age = now - impact.createdAt;
    if (Number.isFinite(impact.backAngle)) continue;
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

// A short flash back along the shot line, independent of the hull normal.
function drawArmorStrike(g, { x, y, backAngle }, age) {
  if (age < 0 || age >= 180) return;
  const u = Math.cos(backAngle), v = Math.sin(backAngle);
  const fade = 1 - smoothstep01((age - 55) / 125);
  const reach = (17 + 16 * smoothstep01(age / 40)) * (0.45 + 0.55 * fade);
  gfxStroke(g, 0);
  function spike(length, width, color, alpha) {
    const w = width * Math.sqrt(fade);
    gfxFill(g, color, alpha * fade);
    gfxPoly(g, [
      x - 5 * u, y - 5 * v,
      x + 3 * u - w * v, y + 3 * v + w * u,
      x + length * u, y + length * v,
      x + 3 * u + w * v, y + 3 * v - w * u,
    ]);
  }
  spike(reach * 1.08, 5, 0xff9c12, 0.65);
  spike(reach, 3.6, 0xffed20, 1);
  spike(reach * 0.78, 1.65, 0xffffdb, 1);
  gfxNoFill(g);
}
