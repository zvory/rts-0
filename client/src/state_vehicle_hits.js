import { VEHICLE_HULLS } from "./config.js";
import { KIND, SETUP, STATE } from "./protocol.js";

// Contact effects draw six pixels above the ground plane.
export const CONTACT_LIFT = 6;
const MAX_PENDING = 24;

// Deployed support weapons rotate the entire model with the gun. Use the
// snapshot pose here, leaving the short setup animation to the render worker.
export function hullFacing(target) {
  const facing = target.facing || 0;
  const aim = target.weaponFacing ?? facing;
  if (target.kind === KIND.MORTAR_TEAM && target.state !== STATE.MOVE) {
    return aim + VEHICLE_HULLS[target.kind].deployedYaw;
  }
  if ((target.kind === KIND.ANTI_TANK_GUN || target.kind === KIND.ARTILLERY) &&
      (target.setupState === SETUP.DEPLOYED || target.setupState === SETUP.TEARING_DOWN)) return aim;
  return facing;
}

// Choose the face before rounding, so neighboring hits at a corner
// cannot jump from the flank to the bow. Faces are -X, +X, -Z, +Z.
function contactCell(side, front) {
  const flank = Math.abs(side) >= Math.abs(front);
  const face = (flank ? 0 : 2) + ((flank ? side : front) > 0 ? 1 : 0);
  const along = flank ? front : side;
  return 1 + face * 11 + Math.round(Math.max(0, Math.min(10, 5 + 10 * along)));
}

function visible(target) {
  return target && VEHICLE_HULLS[target.kind] && !target.shotReveal && !target.aboveFogReveal &&
    !target.visionOnly && target.hp !== 0;
}

// Three 7-bit contacts fit exactly in one float, leaving room for the
// damage tier. Low six bits are a 1-based cell, high bit means explosive.
export class VehicleHits {
  records = new Map();

  // The simulation gives us a direction but no projectile height. Vary
  // central direct shell hits by vehicle and shot, keeping grazing hits low.
  turretContact(target, contact, inFlight = false) {
    if (!contact || target?.kind !== KIND.TANK || !Number.isFinite(target.weaponFacing)) return contact;
    const sequence = this.records.get(target.id)?.shells ?? 0;
    if (!inFlight && (target.id + sequence) % 3 === 2) return contact;
    const dx = contact.x - target.x, dy = contact.y + CONTACT_LIFT - target.y;
    const c = Math.cos(target.facing || 0), s = Math.sin(target.facing || 0);
    const side = dx * s - dy * c, front = dx * c + dy * s;
    if (Math.abs(side) > 13 && Math.abs(front - 2.75) > 13) return contact;
    // The turret pivot is .25 model units ahead of center at 11 px/unit.
    const angle = Math.atan2(dy - 2.75 * s, dx - 2.75 * c);
    return { x: target.x + 2.75 * c + 14 * Math.cos(angle),
      y: target.y + 2.75 * s + 14 * Math.sin(angle) - 15, normal: angle, turret: true };
  }

  add(target, contact, at, explosive) {
    if (!visible(target) || !contact || !Number.isFinite(at)) return;
    const hull = VEHICLE_HULLS[target.kind];
    const dx = contact.x - target.x, dy = contact.y + CONTACT_LIFT - target.y;
    const facing = hullFacing(target);
    const c = Math.cos(facing), s = Math.sin(facing);
    const cell = contactCell((dx * s - dy * c) / hull.width, (dx * c + dy * s) / hull.length);
    const code = cell + (explosive ? 64 : 0);
    if (!Number.isFinite(code)) return;
    let record = this.records.get(target.id);
    if (!record) {
      record = { kind: target.kind, shells: 0, pending: [], marks: [], word: 0 };
      this.records.set(target.id, record);
    }
    if (explosive && Number.isFinite(contact.normal)) record.shells++;
    const hits = record.pending;
    // Retain pending shots without displacing the last visible strike.
    let i = hits.length;
    while (i && hits[i-1].at > at) i--;
    hits.splice(i, 0, { at, code, turretAngle: contact.turret ? contact.normal : undefined });
    if (hits.length > MAX_PENDING) hits.pop();
  }

  prune(current, previous) {
    for (const [id, record] of this.records) {
      const target = current.get(id);
      if (!visible(target) || record.kind !== target.kind ||
          (target.hp === target.maxHp && previous?.get(id)?.hp < target.hp)) {
        this.records.delete(id);
      }
    }
  }

  // Area events supply a blast center rather than a target. Only use it
  // for visible vehicles that actually lost HP in this snapshot.
  blast(impact, entities, previous, tileSize) {
    if (!previous || !impact || !(tileSize > 0)) return;
    for (const e of entities) {
      if (!visible(e)) continue;
      const prior = previous.get(e.id);
      if (!visible(prior) || prior.kind !== e.kind || !(prior.hp > e.hp)) continue;
      const dx = impact.x - e.x, dy = impact.y - e.y;
      const distance = Math.hypot(dx, dy);
      if (distance > impact.radiusTiles * tileSize) continue;
      const scale = Math.min(1, VEHICLE_HULLS[e.kind].width / 2 / (distance || 1));
      this.add(e, { x: e.x + dx * scale, y: e.y + dy * scale - CONTACT_LIFT }, impact.createdAt, true);
    }
  }

  sample(target, now) {
    const record = this.records.get(target.id);
    if (!record || !visible(target)) return 0;
    const { pending, marks } = record;
    while (pending.length && pending[0].at <= now) {
      const { code: hullCode, turretAngle } = pending.shift();
      let code = hullCode;
      // Anchor the loose panels to the first hit. Never swap missing parts
      // to the other side when another gun starts firing.
      if (!marks.length) {
        const cell = (code & 63) - 1;
        const side = turretAngle !== undefined ? Math.sin((target.facing || 0) - turretAngle)
          : cell < 11 ? -1 : cell < 22 ? 1 : cell % 11 - 5;
        record.side = side ? Math.sign(side) : (target.id % 2 ? 1 : -1);
      }
      if (turretAngle !== undefined) {
        // Lock to the gun bearing at visual arrival, including cannon flight time.
        const angle = (target.weaponFacing ?? target.facing ?? 0) - turretAngle;
        const x = Math.sin(angle), z = Math.cos(angle);
        const flank = Math.abs(x) >= Math.abs(z);
        const face = flank ? (x > 0 ? 1 : 0) : (z > 0 ? 3 : 2);
        const along = flank ? z / Math.abs(x) : x / Math.abs(z);
        code = 64 + 45 + face * 4 + Math.round(1.5 * (1 + along));
      }
      const old = marks.indexOf(code);
      if (old >= 0) marks.splice(old, 1);
      marks.unshift(code);
      // Always display the new strike. Retire older bullet marks before
      // shell craters, even under sustained machine-gun fire.
      if (marks.length > 3) {
        let i = 3;
        while (i > 0 && marks[i] >= 64) i--;
        marks.splice(i || 3, 1);
      }
      record.word = marks[0] | (marks[1] << 7) | (marks[2] << 14) | (record.side > 0 ? 1 << 21 : 0);
    }
    return record.word;
  }
}
