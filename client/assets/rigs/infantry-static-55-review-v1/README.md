# Static infantry perspective study — awaiting user review

The user explicitly requested this full static batch: Rifleman, MG42 gunner and
Panzerfaust grenadier, standing and prone in all sixteen headings. There are no
running or firing animations. These candidates are authoring assets, excluded
from deployment, with no production renderer binding. Rifleman/Panzerfaust prone
art does not add gameplay abilities. Only the user may approve appearance.

`references/models/` contains the editable posed 3D mannequins. The sixteen primary
reference sheets use a fixed orthographic camera 55 degrees above ground (35 from
vertical). Character references supply appearance only. Each `prompts/<heading>.json`
records the exact image-tool prompt, ordered references and output provenance.
`manifest.json` records source hashes, per-frame registration and technical checks.

The review atlas has 96 frames: six groups of sixteen, standing Rifleman/MG/Panzerfaust,
then prone Rifleman/MG/Panzerfaust. Heading order starts south and advances clockwise
on screen through SSW to SSE. The NE prone MG deliberately reuses the user's previously
reviewed image at its requested reduced world size; the newly generated NE MG remains
in the raw NE sheet. Therefore 96 new poses were generated and the displayed review
uses 95 new poses plus that prior control. Scale references are the existing experimental
Rifleman standing height and the reduced NE prone MG. All packing is uniform per sprite;
no stretching, bitmap rotation or mirroring conceals generation errors. Prone pivots use
the guide abdomen; standing pivots use boot contact. Geometry-based registration is an
estimate, not a visual correctness guarantee.

The material split occurs at source resolution before one area downsample to the
review atlas. Magenta becomes team color; skin, leather, wood, brass and steel remain
fixed. Three source cells have source-border pixels recorded in the manifest; no output
pixels were clipped by packing. Technical coverage reconstruction differs by at most
one alpha byte. These checks do not approve art, alignment or perspective.

Rebuild references: `node scripts/art/build-infantry-static-review-guides.mjs`.
Rebuild packed derivatives: `node scripts/art/pack-infantry-static-review.mjs`.
Both support `--check` for deterministic verification. See
[the permanent workflow](../../../../../docs/design/unit-pose-guides.md).

The review was captured with Interact at 1100×900/DPR1 per panel, framingScale2.2,
55-degree camera, identical relative layout, paused game state and blue faction paint.
Six complete game screenshots were assembled without resizing into a 3300×1800 image.
Yellow ground-plane arrows indicate intended bearing. Temporary preview bindings used
Rifleman stand-ins for all artwork, isolated frame selection, per-frame anchor offsets,
and low box shadow proxies for prone poses. Those bindings are not production changes.
Capture metadata and the preview patch/recipe are retained under `review/` for provenance;
screenshot bytes remain local Interact artifacts.
