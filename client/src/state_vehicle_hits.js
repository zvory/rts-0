import { KIND } from "./protocol.js";

// Full extents of the visible body, excluding weapons. The contact effects
// draw six pixels above the ground plane. Undo that lift before rotating.
export const modelHull = {
  [KIND.TANK]: { length: 65, width: 38 },
  [KIND.SCOUT_CAR]: { length: 44, width: 23 },
};
export const CONTACT_LIFT = 6;
const MAX_PENDING = 24;
// Choose the face before rounding, so neighboring hits at a corner
// cannot jump from the flank to the bow. Faces are -X, +X, -Z, +Z.
function contactCell(side, front) {
  const flank = Math.abs(side) >= Math.abs(front);
  const face = (flank ? 0 : 2) + ((flank ? side : front) > 0 ? 1 : 0);
  const along = flank ? front : side;
  return 1 + face * 15 + Math.round(Math.max(0, Math.min(14, 7 + 14 * along)));
}

function visible(target) {
  return target && modelHull[target.kind] && !target.shotReveal && !target.aboveFogReveal &&
    !target.visionOnly && target.hp !== 0;
}

// Three 7-bit contacts fit exactly in one float, leaving room for the
// damage tier. Low six bits are a 1-based cell, high bit means explosive.
export class VehicleHits {
  records = new Map();

  add(target, contact, at, explosive) {
    if (!visible(target) || !contact || !Number.isFinite(at)) return;
    const hull = modelHull[target.kind];
    const dx = contact.x - target.x, dy = contact.y + CONTACT_LIFT - target.y;
    const c = Math.cos(target.facing || 0), s = Math.sin(target.facing || 0);
    const cell = contactCell((dx * s - dy * c) / hull.width, (dx * c + dy * s) / hull.length);
    const code = cell + (explosive ? 64 : 0);
    if (!Number.isFinite(code)) return;
    let record = this.records.get(target.id);
    if (!record) {
      record = { kind: target.kind, pending: [], marks: [], word: 0 };
      this.records.set(target.id, record);
    }
    const hits = record.pending;
    // Retain pending shots without displacing the last visible strike.
    let i = hits.length;
    while (i && hits[i-1].at > at) i--;
    hits.splice(i, 0, { at, code });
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
      if (!visible(e) || !(previous.get(e.id)?.hp > e.hp)) continue;
      const dx = impact.x - e.x, dy = impact.y - e.y;
      const distance = Math.hypot(dx, dy);
      if (distance > impact.radiusTiles * tileSize) continue;
      const scale = Math.min(1, modelHull[e.kind].width / 2 / (distance || 1));
      this.add(e, { x: e.x + dx * scale, y: e.y + dy * scale - CONTACT_LIFT }, impact.createdAt, true);
    }
  }

  sample(target, now) {
    const record = this.records.get(target.id);
    if (!record || !visible(target)) return 0;
    const { pending, marks } = record;
    while (pending.length && pending[0].at <= now) {
      const { code } = pending.shift();
      // Anchor the loose panels to the first hit. Never swap missing parts
      // to the other side when another gun starts firing.
      if (!marks.length) {
        const cell = (code & 63) - 1;
        const side = cell < 15 ? -1 : cell < 30 ? 1 : cell % 15 - 7;
        record.side = side ? Math.sign(side) : (target.id % 2 ? 1 : -1);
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
