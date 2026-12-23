import { CONTACT_LIFT, hullFacing, VehicleHits } from "./state_vehicle_hits.js";
import { VEHICLE_HULLS as modelHull, MORTAR_BODY, TICK_HZ, STATS, ESCAPE_TRAIL_DURATION_MS, ARTILLERY_OUTER_RADIUS_TILES, MORTAR_OUTER_RADIUS_TILES, MORTAR_IMPACT_DURATION_MS } from "./config.js";
import { EVENT, KIND, STATE, WEAPON_KIND, daoForKind, isBuilding, isUnit } from "./protocol.js";
import { sampleWeaponRecoilCycle } from "./weapon_recoil_cycle.js";

const SHOT_REVEAL_MS = 1500;
const MORTAR_IMPACT_GRACE_MS = 120;
const MISS_TOAST_MS = 760;
const WEAPON_KINDS = new Set(Object.values(WEAPON_KIND));
const DISCIPLE_PROJECTILE_KINDS = new Set([WEAPON_KIND.DISCIPLE_ARROW, WEAPON_KIND.DISCIPLE_ORB]);

// Intersect the incoming line with the near face of the visible hull.
function hullContact(shot, target, tileSize) {
  const stats = STATS[target?.kind];
  const building = tileSize && isBuilding(target?.kind);
  const body = building
    ? { length: stats?.footW * tileSize, width: stats?.footH * tileSize }
    : modelHull[target?.kind] || stats?.body;
  if (!body) return null;
  const a = building ? 0 : hullFacing(target), c = Math.cos(a), s = Math.sin(a);
  const dx = shot.fromX - target.x, dy = shot.fromY - target.y;
  const forward = (dx * c + dy * s) * 2 / body.length;
  const side = (dy * c - dx * s) * 2 / body.width;
  const distance = Math.max(Math.abs(forward), Math.abs(side));
  if (!(distance > 1)) return null;
  const normal = Math.abs(forward) > Math.abs(side)
    ? a + (forward < 0 ? Math.PI : 0)
    : a + Math.sign(side) * Math.PI / 2;
  return { x: target.x + dx / distance, y: target.y + dy / distance - CONTACT_LIFT, normal };
}

// MG rays stop at the simulation body, including collision clearance.
// A deployed gun may also face across its travel footprint.
function withinHitBounds(target, x, y) {
  const body = target.kind === KIND.MORTAR_TEAM ? MORTAR_BODY : STATS[target.kind].body;
  const pad = body.clearance + .01; // Allow for world-coordinate rounding.
  if (target.kind === KIND.MORTAR_TEAM || target.kind === KIND.ANTI_TANK_GUN) {
    return Math.hypot(x, y) <= body.width / 2 + pad;
  }
  const c = Math.cos(target.facing || 0), s = Math.sin(target.facing || 0);
  const along = Math.abs(x * c + y * s), across = Math.abs(y * c - x * s);
  if (target.kind === KIND.TANK || target.kind === KIND.ARTILLERY) {
    return along <= body.length / 2 + pad && across <= body.width / 2 + pad;
  }
  // Cars and trucks have rounded ends.
  return Math.hypot(Math.max(0, along - (body.length - body.width) / 2), across) <= body.width / 2 + pad;
}

function recordBulletContact(ev, end, entityById, hits, createdAt) {
  if (!end || !ev.to || (ev.weaponKind !== WEAPON_KIND.MACHINE_GUNNER_MG
      && ev.weaponKind !== WEAPON_KIND.SCOUT_CAR_MG && ev.weaponKind !== WEAPON_KIND.TANK_COAX
      && ev.weaponKind !== WEAPON_KIND.RIFLEMAN_RIFLE)) return;
  const target = entityById?.(ev.to);
  const body = modelHull[target?.kind];
  if (!body || target.shotReveal || target.aboveFogReveal || target.visionOnly) return;
  const source = ev.shotOrigin ? null : ev.reveal ?? entityById?.(ev.from);
  const dx = (ev.shotOrigin?.[0] ?? source?.x) - end.x;
  const dy = (ev.shotOrigin?.[1] ?? source?.y) - end.y;
  const facing = hullFacing(target);
  const c = Math.cos(facing), s = Math.sin(facing);
  const x = end.x - target.x, y = end.y - target.y;
  const u = x * c + y * s, v = y * c - x * s;
  const du = dx * c + dy * s, dv = dy * c - dx * s;
  const halfL = body.length / 2, halfW = body.width / 2;
  // Extend a confirmed MG ray beyond its endpoint only while that point
  // still lies on the vehicle. Never chase a target that has moved away.
  const outside = Math.abs(u) > halfL || Math.abs(v) > halfW;
  if (outside && (!ev.shotOrigin || ev.weaponKind === WEAPON_KIND.RIFLEMAN_RIFLE ||
      !withinHitBounds(target, x, y))) return;
  const t = Math.min(du ? (Math.sign(du) * halfL - u) / du : Infinity,
                     dv ? (Math.sign(dv) * halfW - v) / dv : Infinity);
  if (!(t < 1)) return;
  // The line may graze the collision padding without crossing the model.
  if (outside && (Math.abs(u + du * t) > halfL + 1e-6 || Math.abs(v + dv * t) > halfW + 1e-6)) return;
  // Rifles use simulation ticks between centers. MG tracers travel only
  // to the visible strike, even when drawn from an animated muzzle.
  const durationMs = ev.weaponKind === WEAPON_KIND.RIFLEMAN_RIFLE
    ? Math.max(1, Math.ceil(Math.hypot(dx, dy) * TICK_HZ / 2700)) * 1000 / TICK_HZ
    : ev.shotOrigin ? Math.hypot(dx * (1 - t), dy * (1 - t) + CONTACT_LIFT) / 2.7 : 0;
  const contact = { x: end.x + dx * t, y: end.y + dy * t - CONTACT_LIFT, durationMs };
  hits.add(target, contact, createdAt + durationMs, false);
  return contact;
}

