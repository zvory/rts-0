// Stable presentation timing shared by all unit families and minimap sprites.
// No random state: rebuilding a sprite or changing bearing preserves its phase.
export function unitAnimationSeed(entity) {
  if (!Number.isFinite(entity?.id)) return 0;
  let seed = Number(entity.id) >>> 0;
  seed = Math.imul(seed ^ (seed >>> 16), 0x21f0aaad);
  seed = Math.imul(seed ^ (seed >>> 15), 0x735a2d97);
  return ((seed ^ (seed >>> 15)) >>> 0) / 0x100000000;
}

export function unitLoopFrame(entity, now, frameMs, count) {
  const time = Number.isFinite(now) ? Math.max(0, now) : 0;
  return Math.floor(time / frameMs + unitAnimationSeed(entity) * count) % count;
}

// Vary handling/recovery speed, keeping the release instant and frame order.
// Missing ids retain neutral timing for catalog previews.
export function unitFiringRate(entity) {
  return Number.isFinite(entity?.id) ? 0.8 + unitAnimationSeed(entity) * 0.4 : 1;
}

export function unitFiringPhase(entity, phase) {
  const p = Math.max(0, Math.min(1, Number(phase) || 0));
  // Monotonic and endpoint-preserving: never wrap a one-shot clip or skip release.
  return p + (unitFiringRate(entity) - 1) * p * (1 - p) * 2;
}

export function unitRecoilProgress(entity, progress, phase) {
  const p = Math.max(0, Math.min(1, Number(progress) || 0));
  return phase < 1
    ? Math.max(0, Math.min(1, p * (1 - unitFiringPhase(entity, phase)) / (1 - phase)))
    : p;
}
