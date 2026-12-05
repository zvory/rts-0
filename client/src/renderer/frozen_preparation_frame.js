// Per-frame asset diagnostics. Hidden preparation may omit only a tracked,
// pending grounding kind; that frame remains incomplete even if its load finishes.
export function beginPreparationAssetFrame(renderer) {
  renderer._renderAttemptHadError = false;
  renderer._missingTextureEntityIds.clear();
  renderer._preparationSkippedEntityIds?.clear();
  renderer._preparationPendingKinds = renderer._preparingFrozenAssets
    ? new Set([...renderer._assetReadiness.values()]
      .filter(asset => asset.status === 'pending' && asset.source === 'grounding' && asset.kind)
      .map(asset => asset.kind))
    : null;
}

export function skipPendingPreparationEntity(renderer, entity) {
  if (!renderer._preparationPendingKinds?.has(entity?.kind)) return false;
  (renderer._preparationSkippedEntityIds ??= new Set()).add(entity.id);
  return true;
}