export class VisualEffectBuffers {
  vehicleHits = new VehicleHits();

  constructor() {
    /** @type {Array<{fromX:number,fromY:number,toX:number,toY:number,seed:number,createdAt:number}>} */
    this.escapeTrails = [];
    /** @type {Array<{fromX:number,fromY:number,toX:number,toY:number,durationMs:number,createdAt:number}>} */
    this.smokeCanisters = [];
    /** @type {Array<{from:number,to:number,targetPos?:object,weaponKind?:string,createdAt:number}>} */
    this.muzzleFlashes = [];
    /** @type {Array<{id:number,to:number,createdAt:number}>} */
    this.missToasts = [];
    /** @type {Array<{x:number,y:number,createdAt:number}>} */
    this.mortarLaunches = [];
    /** @type {Array<{flightId:number,from:number,rocket:boolean,fromX:number,fromY:number,toX:number,toY:number,radiusTiles:number,durationMs:number,seed:number,createdAt:number,impactAt?:number}>} */
    this.mortarShells = [];
    /** @type {Array<{flightId?:number,tentative?:boolean,rocket?:boolean,fromX?:number,fromY?:number,x:number,y:number,radiusTiles:number,durationMs:number,seed?:number,createdAt:number}>} */
    this.mortarTargets = [];
    /** @type {Array<{x:number,y:number,radiusTiles:number,seed:number,createdAt:number}>} */
    this.mortarImpacts = [];
    /** @type {Array<{x:number,y:number,radiusTiles:number,delayTicks:number,seed:number,createdAt:number}>} */
    this.artilleryTargets = [];
    /** @type {Array<{x:number,y:number,facing:number,seed:number,createdAt:number}>} */
    this.artilleryLaunches = [];
    /** @type {Array<{x:number,y:number,radiusTiles:number,seed:number,createdAt:number}>} */
    this.artilleryImpacts = [];
    /** @type {Array<{from?:number,fromX:number,fromY:number,toX:number,toY:number,durationMs:number,seed:number,createdAt:number}>} */
    this.panzerfaustShots = [];
    /** @type {Array<{x:number,y:number,seed:number,createdAt:number}>} */
    this.panzerfaustImpacts = [];
    /** @type {Map<number, number|{startedAt:number,weaponKind?:string}>} attacker id -> latest shot receive time. */
    this.weaponRecoilById = new Map();
    this.tankCoaxRecoilById = new Map();
    /** @type {Array<{x:number,y:number,createdAt:number}>} */
    this.pendingMortarTargets = [];
    /** @type {Map<number, object>} attacker id -> temporary fog reveal entity. */
    this.shotRevealsById = new Map();
    this._nextMissToastId = 1;
    this._nextMortarFlightId = 1;
  }

  applyEscapeTransitions(entities, previousById, now) {
    for (const entity of entities) {
      const previous = previousById.get(entity.id);
      // Both endpoints must have been received through the recipient's fog-filtered snapshots.
      // Charge cancellation at a destroyed Shop must not create a stationary teleport effect.
      if (!previous?.escapeTreasure || entity.escapeTreasure || entity.hp <= 0) continue;
      if (![previous.x, previous.y, entity.x, entity.y].every(Number.isFinite)) continue;
      if (Math.hypot(entity.x - previous.x, entity.y - previous.y) < 32) continue;
      this.escapeTrails.push({
        fromX: previous.x, fromY: previous.y, toX: entity.x, toY: entity.y,
        createdAt: now, seed: entity.id,
      });
    }
    trimHead(this.escapeTrails, 64);
  }

  liveEscapeTrails(now) {
    this.escapeTrails = this.escapeTrails.filter((trail) => now - trail.createdAt < ESCAPE_TRAIL_DURATION_MS);
    return this.escapeTrails;
  }

  pruneRecoilForSnapshot(curById) {
    for (const records of [this.weaponRecoilById, this.tankCoaxRecoilById]) {
      for (const id of records.keys()) {
        if (!curById.has(id)) records.delete(id);
      }
    }
  }

