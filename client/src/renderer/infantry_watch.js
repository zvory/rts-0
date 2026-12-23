import { STATS } from "../config.js";
import { KIND, SETUP, STATE, isUnit, isBuilding } from "../protocol.js";
import { unitAnimationSeed } from "./rigs/unit_animation_timing.js";

export const strideTicks = 14;
export const strideAngle = Math.PI / 6;

export function stepProgress(u) {
  return u * u * (3 - 2 * u);
}

export const smokeSeconds = 60;
const minute = 1800;
const infantry = new Set([KIND.RIFLEMAN, KIND.PANZERFAUST, KIND.MACHINE_GUNNER]);

function schedule(unit, tick, sequence) {
  const seed = unit.id + Math.imul(sequence, 0x9e3779b9);
  const roll = unitAnimationSeed({ id: seed });
  return {
    sequence,
    start: tick + Math.ceil(-minute * Math.log1p(-roll)),
    smoke: unitAnimationSeed({ id: seed ^ 0x5721 }) < 0.48,
    side: roll < 0.5 ? 1 : -1,
  };
}

// Only index contacts admitted by fog. Team vision can include a contact
// behind local cover, so err on the side of staying alert within sight range.
const cellTiles = 16;
const sideOf = entity => entity.teamId > 0 ? entity.teamId : -entity.owner;

function revealOnly(unit) {
  return unit.visionOnly || unit.shotReveal || unit.aboveFogReveal;
}

function visibleContacts(units, tileSize, columns) {
  const teams = new Map();
  for (const other of units) {
    if (!(other.owner > 0 && other.hp > 0) || revealOnly(other)
        || (!isUnit(other.kind) && !isBuilding(other.kind))) continue;
    const side = sideOf(other);
    let cells = teams.get(side);
    if (!cells) teams.set(side, cells = new Map());
    const x = Math.floor(other.x / tileSize), y = Math.floor(other.y / tileSize);
    const key = Math.floor(y / cellTiles) * columns + Math.floor(x / cellTiles);
    let cell = cells.get(key);
    if (!cell) cells.set(key, cell = []);
    cell.push(x, y);
  }
  return teams;
}

function enemyInSight(unit, frame) {
  const map = frame.map;
  if (!(map?.tileSize > 0 && map.width > 0)) return false;
  const columns = Math.ceil(map.width / cellTiles);
  // Build at most once per presented frame, only if infantry are idle.
  const teams = frame.contacts ??= visibleContacts(frame.units, map.tileSize, columns);
  const own = sideOf(unit);
  if (teams.size === 1 && teams.has(own)) return false;
  const x = Math.floor(unit.x / map.tileSize), y = Math.floor(unit.y / map.tileSize);
  const height = map.elevation?.[y * map.width + x] ?? 0;
  const radius = STATS[unit.kind].sight + Math.min(4, Math.floor(height / 2));
  const left = Math.max(0, Math.floor((x - radius) / cellTiles));
  const right = Math.min(columns - 1, Math.floor((x + radius) / cellTiles));
  const top = Math.max(0, Math.floor((y - radius) / cellTiles));
  const bottom = Math.floor((y + radius) / cellTiles);
  for (const [side, cells] of teams) {
    if (side === own) continue;
    for (let row = top; row <= bottom; row++) {
      for (let col = left; col <= right; col++) {
        const cell = cells.get(row * columns + col);
        if (!cell) continue;
        for (let i = 0; i < cell.length; i += 2) {
          const dx = cell[i] - x, dy = cell[i + 1] - y;
          if (dx * dx + dy * dy <= radius * radius) return true;
        }
      }
    }
  }
  return false;
}

// Use only visible squadmates. Weight the closest ones most heavily.
function outward(unit, units, facing, side) {
  let x = 0, y = 0;
  for (const other of units) {
    if (other.owner !== unit.owner || revealOnly(other) || !infantry.has(other.kind)) continue;
    const dx = unit.x - other.x, dy = unit.y - other.y;
    const d = Math.hypot(dx, dy);
    if (d > 0 && d < 140) {
      x += dx * (1 / d - 1 / 140);
      y += dy * (1 / d - 1 / 140);
    }
  }
  if (Math.hypot(x, y) < 0.1) return side * 1.15;
  const delta = Math.atan2(y, x) - facing;
  return Math.atan2(Math.sin(delta), Math.cos(delta));
}

export function watchPose(instance, unit, frame, idle, facing) {
  const tick = frame?.tick;
  // An arrived attack-move keeps its order. The caller checks displacement.
  const canRest = unit.state === STATE.IDLE || unit.state === STATE.MOVE;
  if (!idle || !canRest || unit.targetId != null || !Number.isFinite(tick)
      || revealOnly(unit) || unit.setupState === SETUP.TEARING_DOWN
      || unit.hp < instance.watch?.hp || enemyInSight(unit, frame)) {
    instance.watch = null;
    return null;
  }
  const mounted = unit.setupState === SETUP.DEPLOYED;
  // A pivot belongs to the packed stance. Never carry it across deployment,
  // even if intermediate setup snapshots were skipped.
  if (instance.watch?.steps != null && instance.watch.mounted !== mounted) instance.watch = null;
  if (!instance.watch || tick < instance.watch.last) {
    instance.watch = schedule(unit, tick + minute, tick);
  }
  const w = instance.watch;
  w.last = tick;
  w.hp = unit.hp;
  if (tick < w.start) return null;
  // Automatic setup happens during the initial quiet minute. A deployed
  // operator can look around but must keep the weapon on its bearing.
  if (unit.setupState && unit.setupState !== SETUP.PACKED && !mounted) return null;
  w.mounted = mounted;
  w.steps ??= mounted ? 0 : Math.round(outward(unit, frame.units, facing, w.side) / strideAngle);
  const age = tick - w.start;
  const turning = Math.abs(w.steps) * strideTicks;
  const returning = turning + (w.smoke ? smokeSeconds : 7) * 30;
  if (age >= returning + turning) {
    Object.assign(w, schedule(unit, tick, w.sequence + 1), { steps: null, base: null });
    return null;
  }
  const yaw = w.steps * strideAngle;
  if (age >= turning && age < returning) {
    const clip = mounted ? (w.smoke ? "mountedSmoke" : "mountedScan") : (w.smoke ? "smoke" : "scan");
    return { clip, t: (age - turning) / 30, yaw };
  }
  const back = age >= returning;
  const travel = back ? age - returning : age;
  const sign = Math.sign(w.steps) * (back ? -1 : 1);
  const phase = travel % strideTicks;
  const steps = Math.floor(travel / strideTicks) + stepProgress(phase / strideTicks);
  return {
    clip: sign > 0 ? "stepRight" : "stepLeft",
    t: phase / 30,
    yaw: (back ? yaw : 0) + sign * steps * strideAngle,
  };
}
