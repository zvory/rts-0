import { TREE_ART } from './tree_art.js';
import { TREE_VARIANT_METADATA } from './tree_variant_metadata.js';

export const TREE_VARIANTS = TREE_VARIANT_METADATA;
export const TREE_VARIANT_BY_ID = new Map(TREE_VARIANTS.map(entry => [entry.id, entry]));
export const TREE_SHADOW_MODELS = Object.freeze({ ...TREE_ART,
  ...Object.fromEntries(TREE_VARIANTS.map(entry => [entry.id, entry])),
});

export function treeShadowAtlasPath(id) {
  // These variants reuse the original card pixels. Their model scales and generated
  // shadows remain distinct; only the decoded input atlas is shared.
  const species = TREE_VARIANT_BY_ID.get(id)?.species;
  if (['oak', 'spruce', 'alder', 'birch'].includes(species)) {
    return `/assets/doodads/trees-v2/${species}/cards.png`;
  }
  return TREE_VARIANT_BY_ID.has(id)
    ? `/assets/doodads/trees-v3/${id}/cards.png`
    : `/assets/doodads/trees-v2/${id}/cards.png`;
}

export function hashedTreeVariantId(record) {
  let hash = Math.imul(record.id | 0, 0x45d9f3b) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b) >>> 0;
  const variant = (hash ^ (hash >>> 16)) >>> 0;
  return `${record.typeId.slice(5)}-${1 + variant % 3}`;
}

// Spatially spread the three approved appearances. Start with
// foreground trees so adjacent roots do not all display the same silhouette.
export function treeVariantLayout(records) {
  const result = new Map();
  const placed = new Map();
  const trees = [...records].filter(record => record.typeId.startsWith('tree.'))
    .sort((a, b) => b.y - a.y || a.x - b.x || a.id - b.id);
  for (const record of trees) {
    const neighbors = placed.get(record.typeId) || [];
    const preferred = Number(hashedTreeVariantId(record).slice(-1));
    let choice = preferred, best = Infinity;
    for (let offset = 0; offset < 3; offset++) {
      const variant = 1 + (preferred - 1 + offset) % 3;
      let score = 0;
      for (const other of neighbors) {
        if (other.variant !== variant) continue;
        const distanceSquared = (record.x - other.x) ** 2 + (record.y - other.y) ** 2;
        score += 1 / (64 + distanceSquared);
      }
      if (score < best) { best = score; choice = variant; }
    }
    result.set(record.id, `${record.typeId.slice(5)}-${choice}`);
    neighbors.push({ ...record, variant: choice });
    placed.set(record.typeId, neighbors);
  }
  return result;
}
