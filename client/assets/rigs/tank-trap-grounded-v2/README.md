# Grounded tank-trap sprites

User approved the generated four-view sprites and the combined broad translucent ground imprint
with larger/darker foot patches, then explicitly requested integration on 2026-12-03.
Approval applies to these exact assets and the combined treatment reviewed in the 10-second
`combined-before-after.webm` local renderer comparison. It does not approve unrelated barbed wire art.

- `source.png`: unmodified built-in `image_gen.imagegen` output, originally
  `exec-517d3ea1-eb9a-485b-a4d5-9f9e5fe1a116.png`.
- Inputs, in order: `clean-four-views.png` (authoritative geometry/camera),
  `contact-four-views.png` (support interpretation), `style-reference.png` (material only).
- `generation-prompt.txt`: exact augmented prompt; transparent background requested.
- `model.json`, `contacts.json`: three orthogonal I-beams resting on three supporting end edges
  at Z=0. Rotations are only around +Z. Fixed camera elevation55°, tilt-from-vertical35°.
- `views.json`: model guide bounds for north, NE, east, SE cells.
- `atlas.png`: four256×256 cells packed in one row, fixed neutral materials and alpha.
  Each view uniformly scales to a32-world-pixel visible span, with the lowest contact registered
  against its model guide; no beam-only thickening or team-tint mask.
- `scripts/art/pack-tank-trap-painted.mjs` rebuilds the atlas from source and view bounds.
- `scripts/art/build-grounded-hedgehog-reference.mjs` rebuilds model/contact guides.
- `scripts/art/build-tank-trap-shadow.mjs` derives the15 oriented shadow boxes and view scales
  from that same geometry. No 3D mesh body is drawn in-game.

The runtime ground imprint and three foot scuffs are procedural, neutral, translucent and
entity-owned. Review-only half-second toggling, sand palettes and fixture maps are not integrated.