  applyAttackReveals(events, now) {
    for (const ev of events) {
      if (
        !ev ||
        (ev.e !== EVENT.ATTACK && ev.e !== EVENT.MORTAR_IMPACT) ||
        typeof ev.from !== "number"
      ) {
        continue;
      }
      const reveal = this._normalizeAttackReveal(ev, now);
      if (!reveal) continue;
      this.shotRevealsById.set(ev.from, reveal);
    }
    // A final shot and a visible death can share a snapshot in either order.
    // Keep the projectile, but never draw a standing ghost over the casualty.
    if (this.shotRevealsById.size) {
      for (const ev of events) {
        if (ev?.e === EVENT.DEATH) this.shotRevealsById.delete(ev.id);
      }
    }
  }

  applySnapshotEvents(events, snapshotTime, entityById, eventTimes, entities = [], tileSize, previous) {
    for (const shot of this.panzerfaustShots) {
      const target = shot.targetId != null && entityById?.(shot.targetId);
      if (target && !target.shotReveal && !target.aboveFogReveal) {
        const contact = hullContact(shot, target);
        shot.contact = shot.launchContact?.turret ? this.vehicleHits.turretContact(target, contact, true) : contact;
      }
    }
    const burstIndices = new Map();
    // Sampled replays combine several ticks. Only shots on the same tick share a burst.
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      const now = eventTimes?.[i] ?? snapshotTime;
      if (eventTimes && i && now !== eventTimes[i - 1]) burstIndices.clear();
      if (ev && ev.e === EVENT.ATTACK && typeof ev.from === "number" && typeof ev.to === "number") {
        const targetPos = eventTargetPos(ev);
        const next = events[i + 1];
        const missed = next?.e === EVENT.MISS && next.to === ev.to;
        let cannon;
        if (ev.weaponKind === WEAPON_KIND.TANK_CANNON || ev.weaponKind === WEAPON_KIND.ANTI_TANK_GUN) {
          const source = ev.reveal ?? entityById?.(ev.from);
          const target = entityById?.(ev.to) ?? events.find(e => e?.e === EVENT.DEATH && e.id === ev.to);
          const end = targetPos ?? target;
          if (source && end) {
            // Match DirectShotStore using center distance, even for a near-face strike.
            const range = Math.hypot(end.x - source.x, end.y - source.y);
            const durationMs = Math.max(1, Math.ceil(range * TICK_HZ / 2100)) * 1000 / TICK_HZ;
            const contact = !missed && target && !target.shotReveal && !target.aboveFogReveal
              ? this.vehicleHits.turretContact(target, hullContact({ fromX: source.x, fromY: source.y }, target, tileSize))
              : null;
            cannon = { x: source.x, y: source.y, toX: contact?.x ?? end.x, toY: contact?.y ?? end.y, durationMs };
            this.vehicleHits.add(target, contact, now + durationMs, true);
            if (contact) this.addDirectImpact(target, now + durationMs, contact,
              Math.atan2(source.y - target.y, source.x - target.x));
          }
        }
        const daoShot = DISCIPLE_PROJECTILE_KINDS.has(ev.weaponKind);
        const daoShooter = daoShot && typeof entityById === "function" ? entityById(ev.from) : null;
        const daoTarget = daoShot && !targetPos && typeof entityById === "function" ? entityById(ev.to) : null;
        if (ev.from !== ev.to && ev.weaponKind !== WEAPON_KIND.WARRIOR_SWORD) {
          if (ev.weaponKind === WEAPON_KIND.ANTI_TANK_GUN) {
            const gun = entityById?.(ev.from) ?? ev.reveal;
            const facing = gun?.weaponFacing ?? gun?.facing;
            if (Number.isFinite(gun?.x) && Number.isFinite(gun.y) && Number.isFinite(facing)) {
              // Share the mortar dust animation without creating a shell or target marker.
              this.mortarLaunches.push({
                x: gun.x, y: gun.y, facing, seed: (ev.from + now) >>> 0, createdAt: now,
              });
            }
          }
          const createdAt = now + (ev.shotOrigin ? (burstIndices.get(ev.from) || 0) * 20 : 0);
          const contact = !missed
            ? recordBulletContact(ev, targetPos, entityById, this.vehicleHits, createdAt) : undefined;
          this.muzzleFlashes.push({
            from: ev.from,
            to: ev.to,
            targetPos: targetPos || (daoTarget ? { x: daoTarget.x, y: daoTarget.y } : null),
            cannon,
            missed,
            bulletContact: contact,
            daoOwner: daoShooter?.owner ?? null,
            daoOrigin: daoShooter ? { x: daoShooter.x, y: daoShooter.y } : null,
            weaponKind: normalizedWeaponKind(ev.weaponKind),
            shotOrigin: ev.shotOrigin ?? (ev.weaponKind === WEAPON_KIND.RIFLEMAN_RIFLE
              && Number.isFinite(ev.reveal?.x) && Number.isFinite(ev.reveal?.y)
              ? [ev.reveal.x, ev.reveal.y] : undefined),
            createdAt,
          });
        }
        if (ev.shotOrigin) burstIndices.set(ev.from, (burstIndices.get(ev.from) || 0) + 1);
        const recoilRecords = ev.weaponKind === WEAPON_KIND.TANK_COAX
          ? this.tankCoaxRecoilById : this.weaponRecoilById;
        recoilRecords.set(ev.from, recoilRecord(now, ev.weaponKind));
      } else if (ev && ev.e === EVENT.MISS && typeof ev.to === "number") {
        this.missToasts.push({
          id: this._nextMissToastId++,
          to: ev.to,
          createdAt: now,
        });
      } else if (ev && ev.e === EVENT.SMOKE_LAUNCH) {
        this.addSmokeCanister(ev, now);
      } else if (ev && ev.e === EVENT.MORTAR_LAUNCH) {
        this.addMortarLaunch(ev, now, entityById);
      } else if (ev && ev.e === EVENT.MORTAR_WARNING) {
        this.mortarTargets = this.mortarTargets.filter(t => !t.tentative || t.x !== ev.x || t.y !== ev.y);
        this.mortarTargets.push({
          tentative: ev.tentative === true,
          x: ev.x, y: ev.y, radiusTiles: ev.radiusTiles,
          durationMs: Math.max(1, (ev.delayTicks / 30) * 1000),
          createdAt: now,
        });
      } else if (ev && ev.e === EVENT.MORTAR_IMPACT) {
        this.vehicleHits.blast(this.addMortarImpact(ev, now), entities, previous, tileSize);
      } else if (ev && ev.e === EVENT.ARTILLERY_TARGET) {
        this.addArtilleryTarget(ev, now, entityById);
      } else if (ev && ev.e === EVENT.ARTILLERY_IMPACT) {
        this.vehicleHits.blast(this.addArtilleryImpact(ev, now), entities, previous, tileSize);
      } else if (ev && ev.e === EVENT.PANZERFAUST_LAUNCH) {
        const target = entities.find(e => (modelHull[e.kind] || STATS[e.kind]?.body) && !e.shotReveal && !e.aboveFogReveal
          && Math.hypot(e.x - ev.toX, e.y - ev.toY) <= 2);
        this.addPanzerfaustShot(ev, now, target);
      } else if (ev && ev.e === EVENT.PANZERFAUST_IMPACT) {
        this.addPanzerfaustImpact(ev, now, entityById);
      }
    }
    this._trimQueues();
  }

  addMortarLaunch(ev, now = performance.now(), entityById = null) {
    if (
      !Number.isFinite(ev.fromX) ||
      !Number.isFinite(ev.fromY) ||
      !Number.isFinite(ev.toX) ||
      !Number.isFinite(ev.toY)
    ) {
      return;
    }
    const delayTicks = Number.isFinite(ev.delayTicks) ? Math.max(0, ev.delayTicks) : 0;
    const durationMs = Math.max(1, (delayTicks / 30) * 1000);
    const radiusTiles = Number.isFinite(ev.radiusTiles) ? ev.radiusTiles : MORTAR_OUTER_RADIUS_TILES;
    const seed = Math.floor(ev.toX * 13 + ev.toY * 7 + now) >>> 0;
    if (typeof ev.from === "number") {
      this.weaponRecoilById.set(ev.from, recoilRecord(now, WEAPON_KIND.MORTAR_TEAM_MORTAR));
    }
    this.pendingMortarTargets = this.pendingMortarTargets.filter(
      (p) => Math.hypot(p.x - ev.toX, p.y - ev.toY) > 2,
    );
    const shooter = typeof entityById === "function" ? entityById(ev.from) : null;
    this.mortarLaunches.push({
      facing: shooter?.facing,
      x: ev.fromX,
      y: ev.fromY,
      toX: ev.toX,
      toY: ev.toY,
      seed,
      createdAt: now,
      rocket: ev.rocket === true,
    });
    const flightId = this._nextMortarFlightId++;
    this.mortarShells.push({
      flightId,
      from: ev.from,
      owner: shooter?.owner,
      facing: shooter?.facing,
      shooterX: shooter?.x,
      shooterY: shooter?.y,
      fromX: ev.fromX,
      fromY: ev.fromY,
      toX: ev.toX,
      toY: ev.toY,
      radiusTiles,
      durationMs,
      seed,
      createdAt: now,
      rocket: ev.rocket === true,
    });
    this.mortarTargets = this.mortarTargets.filter(t => !t.tentative || t.x !== ev.toX || t.y !== ev.toY);
    this.mortarTargets.push({
      flightId,
      fromX: ev.fromX,
      fromY: ev.fromY,
      x: ev.toX,
      y: ev.toY,
      radiusTiles,
      durationMs,
      seed,
      createdAt: now,
      rocket: ev.rocket === true,
    });
  }

  addMortarImpact(ev, now = performance.now()) {
    if (!Number.isFinite(ev.x) || !Number.isFinite(ev.y)) return;
    const radiusTiles = Number.isFinite(ev.radiusTiles) ? ev.radiusTiles : MORTAR_OUTER_RADIUS_TILES;
    // Resolve one round per event, even when several crews share an aim point.
    const rocket = ev.rocket === true;
    const shellIndex = this.mortarShells.findIndex(f => f.impactAt == null && f.rocket === rocket
      && (ev.from == null || f.from === ev.from) && f.radiusTiles === radiusTiles
      && Math.hypot(f.toX - ev.x, f.toY - ev.y) <= 2);
    const shell = this.mortarShells[shellIndex];
    let impactAt = now;
    if (shell) {
      // Absorb snapshot jitter within the same grace period as a late impact.
      // Never replay a full flight after a long stall or a batched snapshot.
      if (!shell.rocket) impactAt = Math.max(now, Math.min(now + MORTAR_IMPACT_GRACE_MS, shell.createdAt + shell.durationMs));
      if (impactAt > now) {
        shell.durationMs = impactAt - shell.createdAt;
        shell.impactAt = impactAt;
      } else {
        this.mortarShells.splice(shellIndex, 1);
      }
    }
    // An impact without a flight can clear a confirmed warning, never tentative aim.
    const marker = shell
      ? this.mortarTargets.findIndex(t => t.flightId === shell.flightId)
      : this.mortarTargets.findIndex(t => !rocket && !t.tentative && t.flightId == null
        && t.radiusTiles === radiusTiles && Math.hypot(t.x - ev.x, t.y - ev.y) <= 2);
    if (marker >= 0) this.mortarTargets.splice(marker, 1);
    this.mortarImpacts.push({
      x: ev.x,
      y: ev.y,
      radiusTiles,
      seed: Math.floor(ev.x * 13 + ev.y * 7 + now) >>> 0,
      createdAt: impactAt,
      rocket,
    });
    return this.mortarImpacts.at(-1);
  }

  addArtilleryTarget(ev, now = performance.now(), entityById = null) {
    if (!Number.isFinite(ev.x) || !Number.isFinite(ev.y)) return;
    if (typeof ev.from === "number") {
      this.weaponRecoilById.set(ev.from, recoilRecord(now, WEAPON_KIND.ARTILLERY_GUN));
      const shooter = typeof entityById === "function" ? entityById(ev.from) : null;
      if (shooter && Number.isFinite(shooter.x) && Number.isFinite(shooter.y)) {
        const facing = Number.isFinite(shooter.weaponFacing)
          ? shooter.weaponFacing
          : Number.isFinite(shooter.facing)
            ? shooter.facing
            : 0;
        this.artilleryLaunches.push({
          x: shooter.x,
          y: shooter.y,
          facing,
          seed: Math.floor(shooter.x * 23 + shooter.y * 29 + now) >>> 0,
          createdAt: now,
        });
      }
    }
    this.artilleryTargets.push({
      x: ev.x,
      y: ev.y,
      radiusTiles: Number.isFinite(ev.radiusTiles)
        ? ev.radiusTiles
        : ARTILLERY_OUTER_RADIUS_TILES,
      delayTicks: Number.isFinite(ev.delayTicks) ? Math.max(0, ev.delayTicks) : 0,
      seed: Math.floor(ev.x * 17 + ev.y * 11 + now) >>> 0,
      createdAt: now,
    });
  }

  addArtilleryImpact(ev, now = performance.now()) {
    if (!Number.isFinite(ev.x) || !Number.isFinite(ev.y)) return;
    this.artilleryImpacts.push({
      x: ev.x,
      y: ev.y,
      radiusTiles: Number.isFinite(ev.radiusTiles)
        ? ev.radiusTiles
        : ARTILLERY_OUTER_RADIUS_TILES,
      seed: Math.floor(ev.x * 19 + ev.y * 23 + now) >>> 0,
      createdAt: now,
    });
    return this.artilleryImpacts.at(-1);
  }

  addPanzerfaustShot(ev, now = performance.now(), target) {
    if (
      !Number.isFinite(ev.fromX) ||
      !Number.isFinite(ev.fromY) ||
      !Number.isFinite(ev.toX) ||
      !Number.isFinite(ev.toY)
    ) {
      return;
    }
    const delayTicks = Number.isFinite(ev.delayTicks) ? Math.max(0, ev.delayTicks) : 15;
    const durationMs = Math.max(80, (delayTicks / 30) * 1000);
    if (typeof ev.from === "number") {
      this.weaponRecoilById.set(ev.from, recoilRecord(now, WEAPON_KIND.PANZERFAUST_LOADED_SHOT));
    }
    const contact = this.vehicleHits.turretContact(target, hullContact(ev, target));
    this.panzerfaustShots.push({
      targetId: target?.id, contact, launchContact: contact,
      from: typeof ev.from === "number" ? ev.from : undefined,
      fromX: ev.fromX,
      fromY: ev.fromY,
      toX: ev.toX,
      toY: ev.toY,
      durationMs,
      seed: Math.floor(ev.fromX * 17 + ev.toY * 19 + now) >>> 0,
      createdAt: now,
    });
  }

  addPanzerfaustImpact(ev, now = performance.now(), entityById) {
    if (!Number.isFinite(ev.x) || !Number.isFinite(ev.y)) return;
    let contact = null;
    let backAngle;
    for (const [i, shot] of this.panzerfaustShots.entries()) {
      const target = shot.targetId != null && entityById?.(shot.targetId);
      if (target && !target.shotReveal && !target.aboveFogReveal && Math.hypot(target.x - ev.x, target.y - ev.y) <= 2) {
        contact = shot.contact ?? hullContact(shot, target);
        this.vehicleHits.add(target, contact, now, true);
      } else if (Math.hypot(shot.toX - ev.x, shot.toY - ev.y) <= 2) {
        contact = shot.launchContact;
      } else continue;
      if (contact) backAngle = Math.atan2(shot.fromY - ev.y, shot.fromX - ev.x);
      this.panzerfaustShots.splice(i, 1);
      break;
    }
    this.addDirectImpact(ev, now, contact, backAngle);
  }

  addDirectImpact(ev, now, contact, backAngle) {
    this.panzerfaustImpacts.push({
      x: ev.x, y: ev.y, ...contact, backAngle,
      seed: Math.floor(ev.x * 29 + ev.y * 31 + now) >>> 0,
      createdAt: now,
    });
  }

  addSmokeCanister(ev, now = performance.now()) {
    if (
      !Number.isFinite(ev.fromX) ||
      !Number.isFinite(ev.fromY) ||
      !Number.isFinite(ev.toX) ||
      !Number.isFinite(ev.toY)
    ) {
      return;
    }
    const delayTicks = Number.isFinite(ev.delayTicks) ? Math.max(0, ev.delayTicks) : 0;
    const durationMs = (delayTicks / 30) * 1000;
    if (durationMs <= 0) return;
    this.smokeCanisters.push({
      fromX: ev.fromX,
      fromY: ev.fromY,
      toX: ev.toX,
      toY: ev.toY,
      durationMs,
      createdAt: now,
    });
  }

  liveSmokeCanisters(now) {
    this.smokeCanisters = this.smokeCanisters.filter((f) => now - f.createdAt <= f.durationMs);
    return this.smokeCanisters;
  }

  liveMortarLaunches(now) {
    const ttlMs = 360;
    this.mortarLaunches = this.mortarLaunches.filter((f) => now - f.createdAt <= ttlMs);
    return this.mortarLaunches;
  }

  liveMortarShells(now) {
    this.mortarShells = this.mortarShells.filter((f) => f.impactAt != null
      ? now < f.impactAt : now - f.createdAt <= f.durationMs + MORTAR_IMPACT_GRACE_MS);
    return this.mortarShells;
  }

  liveMortarTargets(now) {
    this.mortarTargets = this.mortarTargets.filter((f) => now - f.createdAt <= f.durationMs + (f.tentative ? 0 : MORTAR_IMPACT_GRACE_MS));
    return this.mortarTargets;
  }

  liveMortarImpacts(now) {
    const ttlMs = MORTAR_IMPACT_DURATION_MS;
    this.mortarImpacts = this.mortarImpacts.filter((f) => now - f.createdAt <= ttlMs);
    return this.mortarImpacts.filter(f => now >= f.createdAt);
  }

  liveArtilleryTargets(now) {
    this.artilleryTargets = this.artilleryTargets.filter((f) => {
      const ttlMs = Math.max(900, ((f.delayTicks || 0) / 30) * 1000 + 350);
      return now - f.createdAt <= ttlMs;
    });
    return this.artilleryTargets;
  }

  liveArtilleryLaunches(now) {
    const ttlMs = 820;
    this.artilleryLaunches = this.artilleryLaunches.filter((f) => now - f.createdAt <= ttlMs);
    return this.artilleryLaunches;
  }

  liveArtilleryImpacts(now) {
    const ttlMs = 850;
    this.artilleryImpacts = this.artilleryImpacts.filter((f) => now - f.createdAt <= ttlMs);
    return this.artilleryImpacts;
  }

  livePanzerfaustShots(now) {
    this.panzerfaustShots = this.panzerfaustShots.filter(
      (f) => now - f.createdAt <= f.durationMs + 160,
    );
    return this.panzerfaustShots;
  }

  livePanzerfaustImpacts(now) {
    this.panzerfaustImpacts = this.panzerfaustImpacts.filter((f) => now - f.createdAt <= 720);
    return this.panzerfaustImpacts;
  }

  liveMuzzleFlashes(now) {
    const ttlMs = 240;
    this.muzzleFlashes = this.muzzleFlashes.filter((f) => now - f.createdAt <=
      (DISCIPLE_PROJECTILE_KINDS.has(f.weaponKind) ? 600 : Math.max(ttlMs, f.cannon?.durationMs || 0)));
    return this.muzzleFlashes;
  }

  liveMissToasts(now) {
    this.missToasts = this.missToasts.filter((f) => now - f.createdAt <= MISS_TOAST_MS);
    return this.missToasts;
  }

  weaponRecoil(id, kind, now, weaponKind) {
    const sample = this._weaponRecoilSample(id, kind, now, weaponKind);
    if (!sample) return 0;
    return sample.progress;
  }

  weaponRecoilPhase(id, kind, now, weaponKind) {
    const sample = this._weaponRecoilSample(id, kind, now, weaponKind);
    return sample?.phase || 0;
  }

  weaponRecoilKind(id) {
    return normalizedWeaponKind(this.weaponRecoilById.get(id)?.weaponKind);
  }

  _weaponRecoilSample(id, kind, now, weaponKind) {
    if (typeof now !== "number") {
      now = kind;
      kind = undefined;
      weaponKind = undefined;
    }
    const records = weaponKind === WEAPON_KIND.TANK_COAX
      ? this.tankCoaxRecoilById : this.weaponRecoilById;
    const record = records.get(id);
    const startedAt = typeof record === "number" ? record : record?.startedAt;
    if (typeof startedAt !== "number") return null;
    const recoilWeaponKind = normalizedWeaponKind(weaponKind) || normalizedWeaponKind(record?.weaponKind);
    const age = now - startedAt;
    const sample = sampleWeaponRecoilCycle(kind, age, recoilWeaponKind);
    if (!sample.active) records.delete(id);
    return sample.active ? sample : null;
  }

  shotRevealEntityViews(now, visibleIds) {
    const out = [];
    for (const [id, reveal] of this.shotRevealsById) {
      if (visibleIds.has(id) || now > reveal.shotRevealExpiresAt) {
        this.shotRevealsById.delete(id);
        continue;
      }
      out.push({ ...reveal });
    }
    return out;
  }

  _normalizeAttackReveal(ev, now) {
    const r = ev.reveal;
    if (!r || !isUnit(r.kind)) return null;
    if (!Number.isFinite(r.x) || !Number.isFinite(r.y)) return null;
    const targetPos = eventTargetPos(ev)
      ?? (Number.isFinite(ev.x) && Number.isFinite(ev.y) ? { x: ev.x, y: ev.y } : null);
    const targetAngle = targetPos && Number.isFinite(targetPos.x) && Number.isFinite(targetPos.y)
      ? Math.atan2(targetPos.y - r.y, targetPos.x - r.x)
      : null;
    const facing = Number.isFinite(r.facing) ? r.facing : (targetAngle ?? 0);
    const weaponFacing = Number.isFinite(r.weaponFacing) ? r.weaponFacing : facing;
    return {
      id: ev.from,
      owner: typeof r.owner === "number" ? r.owner : 0,
      kind: r.kind,
      dao: daoForKind(r.kind) ?? undefined,
      x: r.x,
      y: r.y,
      hp: 1,
      maxHp: 1,
      state: STATE.ATTACK,
      facing,
      weaponFacing,
      setupState: r.setupState,
      shotReveal: true,
      shotRevealCreatedAt: now,
      shotRevealExpiresAt: now + SHOT_REVEAL_MS,
    };
  }

  _trimQueues() {
    trimHead(this.muzzleFlashes, 256);
    trimHead(this.missToasts, 96);
    trimHead(this.smokeCanisters, 64);
    trimHead(this.mortarLaunches, 32);
    trimHead(this.mortarShells, 32);
    trimHead(this.mortarTargets, 32);
    trimHead(this.mortarImpacts, 32);
    trimHead(this.artilleryTargets, 48);
    trimHead(this.artilleryLaunches, 32);
    trimHead(this.artilleryImpacts, 32);
    trimHead(this.panzerfaustShots, 48);
    trimHead(this.panzerfaustImpacts, 48);
  }
}

