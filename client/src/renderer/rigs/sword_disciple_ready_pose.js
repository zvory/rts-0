import { entityBodyRadius, STATS } from '../../config.js';
import { KIND, isUnit } from '../../protocol.js';

// Presentation only. The current server-authored target must be present in the
// visible snapshot; remembered or unknown enemies cannot change the stance.
export function swordDiscipleReadyNearEnemy(entity, target, tileSize = 32) {
  if (entity?.kind !== KIND.WARRIOR || !target || target.id !== entity.targetId
      || target.visionOnly || target.shotReveal || target.aboveFogReveal
      || !isUnit(target.kind) || !(target.hp > 0) || !(target.owner > 0)
      || target.owner === entity.owner) return false;
  const range = (STATS[entity.kind]?.rangeTiles ?? .75) * tileSize
    + entityBodyRadius(entity) + entityBodyRadius(target) + 8;
  return Number.isFinite(entity.x) && Number.isFinite(entity.y)
    && Number.isFinite(target.x) && Number.isFinite(target.y)
    && Math.hypot(target.x - entity.x, target.y - entity.y) <= range;
}

// Reuse one renderer-owned lookup, retaining only current full visible unit records.
// This must not use the worker compatibility movement cache: its records contain XY only.
export function updateSwordDiscipleReadyTargets(targets, entities, enabled = true) {
  targets.clear();
  if (!enabled) return targets;
  for (const entity of entities) {
    if (Number.isInteger(entity?.id) && isUnit(entity.kind) && entity.hp > 0
        && !entity.visionOnly && !entity.shotReveal && !entity.aboveFogReveal) {
      targets.set(entity.id, entity);
    }
  }
  return targets;
}
