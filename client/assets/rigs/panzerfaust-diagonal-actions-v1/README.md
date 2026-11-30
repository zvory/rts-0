# Diagonal Panzerfaust action candidates

Four new **unapproved** sheets made with built-in image_gen on 2026-11-30,
after the user approved the existing combined cardinal/diagonal Lab presentation.
That approval belongs to the displayed previous family and does not approve these
new drawings. These sheets remain local authoring candidates with no runtime binding.

All sheets use rows NE, SE, SW, NW. Each has four columns:

| Sheet | Columns |
| --- | --- |
| `sources/idle.png` | Idle, breathing idle, loaded unsling/front carry, loaded shoulder aim |
| `sources/launcher.png` | Reach/front carry, loaded shoulder aim, empty-tube release, empty-tube lowering |
| `sources/spent-run.png` | Four running phases after discarding launcher |
| `sources/spent-shoot.png` | Four rifle-cycle phases after discarding launcher |

The actual requests and ordered input paths are in `prompts/generations.json`.
`prompts/results.json` maps each invocation to its retained raw output.
`manifest.json` hashes inputs and outputs and records basic PNG/cell checks.
All four raw outputs are preserved at generator resolution, 1254 × 1254;
source-cell registration is still needed before atlas packing.

## Motion and geometry provenance

The spent run/fire guides come from the existing Rifleman skinned GLB and unchanged
`Running_HoldingRifle` / `Ranged_2H_Shooting` clips. The attachment is omitted for
this spent loadout; bone transforms, skin weights, clips and sampled source times
are not edited. Four source frames per activity and four diagonal views use one
fixed camera and one common crop. The guide renderer verifies unchanged skeleton
transforms and rejects raw-guide clipping. Its model/clip hashes, frame indices,
times and camera are in `references/spent-motion/references/guide-manifest.json`.
Rebuild from repository root:

```sh
node client/assets/rigs/panzerfaust-diagonal-actions-v1/references/generate-spent-motion.mjs
node scripts/art/build-panzerfaust-diagonal-action-guides.mjs
```

The renderer uses the original Rifleman authoring source stored in
`../rifleman-c-intermediate-cartoon-v1/references/authoring`, Chrome and the existing
Three.js tool runtime. It starts only a task-local temporary rendering listener and
closes it and its headless browser before returning.

Idle and launcher actions retain the approved cardinal primitive model family;
editable source models are in `references/models`. The new action-guide generator
adds breathing idle and removes the warhead for release/lowering. It moves the empty
tube and supporting arms together for lowering; planted feet remain unchanged.
These geometry guides establish pose intent, not visual approval.

Every generation retains the approved assembled diagonal character, the relevant
approved cardinal assembly and original style context. Pose/camera guides take
priority over reference art headings. Copied reference filenames describe their
approval scope in the prior displayed family, never approval of the new sheets.

## Inspection notes

- All four sheets contain sixteen visible cells and both transparent and opaque
  pixels; this checks file integrity, not clean production alpha.
- Red edge contamination persists around some silhouettes and must be removed
  during source-resolution material extraction or corrected before live use.
- The launcher sheet visibly removes the warhead in columns 3–4. Some loaded/spent
  aim poses change the tube angle and body/hand placement slightly and need an
  animation-loop review before claiming continuity.
- Idle and launcher drawings have not been registered against the existing run/fire
  family; generated proportion, ground-anchor and heading drift remain possible.
- The spent sheets omit the launcher and retain the same short camouflage uniform,
  pouches and webbing. Motion was guided by the original Rifleman clips; generated
  artwork is not guaranteed to follow those clips exactly.

No default graphics change, Lab replacement or approval decision is made here.
The existing reviewed Lab remains unchanged while the approved prior set is integrated.
