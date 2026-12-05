# Barracks and training centre

User approved these sprites and the independent procedural soil on 2026-12-04, then explicitly
requested merging. `approval.json` records the selected original source hashes and scope.

- Barracks: Model A, three parallel Nissen accommodation huts with a central reception porch.
- Training centre: candidate 2, four firing lanes beside a cutaway classroom.
- Magenta front walls and shelter posts identify team paint. Steel, timber, glass, concrete,
  classroom furniture and firing lanes retain their natural fixed materials.

## Reproduction and provenance

`barracks/source.png` and `training/source.png` are unchanged built-in `image_gen.imagegen`
outputs. The generator did not expose a model identifier. Each folder retains its exact prompt.
`generation-requests.json` preserves the exact tool arguments and ordered historical paths;
`generation-results.json` maps those historical inputs to local `references/*` copies and hashes.
The training edit input preserves candidate 2. Both editable models are retained in references.
The barracks guide is authoritative for camera and layout; depot, Nexus, pavilion and tank inputs
supply finish and readability. Historical references with magenta backgrounds retain their exact
source bytes and do not define the new transparency workflow.

Run `node scripts/art/military-buildings-pipeline.mjs`, or append `--check` to verify exact outputs.
The script separates fixed material and neutral shaded team paint at source resolution before
alpha-aware uniform downsampling. Each runtime atlas is two 512-square frames, fixed then paint.
The output matches the approved preview's corresponding decoded pixels exactly, without its
three duplicated authoring slots or scene-position routing.

`packing.json` records source hashes, broad structural landmarks, manual uncertainty, anchors,
camera elevation 45 degrees above ground / 45 degrees from vertical, and 10 world pixels/metre.
The new raster frames use four pixels per world pixel on both axes, preserving source proportions.
Each world anchor maps to (256,256). Gameplay collision and placement remain 3x2 tiles.

## Grounding and limits

`military_building_grounding.js` generates the approved independent soil from layered isotropic
noise. It has transparent irregular margins and no vehicle tracks, directional hatching or depot
texture reuse. One texture is shared per renderer and released with the last entity-owned slot.
The layer appears only for ready, completed raster buildings and follows ordinary entity pool
visibility/teardown. The original SVG and footprint-shadow loading fallback remain available.

This integration preserves the user-reviewed body-and-soil appearance. It intentionally does
not introduce a new cast-shadow design or generic rectangular building shadow for loaded art.
The model files establish future physical support/cast geometry, but that separate visual work
needs review. Soil is a material transition, not a substitute for a claimed physical cast shadow.
Building health-bar clearance follows the new visible body envelope; placement/selection remain
at their authoritative footprint. No simulation, fog protocol or production behavior changes.
