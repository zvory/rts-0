// Both training and research expose the front item's progress.
export function productionActive(entity) {
  return entity?.prodProgress > 0 && entity.prodProgress < 1 && !entity.prodWaiting;
}
