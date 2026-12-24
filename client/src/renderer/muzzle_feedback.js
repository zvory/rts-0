import {infantryMuzzle} from "./rigs/infantry_pose_animation.js";
import {supportRecoilOffset} from './rigs/directional_support_recoil.js';
import {panzerfaustCardinalFrame} from "./rigs/panzerfaust_cardinal_animation.js";
import {INFANTRY_TRENCH} from "../config.js";
import { STATS, TICK_HZ } from "../config.js";
import { KIND, WEAPON_KIND } from "../protocol.js";
import { gfxNoFill, gfxCircle, gfxStrokeLine, gfxFill, gfxStroke } from "./native_graphics.js";
import { clamp01, isVehicleBodyKind, rendererVisualNow } from "./shared.js";
import { attackFeedbackKindForWeapon, attackFeedbackOriginForWeapon } from "./attack_feedback_origin.js";
import { muzzleFeedbackStyle } from "./weapon_feedback_style.js";
import { isDiscipleProjectile } from "./disciple_projectiles.js";
import { riflemanPoseMuzzle } from "./rigs/rifleman_experimental_png_strip.js";
import { MODEL_CAMERA_ELEVATION } from "./model_lighting.js";
import { pintleTargetHeight } from "./pintle.js";
import { uprightWorldPoint } from "./upright_unit_sprite.js";
import { rigContainerScale } from "./rigs/animation.js";
import { tankEightMuzzle } from "./rigs/tank_eight_animation.js";
import { bowLaunchOrigin } from "./rigs/bow_launch_origin.js";
import { infantryGroundAnchor, isDirectionalInfantryStrip } from './rigs/infantry_ground_alignment.js';