// GameState inherits this facade so render/HUD callers do not reach into buffer internals.
export class VisualEffectBackedState {
  constructor() {
    this.visualEffects = new VisualEffectBuffers();
  }

  applySnapshotVisualEvents(events, now, eventTimes) {
    this.visualEffects.applySnapshotEvents(events, now, (id) => this.entityById(id),
      eventTimes, this._cur?.entities, this.map?.tileSize, this._prevById);
  }

  get smokeCanisters() { return this.visualEffects.smokeCanisters; }
  set smokeCanisters(value) { this.visualEffects.smokeCanisters = Array.isArray(value) ? value : []; }
  get muzzleFlashes() { return this.visualEffects.muzzleFlashes; }
  set muzzleFlashes(value) { this.visualEffects.muzzleFlashes = Array.isArray(value) ? value : []; }
  get missToasts() { return this.visualEffects.missToasts; }
  set missToasts(value) { this.visualEffects.missToasts = Array.isArray(value) ? value : []; }
  get mortarLaunches() { return this.visualEffects.mortarLaunches; }
  set mortarLaunches(value) { this.visualEffects.mortarLaunches = Array.isArray(value) ? value : []; }
  get mortarShells() { return this.visualEffects.mortarShells; }
  set mortarShells(value) { this.visualEffects.mortarShells = Array.isArray(value) ? value : []; }
  get mortarTargets() { return this.visualEffects.mortarTargets; }
  set mortarTargets(value) { this.visualEffects.mortarTargets = Array.isArray(value) ? value : []; }
  get mortarImpacts() { return this.visualEffects.mortarImpacts; }
  set mortarImpacts(value) { this.visualEffects.mortarImpacts = Array.isArray(value) ? value : []; }
  get artilleryTargets() { return this.visualEffects.artilleryTargets; }
  set artilleryTargets(value) { this.visualEffects.artilleryTargets = Array.isArray(value) ? value : []; }
  get artilleryLaunches() { return this.visualEffects.artilleryLaunches; }
  set artilleryLaunches(value) { this.visualEffects.artilleryLaunches = Array.isArray(value) ? value : []; }
  get artilleryImpacts() { return this.visualEffects.artilleryImpacts; }
  set artilleryImpacts(value) { this.visualEffects.artilleryImpacts = Array.isArray(value) ? value : []; }
  get panzerfaustShots() { return this.visualEffects.panzerfaustShots; }
  set panzerfaustShots(value) { this.visualEffects.panzerfaustShots = Array.isArray(value) ? value : []; }
  get panzerfaustImpacts() { return this.visualEffects.panzerfaustImpacts; }
  set panzerfaustImpacts(value) { this.visualEffects.panzerfaustImpacts = Array.isArray(value) ? value : []; }
  get weaponRecoilById() { return this.visualEffects.weaponRecoilById; }
  set weaponRecoilById(value) { this.visualEffects.weaponRecoilById = value instanceof Map ? value : new Map(); }
  get pendingMortarTargets() { return this.visualEffects.pendingMortarTargets; }
  set pendingMortarTargets(value) { this.visualEffects.pendingMortarTargets = Array.isArray(value) ? value : []; }
  get shotRevealsById() { return this.visualEffects.shotRevealsById; }
  set shotRevealsById(value) { this.visualEffects.shotRevealsById = value instanceof Map ? value : new Map(); }

