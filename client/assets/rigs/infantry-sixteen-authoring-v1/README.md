# Infantry directional authoring candidates

**The v1 MG directional batch was rejected by the user after the all-heading in-game
review. Preserve it as rejected authoring evidence; do not select it for live rendering
or reuse its view as the camera target for another batch.**

These are source-art candidates and review images, not runtime atlases. The live
experimental Rifleman already has sixteen headings on main. This directory adds
the MG42 gunner and Panzerfaust source families while preserving their approved
character designs and original sprite views. The earlier terrain comparison allowed
reuse experiments at 55 degrees above ground (renderer tilt 35 degrees from top-down),
but did not establish acceptance of these prone/directional MG generations. New
generations must explicitly use a 55-degree camera above ground / 35 from vertical.

`manifest.json` declares heading order, role-to-source-cell mappings, image hashes,
and explicit rejected/candidate/blocked/missing status. Rejected means user review
disallowed the batch as production art. Candidate means a generation exists;
it does not mean every frame has passed production visual review. Exact prompts,
tool settings, actual invocation paths and failure messages are in `prompts/`.
The built-in image tool does not expose its underlying model identifier. Raw
generated files are retained unchanged in `sources/` and `references/`.

The Rifleman heading reference in each invocation is the matching source under
`../rifleman-experimental-v3/sources/`. Reference roles are stated explicitly in
each prompt. The existing NE gunner and SW Panzerfaust families reuse approved
art from the earlier experiments; their multi-image cell mappings are explicit.
Historical reference reuse records provenance, not approval of a new view or batch.

## Pose plan

- MG: idle, ready, six running poses, lower, kneel/open bipod, half-prone,
  prone aim and shot, then four upright trench poses: raise, open bipod,
  braced aim and shot. Brass crossed bandoliers, Pickelhaube and MG42 remain
  fixed materials. The planned in-game scale is 1.1 times the Rifleman.
- Panzerfaust: idle, ready, six running poses, reach, draw, loaded aim and spent
  tube shot. The separate projectile and backblast are renderer-owned effects.
- Standing poses register to planted feet; running uses stable body registration;
  deployed ground MG poses register to the abdomen. Prone shadow target is the
  approved grounded 44-by-12-by-3 box. No hip-fire sequence is authored.
- Trench poses remain upright, with the bipod supported at waist/lip height.
  Author the complete body; use authoritative occupied-trench lowering/clipping
  instead of drawing earth into a sprite. Setup plays once on entry, then aim
  holds between shots. Open-ground setup remains prone.
- Death, portrait, minimap, MG ammunition handling, recovery transitions and
  final runtime timing/registration are outside this source-generation pass.

The complete candidate grid is four columns by five rows for MG (17 occupied
cells) and four columns by four rows for Panzerfaust (12 occupied cells). The
approved reused reference sheets have their own declared grids.

## Review and limits

Run from the repository root:

```sh
node scripts/build-infantry-authoring-review.mjs
node scripts/build-infantry-authoring-review.mjs --check
```

The first command rebuilds the manifest and candidate thumbnails. The second
verifies deterministic outputs. Each heading has a pose sheet; the heading boards
show idle/ground aim/trench aim for MG and idle/loaded aim/spent shot for
Panzerfaust, in the manifest's south-first heading order. Empty columns indicate
missing or blocked generations. Review image placement centers visible bounds;
it is intentionally not a gameplay anchor. Material classification happens at
source resolution before one premultiplied area downsample. The candidates still
need final atlas packing, fixed/paint reconstruction checks, registration and
all-heading runtime review before being selected by live rendering.

`review/coverage.json` reports nonempty source cells, paint coverage and source
border warnings. These warnings are retained for review rather than silently
cropping away soft boundaries or declaring the source ready for production.
Disconnected red generation artifacts are excluded from review thumbnails;
natural brass is preserved. Raw source files are never changed by the script.

`review/mg-trench-in-game.png` is an actual Pixi Lab capture at 55-degree terrain
elevation on base commit 86bef29bc. It demonstrates the new NE trench art on the
left and the merged Rifleman treatment on the right. This was a temporary art
prototype: both server subjects were Riflemen so existing authoritative trench
occupancy could drive the already merged lowering/clipping. It validates the
art treatment, not live MG state selection. The four MG poses were held for one
second each and repeated twice in an 800-by-550, 30 FPS, eight-second WebM.
The prototype bindings were removed after capture; no experimental settings,
camera defaults, gameplay behavior or live asset selection change in this pass.

The source set is excluded from deployment by the existing authoring-asset
Docker rule. Failed image-service requests remain explicit blockers in metadata;
they are not filled by mirrored neighboring directions.