export function _drawMuzzleFlashes(state, colorByOwner) {
  const g = this._feedbackGfx;
  this._compactImpacts?.resetLights();
  this._grassLayer?.resetBlast();
  if (!state || typeof state.liveMuzzleFlashes !== "function") return;
  const now = rendererVisualNow(this);
  const shells = this._cannonFlights ??= new Map();
  for (const [id, shell] of shells) {
    if (now >= shell.end || now < shell.start) shells.delete(id);
  }
  const rifles = this._rifleFlights ??= new Map();
  for (const [key, flight] of rifles) {
    if (now >= flight.end || now < flight.start) rifles.delete(key);
  }
  const flashes = state.liveMuzzleFlashes(now);
  this._discipleProjectiles?.update(flashes, now, g, colorByOwner, flash => {
    const attacker = state.entityById(flash.from);
    if (!attacker) return null;
    const pool = attacker.shotReveal || attacker.aboveFogReveal
      ? this._liveRigPools?.liveShotRevealRigs : this._liveRigPools?.liveUnitRigs;
    return bowLaunchOrigin(this, pool?.get?.(attacker.id));
  });

  for (const f of flashes) {
    if (isDiscipleProjectile(f.weaponKind)) continue;
    const attacker = state.entityById(f.from);
    if (!attacker) {
      if (f.cannon) launchShell(shells, f, now, f.cannon);
      continue;
    }
    const target = state.entityById(f.to);
    const contact = target && !target.shotReveal && !target.aboveFogReveal && f.bulletContact;
    let targetPos = contact || (f.shotOrigin ? (f.targetPos || target) : (target || f.targetPos));

    const age = now - f.createdAt;
    if (age < 0 || age > 240) continue;
    const t = clamp01(age / 240);
    const fade = 1 - t;

    const feedbackKind = attackFeedbackKindForWeapon(attacker.kind, f.weaponKind);
    const style = muzzleFeedbackStyle(feedbackKind, f.weaponKind);
    const baseR = style.flashRadius;
    if (baseR <= 0) continue;

    const renderedPool = attacker.shotReveal || attacker.aboveFogReveal ? this._liveRigPools?.liveShotRevealRigs : this._liveRigPools?.liveUnitRigs;
    const renderedInstance = renderedPool?.get?.(attacker.id);
    // A live model already supplied the final muzzle. Avoid sampling a
    // second rig animation just to overwrite its projected origin.
    const modelMuzzle = (renderedInstance?.kjKind || renderedInstance?.rawRifleman3d)
      && (f.weaponKind === WEAPON_KIND.TANK_COAX ? renderedInstance.pintleMuzzle : renderedInstance.muzzle);
    let origin, directional, tank;
    if (modelMuzzle) {
      origin = uprightWorldPoint(this, renderedInstance.container.position, modelMuzzle);
    } else {
      directional = isDirectionalInfantryStrip(renderedInstance?.strip) || renderedInstance?.strip?.directional?.setupFrames > 0
        ? {strip:renderedInstance.strip} : this._infantryFrameStrip?.(attacker);
      tank = this._vehicleFrameStrip?.(attacker);
      const stat = STATS[feedbackKind] || STATS[attacker.kind] || {};
      let bodyAnchor = attacker;
      origin = directional
        ? riflemanPoseMuzzle(attacker, rigContainerScale(this._unitRenderContexts?.get?.(attacker.id)), this._unitRenderContexts?.get?.(attacker.id)?.occupiedTrench) : attackFeedbackOriginForWeapon({
        definitionsByKind: this._liveRigDefinitionsByKind,
        attacker,
        weaponKind: f.weaponKind,
        targetPos,
        state,
        now,
        map: this._map,
        stat,
      });
      if(directional?.strip?.infantryAnimation || directional?.strip?.riflemanEightAnimation || directional?.strip?.mgHumanAnimation || directional?.strip?.panzerfaustCardinalAnimation || directional?.strip?.directional?.setupFrames > 0){
        const pool=attacker.shotReveal||attacker.aboveFogReveal?this._liveRigPools?.liveShotRevealRigs:this._liveRigPools?.liveUnitRigs;
        const instance=pool?.get?.(attacker.id),context=this._unitRenderContexts?.get?.(attacker.id);
        const facing=Number.isFinite(attacker.weaponFacing)?attacker.weaponFacing:attacker.facing||0;
        const d=((Math.round((facing-Math.PI/2)/(Math.PI/8))%16)+16)%16;
        const defaultPose=directional.strip.infantryAnimation==='machine_gunner'?(context?.occupiedTrench?15:11):12;
        let fallbackFrame = d * 16 + defaultPose;
        if (directional.strip.panzerfaustCardinalAnimation) {
          fallbackFrame = panzerfaustCardinalFrame({strip: directional.strip}, attacker, context || {});
        }
        if (directional.strip.riflemanEightAnimation || directional.strip.mgHumanAnimation || directional.strip.directional?.setupFrames > 0) {
          const spec = directional.strip.directional, count = spec.directionCount;
          const direction = ((Math.round((facing - spec.firstFacing) / (Math.PI * 2 / count)) % count) + count) % count;
          fallbackFrame = spec.firingStart + direction * spec.firingFrames + Math.min(1, spec.firingFrames - 1);
        }
        // The MG candidate has no trench pose/sink; keep its flash on the rendered barrel.
        const sinkInTrench = context?.occupiedTrench
          && (!directional.strip.mgHumanAnimation || directional.strip.trenchOccupant);
        origin=infantryMuzzle(directional.strip,attacker,instance?._frameIndex>=0?instance._frameIndex:fallbackFrame,rigContainerScale(context),sinkInTrench,INFANTRY_TRENCH.sinkPx,context);
        const kick=supportRecoilOffset(directional.strip,instance?._frameIndex>=0?instance._frameIndex:fallbackFrame,context);
        origin.x+=kick.x*rigContainerScale(context);origin.y+=kick.y*rigContainerScale(context);
        bodyAnchor = infantryGroundAnchor(attacker, context);
      }
      if (directional) origin = uprightWorldPoint(this, bodyAnchor, origin);
      if (tank) origin = uprightWorldPoint(this, attacker, tankEightMuzzle(tank.strip,
        attacker, f.weaponKind, rigContainerScale(this._unitRenderContexts?.get?.(attacker.id)),
        this._unitRenderContexts?.get?.(attacker.id)));
    }
    if (!contact && modelMuzzle && f.weaponKind === WEAPON_KIND.TANK_COAX && targetPos) {
      const height = pintleTargetHeight(target?.kind);
      targetPos = uprightWorldPoint(this, targetPos, {
        x: targetPos.x,
        y: targetPos.y - height * Math.cos(MODEL_CAMERA_ELEVATION),
        modelDepth: height * Math.sin(MODEL_CAMERA_ELEVATION),
      });
    }
    this._night?.flashes.push([origin.x, origin.y, style.cannonFlare ? 154 : 25,
      style.cannonFlare ? 2.87 : .35, age, style.cannonFlare ? 164 : 70]);
    const mx = origin.x;
    const my = origin.y;
    this._grassLayer?.bendAt(mx, my, baseR * 4, fade);

    if (style.cannonFlare) {
      // A close target can be behind the muzzle, even when the gun faces it.
      const angle = attacker.weaponFacing ?? attacker.facing ??
        (targetPos ? Math.atan2(targetPos.y - attacker.y, targetPos.x - attacker.x) : 0);
      if (f.cannon) launchShell(shells, f, now, origin);
      drawCannonFlare(g, this._compactImpacts, mx, my, angle, baseR, age, f.from);
      continue;
    }

    const vehicleHit = !f.missed && target && !target.shotReveal && !target.aboveFogReveal
      && isVehicleBodyKind(target.kind);
    if (feedbackKind === KIND.RIFLEMAN) {
      const end = contact || f.targetPos || target;
      if (end) {
        // Freeze the animated muzzle at launch. Match direct_shot.rs using world centers.
        const [x, y] = f.shotOrigin || [attacker.x, attacker.y];
        const center = f.targetPos || target;
        const range = Math.hypot(center.x - x, center.y - y);
        const ticks = Math.max(1, Math.ceil(range * TICK_HZ / 2700));
        const duration = contact?.durationMs ?? ticks * 1000 / TICK_HZ;
        if (vehicleHit) drawBulletSparks(g, f, end, x, y, age - duration);
        if (age < duration && !rifles.has(f.from)) rifles.set(f.from, {
          x: mx, y: my, dx: end.x - mx, dy: end.y - my,
          start: f.createdAt, end: f.createdAt + duration,
        });
      }
    } else if (targetPos && f.shotOrigin) {
      const useMuzzle = modelMuzzle || directional || tank || renderedInstance?.rawRifleman3d;
      const sx = useMuzzle ? mx : f.shotOrigin[0], sy = useMuzzle ? my : f.shotOrigin[1];
      const dx = targetPos.x - sx, dy = targetPos.y - sy;
      const distance = Math.hypot(dx, dy);
      const duration = contact?.durationMs ?? distance / 2.7;
      const head = duration > 0 ? distance * Math.min(1, age / duration) : distance;
      if (vehicleHit) drawBulletSparks(g, f, targetPos, sx, sy, age - duration);
      if (age < duration + 7.5 / 2.7) drawBullet(g, sx, sy, dx, dy, distance, head, 12, this._night);
    } else if (targetPos) {
      if (vehicleHit) drawBulletSparks(g, f, targetPos, mx, my, age);
      gfxStrokeLine(g, mx, my, targetPos.x, targetPos.y,
        style.tracerWidth, style.tracerColor, style.tracerAlpha * fade * (this._night ? .38 : 1));
      if (style.tracerCoreWidth > 0) {
        gfxStrokeLine(g, mx, my, targetPos.x, targetPos.y,
          style.tracerCoreWidth, style.tracerCoreColor, style.tracerCoreAlpha * fade * (this._night ? .36 : 1));
      }

    }

    const suppressCircularFlash = feedbackKind === KIND.RIFLEMAN && !directional;
    if (!modelMuzzle && !renderedInstance?.rawRifleman3d && !suppressCircularFlash) {
      // Flash: bright core that scales up slightly then fades.
      const r = baseR * (0.7 + 0.45 * t);
      gfxStroke(g, 0);
      gfxFill(g, 0xfff2a8, 0.85 * fade);
      gfxCircle(g, mx, my, r);
      gfxNoFill(g);
      gfxFill(g, 0xffd84a, 0.55 * fade);
      gfxCircle(g, mx, my, r * 0.55);
      gfxNoFill(g);
    }
  }
  for (const {x, y, dx, dy, start, end} of shells.values()) {
    const head = (now - start) / (end - start);
    const distance = Math.hypot(dx, dy);
    if (distance <= 0 || head <= 0) continue;
    if (this._night) {
      this._night.flashes.push([x + dx * head, y + dy * head, 76, 1.16, 0, 1]);
      for (let i = 1; i <= 7; i++) {
        const t = head - i * 5 / distance;
        if (t >= 0) this._night.flashes.push([x + dx * t, y + dy * t, 21, .49 * (1 - i / 10), 0, 1]);
      }
    }
    const streak = (length, width, color, alpha) => {
      const tail = Math.max(0, head - length / distance);
      gfxStrokeLine(g, x + dx * tail, y + dy * tail, x + dx * head, y + dy * head,
        width, color, alpha);
    };
    streak(38, 4.5, 0xffa400, 0.32);
    streak(32, 3, 0xffd21a, 1);
    streak(21, 1.3, 0xfff9ac, 1);
  }
  for (const {x, y, dx, dy, start, end} of rifles.values()) {
    const distance = Math.hypot(dx, dy);
    drawBullet(g, x, y, dx, dy, distance, distance * (now - start) / (end - start), 0, this._night);
  }
}

