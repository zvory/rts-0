# Panzerfaust cardinal animation candidates

Four unapproved 4 × 4 candidate sheets generated with built-in image_gen on
2026-11-30. Authoring only: no runtime binding or change to the approved key poses.
Each sheet faces its named cardinal direction. Exact prompts and ordered image
inputs are in `prompts/generations.json`; repository reference hashes, output hashes,
cell order and PNG checks are in `manifest.json`.

Rows 1–2 contain eight running frames. Row 3 contains idle, rifle aim, rifle shot,
and reaching to unclip the launcher. Row 4 contains unsling, launcher aim, discharge
follow-through with empty tube, and lowering/stowing the tube. This interprets the
requested “clipping it” as launcher handling. These are sparse action keyframes,
not a complete timed idle/fire/equip clip or a replacement runtime atlas.

The primary run references are the existing eight-frame **skinned rifleman model**
guides in `../rifleman-c-eight-cartoon-v1/references/run-{n,e,s,w}-guide.png`.
They preserve the requested source of stride and body motion; generation is not
an exact transfer or proof of continuous motion. The old six-frame primitive run
poses were not used to specify the output run cycle. The secondary action geometry
comes from `../infantry-animation-55-v1/references/guides/panzerfaust-*.png`.
The approved `../panzerfaust-cardinal-keyposes-v1/sources/cardinal-keyposes.png`
remains the character/material reference in every request. Existing reference model,
clip and camera provenance remains in those versioned directories.

Inspection findings to resolve before packing or any live selection:

- North launcher handling drifts into diagonal/side aim; equipment side changes
  between some stationary poses. Straight-north aim and sling continuity need repair.
- Some run silhouettes are similar and require a loop review for stride continuity,
  bob, and frame-to-frame equipment consistency.
- South rifle aim/shot points diagonally across the figure rather than straight south.
- Bright red edge contamination remains visible around silhouettes; alpha is present
  but does not establish clean production edges or source-resolution material masks.
- East's first output had extensive background contamination and is preserved as
  `sources/east-contaminated-rejected.png`. A targeted built-in background extraction
  produced `sources/east.png`; this cleanup also remains an unapproved candidate.
- Idle/fire/recovery transitions require additional frames and timing review.
- Generated source dimensions are not all divisible by four; proportional cell
  checks pass, but exact source registration is required before atlas packing.

No generated sheet is visually approved. PNG decoding and cell/alpha checks establish
file integrity only. User visual review, defect correction, registration/material
packing and animation-loop review are still required before live integration.
