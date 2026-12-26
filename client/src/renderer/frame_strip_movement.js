import { SNAPSHOT_MS } from "../config.js";
import { KIND, STATE } from "../protocol.js";

const FRAME_STRIP_MOVEMENT_HOLD_MS = SNAPSHOT_MS * 3;

// Allow a few pixels of separation around a rally point. Keep separate
// anchors because rendered positions can lag behind authoritative snapshots.
const IDLE_INFANTRY_RADIUS_SQ = 3 ** 2;
const DEFAULT_RADIUS_SQ = 0.05 ** 2;

export function frameStripMovementVisual(e, state, motion, now) {
  const previousMotion = motion?.get?.(e.id);
  // Rally attack-moves retain MOVE after arrival. Track the same radius
  // throughout travel so crowd corrections cannot keep renewing the hold.
  // Still respond immediately to the first displacement on a new order.
  const untargetedInfantry = e.targetId == null &&
    (e.kind === KIND.BINOCULARS || e.kind === KIND.RIFLEMAN || e.kind === KIND.PANZERFAUST || e.kind === KIND.MACHINE_GUNNER);
  const trackRest = untargetedInfantry && (e.state === STATE.IDLE || e.state === STATE.MOVE);
  const newMove = e.state === STATE.MOVE && previousMotion?.state !== STATE.MOVE;
  const radiusSq = trackRest && !newMove ? IDLE_INFANTRY_RADIUS_SQ : DEFAULT_RADIUS_SQ;
  const renderAnchor = trackRest && !newMove ? previousMotion?.renderAnchor : null;
  const snapshotAnchor = trackRest && !newMove ? previousMotion?.snapshotAnchor : null;
  const snapshotMotion = snapshotMovementSample(e, state, radiusSq, snapshotAnchor);
  const renderMoving = positionChanged(e, renderAnchor ?? previousMotion, radiusSq);
  // Work orders keep their public state on the way to the job. The Engineer
  // needs the run pose while its rendered position is still catching up.
  const workerTravel = e.kind === KIND.WORKER && (e.state === STATE.BUILD || e.state === STATE.GATHER);
  // Automatic pursuit can displace a unit whose public order state is still idle.
  const moveState = workerTravel || e.state === STATE.MOVE || e.state === STATE.ATTACK || e.state === STATE.IDLE;
  const freshSnapshot = snapshotMotion != null &&
    authoritativeSampleChanged(snapshotMotion, previousMotion);
  const observedMovement = moveState && (
    renderMoving ||
    (freshSnapshot && snapshotMotion.moving) ||
    (!workerTravel && e.state !== STATE.IDLE && snapshotMotion == null && previousMotion == null &&
      !(untargetedInfantry && e.state === STATE.MOVE))
  );
  let lastMovementAt = null;
  if (moveState) {
    lastMovementAt = observedMovement
      ? now
      : previousMotion?.state === e.state
        ? previousMotion.lastMovementAt ?? null
        : null;
  }
  if (motion) {
    const x = finite(e.x, 0), y = finite(e.y, 0);
    motion.set(e.id, {
      x, y,
      renderAnchor: trackRest && (renderMoving || !renderAnchor) ? { x, y } : renderAnchor,
      snapshotAnchor: trackRest && (snapshotMotion?.moving || !snapshotAnchor) ? snapshotMotion : snapshotAnchor,
      state: e?.state ?? null,
      snapshotTick: snapshotMotion?.tick ?? null,
      snapshotX: snapshotMotion?.x ?? null,
      snapshotY: snapshotMotion?.y ?? null,
      lastMovementAt,
    });
  }
  const active = lastMovementAt != null &&
    now - lastMovementAt <= FRAME_STRIP_MOVEMENT_HOLD_MS;
  return {
    moving: Boolean(active),
    activity: active ? 1 : 0,
  };
}

function snapshotMovementSample(entity, state, radiusSq, anchor) {
  const current = state?._curById?.get?.(entity?.id);
  const previous = state?._prevById?.get?.(entity?.id);
  if (!current || !previous) return null;
  if (!Number.isFinite(current.x) || !Number.isFinite(current.y)) return null;
  if (!Number.isFinite(previous.x) || !Number.isFinite(previous.y)) return null;
  return {
    moving: positionChanged(current, anchor ?? previous, radiusSq),
    tick: Number.isFinite(state?.tick) ? state.tick : null,
    x: current.x,
    y: current.y,
  };
}

function authoritativeSampleChanged(sample, previousMotion) {
  if (!previousMotion) return true;
  if (sample.tick != null && previousMotion.snapshotTick != null) {
    return sample.tick !== previousMotion.snapshotTick;
  }
  return sample.x !== previousMotion.snapshotX || sample.y !== previousMotion.snapshotY;
}

function positionChanged(entity, previous, radiusSq) {
  if (!previous) return false;
  if (!Number.isFinite(entity?.x) || !Number.isFinite(entity?.y)) return false;
  return distanceSq(entity.x - previous.x, entity.y - previous.y) > radiusSq;
}

function distanceSq(dx, dy) {
  return dx * dx + dy * dy;
}

function finite(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}