// Freeze the animated muzzle once. Recoil and shooter death cannot move a fired round.
function launchShell(shells, flash, now, {x, y}) {
  const {from, createdAt: start, cannon} = flash;
  const end = start + cannon.durationMs;
  if (now < start || now >= end || shells.get(from)?.start === start) return;
  shells.set(from, {x, y, dx: cannon.toX - x, dy: cannon.toY - y, start, end});
}

// A brief fan back toward the shooter. Keep the spread stable across frames.
function drawBulletSparks(g, flash, {x, y}, sx, sy, age) {
  if (age < 0 || age >= 92) return;
  const weapon = flash.weaponKind;
  if (weapon !== WEAPON_KIND.MACHINE_GUNNER_MG && weapon !== WEAPON_KIND.SCOUT_CAR_MG
      && weapon !== WEAPON_KIND.TANK_COAX && weapon !== WEAPON_KIND.RIFLEMAN_RIFLE) return;
  const t = age / 92;
  const seed = flash.from * 13 + flash.createdAt;
  const angle = Math.atan2(sy - y, sx - x) + Math.sin(seed) * 0.45;
  for (let i = -1; i <= 1; i++) {
    const a = angle + i * 0.94;
    const reach = (11 + 3 * Math.sin(seed + i * 4)) * (0.38 + 0.62 * t);
    const tail = reach - 6 * (1 - t);
    const ux = Math.cos(a), uy = Math.sin(a);
    gfxStrokeLine(g, x + tail * ux, y + tail * uy, x + reach * ux, y + reach * uy,
      1.6, i === 0 ? 0xfff8c5 : 0xffbf50, 0.98 * (1 - t));
  }
}

