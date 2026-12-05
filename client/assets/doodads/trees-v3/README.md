# Approved tree alternates

Two alternate painted sprites for each of the five existing species, reviewed by the user in
this conversation and accepted for integration together with the mixed Classic forest preview.
`approval.json` records the exact raw/packed image hashes and accepted mixture. Existing originals
remain in `../trees-v2/` and `../tree-<species>.png`; normal rendering mixes all three appearances.

Oak, Norway spruce, black alder and silver birch use the **regular-crown revision 2** outputs:
fuller upright crowns, very little exposed wood, and the original unrotated model guides. The
Scots pine pair retains the earlier reviewed 120/240-degree model rotations. Alder's original
geometry remains the disclosed beech-derived stand-in with black-alder painted art direction.

Each alternate folder preserves the untouched built-in ImageGen `source.png`, exact `prompt.json`,
actual `guide.png`, packed `sprite.png`, alpha `cards.png` and five-plane `shadow.glb`. Original
absolute generation invocation paths remain historical provenance; `preservedReferences` names
repo-local copies. The geometry guide and existing species sprite are the ordered generation
references. The full original meshes, short-trunk bake, Arbor preset arguments and MIT license
remain in [trees-v2](../trees-v2/README.md). Pine's rotated guide/caster descriptors are retained in
`bake-evidence.json`; its raw images and packed sprites match the reviewed previous pair exactly.

`generation-manifest.json` retains the generator, prompts, settings, ordered references and native
save paths for all ten outputs. `root-anchors.json` records the visible bark-root feature in raw
pixels. `normalization.json` records root-anchored packing, the 6,400-square-world-pixel canopy
normalization, and matched root-to-crown-top model scales. `sha256.json` protects the native
outputs, packed assets, geometry references, and exact prompts. These cards approximate physical
foliage volume; their silhouette is not an exact trace of generated leaves.

Repack from repo root with `node scripts/art/pack-tree-variants.mjs`; validate the retained source
and output hashes without launching a browser with `node scripts/art/pack-tree-variants.mjs --check`.
Repacking uses the repository's locked puppeteer-core dependency, Chrome (macOS application path),
and Canvas2D high-quality resizing. It also writes comparison/root-check sheets for authoring.
No generation API is called by this packer. Do not regenerate or modify raw images while repacking.
Docker ships only `sprite.png` and `cards.png`; raw art, prompts, guides and GLBs remain authoring assets.
