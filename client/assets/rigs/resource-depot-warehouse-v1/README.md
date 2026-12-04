# Resource depot warehouse

User approved the enlarged slab-free warehouse with dry hardpack on grass and sand on
2026-12-04 and explicitly requested integration. The gameplay footprint remains 4×4 tiles.
The body visual scale is 1.32 (20% larger than the previous 1.1 candidate).

`source.png` is the transparent slab-removal edit, produced with the built-in image_gen
imagegen tool (the tool did not expose a model identifier). Its exact prompt is
`generation-prompt.txt`; its sole input is `references/slab-edit-input.png`.
That input was generated with `references/style-generation-prompt.txt`, with references
in this order: `references/layout-guide.png`, repository
`kriegsia-tank-eight-review-v1/sources/hull-eight.png`,
`infantry-animation-55-v1/sources/rifleman-ne.png`, and
`cultivator-nexus/nexus-source.png` (craftsmanship reference only).
All those repository paths are relative to `client/assets/rigs/`.

Regenerate the fixed-color and neutral team-paint atlas with
`node scripts/art/resource-depot-pipeline.mjs`; append `--check` to verify it.
The source ground anchor is (627,707), registered to (192,192) in each 384px frame.
Magenta identifies paint surfaces; natural warehouse materials retain their colors.

`references/model.json` is the physical model used for the guide, support locations and
simplified shadow boxes. Run `node scripts/art/build-resource-depot-shadow.mjs`
(or `--check`) to reproduce the JSON and renderer geometry. Runtime scales geometry
and support contacts by the same 1.2 factor as the enlarged body. Cast shadows receive
on a flat ground plane. Procedural dry hardpack fills the footprint with irregular,
transparent margins and handling ruts; its texture is shared within each renderer and
released when its last depot is destroyed.