function drawBullet(g, x, y, dx, dy, distance, head, offset, night) {
  const tail = Math.max(offset, head - (night ? 5 : 7.5));
  if (distance > 0 && head > tail) {
    gfxStrokeLine(g, x + dx * tail / distance, y + dy * tail / distance,
      x + dx * head / distance, y + dy * head / distance,
      night ? .76 : 1.1, night ? 0xe6aa55 : 0xffd84a, night ? .54 : .98);
  }
}

// Each facet uses barrel-local coordinates. The jet collapses before the sparks fade.
function drawCannonFlare(g, lights, x, y, angle, radius, age, seed) {
  const ux = Math.cos(angle) * radius, uy = Math.sin(angle) * radius;
  const point = (a, b) => [x + ux * a - uy * b, y + uy * a + ux * b];
  lights?.muzzleLight(...point(0.45, 0), radius, age);
  const heat = clamp01((144 - age) / 85);
  const reach = (0.65 + 0.35 * clamp01(age / 32)) * (0.35 + 0.65 * heat);
  if (heat > 0) {
    const facet = (color, ...points) => g.poly(points.flatMap(([a,b]) =>
      point(a * reach, b * Math.sqrt(heat)))).fill({color, alpha: heat * 0.94});
    for (const side of [-1, 1]) {
      const length = side > 0 ? 1.85 : 2.15;
      facet(0xef5114, [0,0], [0.66,side*0.46], [length,side*0.32], [1.2,0]);
      facet(0xff8421, [0.22,0], [0.94,side*0.53], [1.62,side*0.18], [2.85,0]);
      facet(0xffbc32, [0,0], [0.42,side*0.23], [0.94,side*0.53], [1.4,0]);
      facet(0xffe451, [0,0], [0.8,side*0.32], [2.38,0]);
      facet(0xffffd6, [-0.08,0], [0.48,side*0.18], [1.74,0]);
      facet(0xffbc32, [0,0], [0.12,side*0.79], [0.39,0]);
      facet(0xfff793, [0,0], [0.14,side*0.51], [0.25,0]);
    }
  }
  const t = age / 240;
  for (let i = 0; i < 10; i++) {
    const spread = Math.sin(seed + i * 7.7) * 0.68;
    const d = (1.8 + Math.cos(4*i)) * (0.28 + Math.sqrt(t));
    const tip = point(d, spread*d);
    const tail = point(d - 0.22*(1-t), spread*(d - 0.22*(1-t)));
    gfxStrokeLine(g, ...tail, ...tip, 1.25, i%2 ? 0xffbc32 : 0xfff793, (1-t)**1.5);
  }
}