  addMortarLaunch(ev, now = performance.now()) { this.visualEffects.addMortarLaunch(ev, now); }
  addMortarImpact(ev, now = performance.now()) { this.visualEffects.addMortarImpact(ev, now); }
  addArtilleryTarget(ev, now = performance.now()) {
    this.visualEffects.addArtilleryTarget(ev, now, (id) => this.entityById(id));
  }
  addArtilleryImpact(ev, now = performance.now()) { this.visualEffects.addArtilleryImpact(ev, now); }
  addPanzerfaustShot(ev, now = performance.now()) { this.visualEffects.addPanzerfaustShot(ev, now); }
  addPanzerfaustImpact(ev, now = performance.now()) { this.visualEffects.addPanzerfaustImpact(ev, now); }
  addSmokeCanister(ev, now = performance.now()) { this.visualEffects.addSmokeCanister(ev, now); }

  liveEscapeTrails(now) { return this.visualEffects.liveEscapeTrails(now); }
  liveSmokeCanisters(now) { return this.visualEffects.liveSmokeCanisters(now); }
  liveMortarLaunches(now) { return this.visualEffects.liveMortarLaunches(now); }
  liveMortarShells(now) { return this.visualEffects.liveMortarShells(now); }
  liveMortarTargets(now) { return this.visualEffects.liveMortarTargets(now); }
  liveMortarImpacts(now) { return this.visualEffects.liveMortarImpacts(now); }
  liveArtilleryTargets(now) { return this.visualEffects.liveArtilleryTargets(now); }
  liveArtilleryLaunches(now) { return this.visualEffects.liveArtilleryLaunches(now); }
  liveArtilleryImpacts(now) { return this.visualEffects.liveArtilleryImpacts(now); }
  livePanzerfaustShots(now) { return this.visualEffects.livePanzerfaustShots(now); }
  livePanzerfaustImpacts(now) { return this.visualEffects.livePanzerfaustImpacts(now); }
  liveMuzzleFlashes(now) { return this.visualEffects.liveMuzzleFlashes(now); }
  liveMissToasts(now) { return this.visualEffects.liveMissToasts(now); }
  weaponRecoil(id, kind, now, weaponKind) {
    return this.visualEffects.weaponRecoil(id, kind, now, weaponKind);
  }
  weaponRecoilPhase(id, kind, now, weaponKind) {
    return this.visualEffects.weaponRecoilPhase(id, kind, now, weaponKind);
  }
  weaponRecoilKind(id) {
    return this.visualEffects.weaponRecoilKind(id);
  }
}

function recoilRecord(startedAt, weaponKind) {
  const normalized = normalizedWeaponKind(weaponKind);
  return normalized ? { startedAt, weaponKind: normalized } : startedAt;
}

function normalizedWeaponKind(weaponKind) {
  return WEAPON_KINDS.has(weaponKind) ? weaponKind : undefined;
}

function eventTargetPos(ev) {
  return Array.isArray(ev.toPos) && ev.toPos.length === 2
    ? { x: ev.toPos[0], y: ev.toPos[1] }
    : null;
}

function trimHead(items, limit) {
  if (items.length > limit) {
    items.splice(0, items.length - limit);
  }
}

function clamp01(value) {
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
}
