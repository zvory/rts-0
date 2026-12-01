# Panzerfaust remaining eight directions — approved family

192 new drawings on twelve 4 × 4 sheets, made with built-in image_gen on
2026-11-30. The user approved the cumulative sixteen-direction Lab; `approval.json`
records the exact reviewed source, layer and strip hashes. The prior eight views
remain unchanged. Normal experimental graphics now uses all sixteen headings, with
the latest main runtime 70-percent infantry scale calibration preserved.

| Group | Sheet rows, top to bottom |
| --- | --- |
| A | NNE, ESE, SSW, WNW |
| B | ENE, SSE, WSW, NNW |

Each group has six sheets under `sources/`: `idle` (idle, breathing, unsling, aim),
`run` (four loaded run phases), `shoot` (four loaded rifle phases), `launcher`
(receive, shoulder, empty release, empty lower), `spent-run` and `spent-shoot`.
Spent idle reuses the first spent-rifle pose, matching the approved family.
Four breathing frames extend each page to 100 runtime slots; each group contains
96 unique source cells. The existing experimental graphics path selects this family; default graphics is unchanged.

## References and exact invocations

`prompts/generations.json` preserves all twelve initial requests, ordered image
inputs and intended outputs. `prompts/targeted-edits.json` records the two actual
follow-up edits; `prompts/results.json` records original tool output paths and
the blocked request. `manifest.json` hashes final source files and references.
Per-frame packing registration, source hashes, material-alpha evidence and bounds
are in `generated/{a,b}/manifest.json`.

The direct B spent-rifle request was rejected by automatic input moderation with
no output. Its final candidate was instead derived by removing the back-mounted
launcher from B's corresponding loaded rifle sheet. B's spent-run initial output
contained an unwanted gray/pink background; the exact original is retained as
`sources/b-spent-run-background-rejected.png`, and built-in background extraction
produced the transparent candidate. Cleanup preserves intended poses, but generated
edits are not guaranteed pixel-identical outside the requested change.

Motion guides use the original Rifleman skinned GLB and unchanged
`Running_HoldingRifle` / `Ranged_2H_Shooting` tracks at the same four sampled times
as the approved diagonals. A rigid chest attachment supplies the loaded launcher;
the spent variant omits it. Skeleton transforms, animation tracks and skin weights
are unchanged. Every heading/loadout uses the same full-canvas crop, camera and
pixels per metre. Guide manifests retain model/clip hashes, sample indices/times,
bounds and the skeleton-parity result. Idle/launcher guides rotate the approved
action model family, including the explicit empty-tube states.

Rebuild from the repository root:

```sh
node scripts/art/build-panzerfaust-intermediate-motion-guides.mjs --group=a
node scripts/art/build-panzerfaust-intermediate-motion-guides.mjs --group=a --spent
node scripts/art/build-panzerfaust-intermediate-motion-guides.mjs --group=b
node scripts/art/build-panzerfaust-intermediate-motion-guides.mjs --group=b --spent
node scripts/art/build-panzerfaust-intermediate-action-guides.mjs
node scripts/art/pack-panzerfaust-intermediate-eight.mjs --group=a
node scripts/art/pack-panzerfaust-intermediate-eight.mjs --group=b
```

Both pack commands support `--check`. They use the shared infantry material split,
0.5 world units per texel, original physical calibration, uniform whole-sheet
resolution compensation and model-derived running anchors. No heading or frame
is independently resized to fit its silhouette. The first A spent-run boot crosses
the nominal quarter-sheet boundary; that row boundary moves into the clear gutter
at source y=340 to retain the complete drawing. Its pixels and physical scale are
preserved, with source rectangles recorded. All output frames are unclipped and
alpha reconstruction stays within one byte across white, blue and orange palettes.

## Local cumulative Lab

Scenario and profile: `panzerfaust-sixteen-candidates`. In-world rows are approved
cardinals, approved diagonals, new A, new B. The source-sheet viewer exposes all
twelve new sheets and all prior source sheets in the original review checkout. That
page-global temporary viewer is not shipped; source sheets remain available beside
the approved assets. The previous cumulative Lab remains
available for comparison. Review uses actual Panzerfaust units and normal movement,
windup, ammunition consumption and rifle-cycle selection; simulation is unchanged.

Technical checks cover sixteen exact heading selections with no snapping, 192
unique new source cells, loaded/spent idle/run selection, deterministic packing,
source hashes, alpha, architecture and deploy-asset inclusion. Interact verifies
all four pages ready and no rendering errors. These checks do not approve appearance.
The user approved the displayed appearance. Source idle drawings are retained; idle
playback removal and shared selection-area alignment are separate work. No additional
in-betweens, dedicated spent idle or death art are included in this batch.
