# Generated building sprites

Use this workflow for new or regenerated raster buildings. It replaces the old building
recipe of white-keyed recoloring, magenta background removal and a monolithic concrete slab.
Existing sources and exact historical prompts remain provenance, not templates for new art.
For a new gameplay building, first complete the brief/rules gates in the
[new-building checklist](../new-building-checklist.md). An art refresh does not reopen those
rules unless it changes gameplay.

## Model and composition first

Create an editable 3D model before generating the sprite. Preserve the model, render command,
camera, orientation, physical dimensions and guide PNG. Use
[the pose-guide tools](unit-pose-guides.md) to render a deterministic reference; the warehouse
example retains its model in
[`resource-depot-warehouse-v1/references/model.json`](../../client/assets/rigs/resource-depot-warehouse-v1/references/model.json).

For a comparison request, show distinct model candidates in the same camera and grid pose.
Use enough model detail to explain the structure and fill its working yard: entrances,
silos, stockpiles, crane supports and equipment should have a purpose. Keep the final sprite
lower in detail than the model, with large readable shapes at normal RTS zoom.

Camera elevation and building yaw are separate choices. Keep the building base aligned to
the placement grid; do not rotate it diagonally just because the camera is elevated. Render
the intended front-face alignment in the guide and make that guide authoritative in the prompt.
Record both elevation above ground and its complementary tilt from vertical. Reuse the
approved baked view for a refresh; do not silently substitute the directional-unit camera
or relabel a historical guide. The depot's reviewed guide used a 45-degree elevated view.

Define the gameplay footprint in world pixels and mark a stable ground anchor in the model
and source image. Measure the structural silhouette separately from soil, cast shadows and
transparent padding. Removing a slab can remove most of an image's visual bulk: reassess
body size against the footprint and a nearby unit after removal. Scale uniformly around
the ground anchor and apply the same scale to physical shadow geometry and contacts.
Changing artwork size alone must not change collision or placement rules.

## Generate the body and selective team paint

Supply the model guide as the primary geometry/camera reference. Supply approved in-game
sprites as secondary style references, including a unit and a building where useful. A
reference from another faction establishes finish/readability only; preserve the target
faction's materials, shapes and motifs. A raw model render is a layout guide, not the desired
finished sprite style.

Request a genuinely transparent background, natural fixed materials, simplified RTS detail,
and shaded magenta only on explicitly named team-painted surfaces. For example: neutral
steel, timber and silo walls with team paint on fascia, bands and crane panels. Preserve
material shading. Keep magenta reflections off fixed materials. Generate one neutral source
for runtime tinting rather than separate player-color images.

Split fixed-color and neutral shaded paint layers at source resolution, then downsample
with alpha-aware filtering. Do not classify colors after filtering them together. Magenta
identifies paint, never the background. Do not infer paint from all bright/white surfaces,
turn the whole structure white, or apply a global team-color wash. Inspect dark painted
areas, translucent edges and fixed materials for holes, fringes and tint contamination.

The depot's reproducible example is
[`resource-depot-pipeline.mjs`](../../scripts/art/resource-depot-pipeline.mjs): source-resolution
chroma/purity separation, two fixed/paint frames and one registered ground origin. Reuse
the method with parameters appropriate to the new source; its pixel coordinates are specific
to that warehouse. Keep exact prompts, ordered reference inputs, raw outputs, generator/model
identification when exposed, packing settings and processing commands beside the assets.

## Ground integration and shadows

Design the building, support foundations and surrounding ground as separate layers.
Use concrete locally beneath structures that need it, such as a hall, silo or crane footing.
Keep native terrain visible in open yard areas and through irregular margins. A continuous
rectangular slab is not the default way to fill a footprint.

Give a working yard a convincing material treatment: compacted earth, worn paths, handling
marks, ruts, dust, scattered stones or small foundation transitions as appropriate. Fill
around and inside the occupied footprint; a thin edge effect or a few sparse dots leaves
the building detached. Keep detail coherent at normal zoom and avoid repeating decorative
noise. Compare techniques in actual game scenes before choosing or combining them.

Use the same physical model for simplified cast-shadow volumes and support contact patches.
Project casts using the renderer's shared sun; keep the body free of a baked ground shadow
that would duplicate or conflict with it. Contact occlusion belongs beneath actual supports,
not in a generic rectangle. Scale and anchor body, volumes and contacts together. Remove
superseded footprint/silhouette shadows when the new route is ready, while retaining loading
fallback behavior. Document receiver limitations: the depot example projects onto flat ground,
not arbitrary terrain heights.

The depot examples are `scripts/art/build-resource-depot-shadow.mjs` and
`client/src/renderer/resource_depot_{grounding,shadow}.js` and the shared
`client/src/renderer/building_soil.js`. Share expensive reusable
ground textures within a renderer, and release textures/caches through entity and match
teardown. Do not generate a new large noise texture for every building or every frame.

## Review and approval

The final comparison must use actual in-game Interact screenshots, even when image generation
was used to create inputs. Read the [Interact skill](../../.agents/skills/interact/SKILL.md).
Keep candidate comparisons at identical camera, zoom, lighting, anchor, viewport and team color.
Show every requested variant on both grass and sand. Include a nearby familiar unit for scale,
and inspect normal gameplay zoom as well as close detail. Inspect the screenshots with image
tools before sharing them; a generation or a model render cannot establish in-game integration.

Check footprint coverage, grid orientation, apparent body size, ground transitions, support
contact, sun shadow, multiple team tints, fixed materials, selection/HP clearance, construction,
fog/remembered presentation and loading fallbacks. Preserve the source guide registration when
packing. Run focused renderer/lifecycle checks and deterministic pipeline `--check` modes;
include the runtime atlas in deployment packaging and its asset audit.

Only the user approves appearance; follow [user-only visual approval](unit-sprite-generation.md#user-only-visual-approval).
Label fresh results candidates and record the exact approved source and scope. Model approval
does not approve generated art, and approval of art does not approve later visual edits.
Keep visual iteration local until the user requests integration. Then use the normal PR/merge
workflow, retain provenance and stage a factual patch note. Sending that note requires explicit
user authorization.
