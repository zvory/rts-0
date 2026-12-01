# Four-direction Panzerfaust animation candidates

The user approved these activity sheets as displayed within the combined eight-view
`panzerfaust-rifleman-motion` Lab on 2026-11-30. The exact approval scope and hashes
are recorded in `../panzerfaust-rifleman-motion-v1/approval.json`. Experimental graphics
selects the displayed cardinal and diagonal family; the earlier key-pose approval
alone did not approve these drawings.

All activity sheets contain sixteen cells: rows north/east/south/west and four activity
phases per row. Every request retains the original approved seed, its geometry and
original character/style context. The launcher and rifle sheets received whole-sheet
north/south weapon-heading corrections; rejected first outputs remain with provenance.
Clothing and helmet covers use saturated magenta for source-resolution team-mask
extraction. Skin, leather, boots and weapons keep fixed material colors.

| Sheet | Four phases |
| --- | --- |
| `run.png` | right contact, right pass, left contact, left pass |
| `rifle.png` | raise/low ready, aimed hold, recoil, bolt cycle |
| `launcher.png` | reach, shoulder, empty-tube release, lower/recover |
| `spent-run.png` | same four gait phases with launcher removed |
| `spent-rifle.png` | same rifle phases with launcher removed |

The packer also retains approved idle, unsling and launcher-aim drawings. There are
96 runtime slots and 92 source cells: loaded directions have fifteen slots each;
spent directions have nine, with low-ready reused for idle and raising. Heading order
is south/west/north/east; intermediate bearings snap to the closest cardinal.

The approved seed's sole-calibrated **world size** is retained exactly. The shared
`infantry-packing.mjs` policy now uses 0.5 world units per texture texel, matching
Rifleman and MG. Atlas scale is derived from the recorded source-to-world calibration
instead of reusing its old 0.6-density atlas scale. Cells expand from 128 to 160
pixels; the 96-frame atlas remains under 2048 pixels (1920 × 1280). Different source
canvas resolutions are compensated by **one uniform height-resolution factor per
whole sheet**; source images may have wider transparent gutters. The library handles material splitting and area resampling, with no per-frame,
per-heading or silhouette-fit sizing. Density-only repacking keeps source images,
ground anchors and world-space muzzle positions intact; no AI regeneration is used. Combat frames translate to visible
boot soles. Running uses paint-centroid translation against the same posed model,
retaining the gait's ground origin instead of pinning the lowest moving boot.
Generated physical proportions can still drift; technical checks do not approve them.

The review selector uses the existing snapshot-aware movement signal, a four-phase
180 ms gait, authoritative launcher windup, release/recovery, and rifle recoil/bolt
phases. Raising occurs only on target acquisition, rather than each shot. Launcher
recovery remains in the loaded sequence after authoritative ammunition consumption;
then the same uniform continues through spent idle, running and rifle poses. No
simulation timing, commands, damage, costs or balance values change.

Explicit unit-kind Lab frame-strip overrides precede live rig-key overrides so a
Panzerfaust keeps its own strip after its normal rig key becomes `rifleman`. Bodies,
fog outlines and shadow selection use that same precedence; HP and muzzle effects
use the rendered candidate strip/frame. Ground shadows retain existing behavior and
still require user visual review with the animations.

Rebuild and focused checks from repository root:

```sh
node scripts/art/build-panzerfaust-cardinal-animation-guides.mjs
node scripts/art/pack-panzerfaust-cardinal-animations.mjs
node scripts/art/pack-panzerfaust-cardinal-animations.mjs --check
node tests/infantry_packing_contracts.mjs
node tests/panzerfaust_cardinal_animation_contracts.mjs
node tests/infantry_animation_contracts.mjs
node tests/rig_runtime.mjs
node scripts/check-client-architecture.mjs
node scripts/check-deploy-assets.mjs
```

`manifest.json` records source hashes/cells, frame roles, origins, bounds, scale and
registration. The packer rejects empty paint, source/output clipping and alpha
reconstruction error above one byte across white/blue/orange team palettes. Exact
built-in imagegen prompts and reference order are saved in `prompts/`; raw sources
and editable geometry remain alongside the candidate. Death art, non-cardinal views
and additional animation in-betweens are outside this review batch.
