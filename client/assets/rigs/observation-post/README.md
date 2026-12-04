# Observation Post art

User-approved appearance: slender steel tower, small canvas shelter, rough plank deck and ladder.
The user approved the enlarged blue/orange team-tinted preview before authorizing implementation.
Placement/collision is 2x2 tiles. Uniform twice-original rendering gives approximately 5.3 tiles
height; the slender physical base is about 1.43 tiles square inside the placement plot.

## Provenance

Built-in ImageGen generated the painted source from `references/guide-sw.png` using
`references/original-prompt.txt`. Its untouched output is `references/original-painted.png`.
A second built-in ImageGen edit recolored only the tarp to magenta, using `edit-prompt.txt` and
that painted output; its untouched result is `source-magenta.png`. No fallback API/model was used.
The initial geometric model is preserved in `references/model.json`; guide camera is orthographic
55 degrees above ground, fixed SW heading. Original geometry units are tiles before doubled scale.

## Reproduction and registration

Run `node scripts/art/observation-post-pipeline.mjs` to reproduce `atlas.png`,
`magenta-preview.png` and `client/src/renderer/rigs/observation_post_shadow_geometry.js`.
Run with `--check` for byte-exact verification. The atlas has a fixed-color column and a grayscale
team-paint column; runtime multiplies the latter by owner color. Transparent holes are preserved.
Only magenta within the top canvas region becomes paint; tiny generated magenta speckles on lower
steel are neutralized into fixed grayscale rather than becoming stray team-colored dots.

The broad plank-platform perimeter was registered against the guide with approximate uniform
source scale 0.8 and translation (10,8), retaining anchor (512,470). Runtime doubles the physical
size: 64 world pixels per model tile, source pixels per world pixel 3.59375. There is no independent
heading fitting or nonuniform stretch. Generated details differ slightly from guide geometry;
registration was visually checked beside infantry, not claimed as metrology-grade calibration.

Six conservative shadow boxes derive from the source's four legs, plank platform and canvas,
using that same doubled scale and fixed SW heading. Foot contact patches use model leg centers.

The same generator emits `observation_post_alpha_mask.js`, an eight-source-pixel occupancy grid
from the union of fixed and team-paint alpha (threshold 64). It is a readability-occlusion lookup,
not collision geometry. `build-unit-occlusion-bounds.mjs --check` verifies the legacy strip frame
alpha bounds used alongside experimental strips' existing pose bounds.
