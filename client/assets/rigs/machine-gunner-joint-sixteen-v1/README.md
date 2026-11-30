# Approved sixteen-direction MG42

The user approved this full sixteen-direction MG in the playable Lab on 2026-11-30 and requested its merge. `approval.json` records that instruction and the exact layer hashes shown there. Historical image-generation invocation records retain their original candidate status; they are provenance, not a later approval decision.

## Runtime

Experimental graphics selects this atlas for ground MGs. Existing sixteen-direction standing trench sprites remain in use for occupied trenches. Ordinary graphics are unchanged. The `mg-sixteen` Lab camera profile uses this same native experimental routing.

There are 160 runtime cells: one idle, four running, one prone-firing, and four lowering intermediates for each of sixteen headings. Gameplay still requires deployment before firing and supplies native muzzle flash. The skinned-model shadow geometry remains low when prone; no circular foot shadow is added. Camera elevation is 55 degrees above ground (35 from vertical).

The original eight headings retain every visible pixel, world origin, muzzle and shadow, including the user's E/W prone enlargement. Only transparent padding and atlas placement change. The 156-pixel cells occupy a 2028×2028 atlas, under the 2048 runtime texture cap.

## Generation and reproduction

Every new request retains the original NE/SW seed and original NE/SW running/lowering contacts. Each opposing pair is generated together over the full activity range, then expanded with paired running and lowering sheets. `manifest.json` identifies the twelve selected invocations (96 source cells); `prompts/` preserves their exact text, ordered input paths and SHA-256 hashes, plus rejected-attempt provenance. The original seed was never replaced by a later atlas.

Rebuild the reviewed atlas and model shadows from the repository root:

```sh
node scripts/art/pack-mg-joint-sixteen.mjs
node scripts/art/build-mg-joint-sixteen-shadows.mjs
node scripts/art/pack-mg-joint-sixteen.mjs
node scripts/art/check-mg-joint-sixteen.mjs
```

Pose guides, model data, clips and four deploy GLBs are retained in `references/`. Regenerating the pose guides requires Three.js supplied by `RTS_THREE_DIR` (the directory containing Three.js's `build/` and `examples/`) or an installed `three` package, and Chrome supplied by `CHROME` when the default macOS path is unsuitable:

```sh
RTS_THREE_DIR=/path/to/node_modules/three node scripts/art/render-mg-joint-sixteen-guides.mjs
```

Regenerating art requires a new imagegen invocation and user review. Rebuilding or passing tests cannot grant appearance approval. The existing `candidate-overview.png` is an unchanged historical authoring contact sheet, not an in-game screenshot.
