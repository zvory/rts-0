# Sixteen-direction Scout Car

Experimental-graphics artwork: sixteen independently selected body and heavy-MG headings.
The user accepted the rear-deck-centered eight-direction version, then explicitly requested the
remaining eight intermediate directions, body-only model-derived shadows, and integration/merge
on 2026-11-29. That request authorizes this integration; no agent appearance approval is claimed.
Generated shape differences and manual landmark uncertainty remain visible for user review.

## Model, scale and attachment

`references/body/posed-model.json` and `references/machine_gun/posed-model.json` are the actual
editable generation models. Guides use fixed orthographic 55-degree elevation above ground,
35 degrees from vertical, zero roll and 100 source pixels/metre. Physical conversion remains
16 world pixels/metre. The eight new headings are NNE, ENE, ESE, SSE, SSW, WSW, WNW and NNW;
they are generated views, not mirrored or rotated bitmaps. The first candidate repeated older
headings and was rejected before packing.

`registration.json` hashes the four raw source sheets and records each heading's landmarks.
A body's large upper-deck perimeter (hood front to rear cargo floor) establishes uniform model-area scale. Exposed rear-wood corners independently establish center translation.
The plate is centered at model forward -1.2 m, the wood-floor center; its white dot, plate and
corner lines belong to the body. The gun's plain pole is pinned to [-1.2, 0, 1.01] and follows
weapon bearing independently. The visible receiver-and-feed-box silhouette sets gun scale against the isolated 3D model component; barrel, pole and handles are excluded. No artwork is
stretched to fit the model. Manual annotations have about 3–8 source-pixel uncertainty; the south
pole contact is inferred where the forward barrel occludes it.

Magenta source pixels define a shaded team-paint layer, composited over fixed wood, glass,
headlights, tires, gun, plate and lines. `review/scout-neutral.png` applies white to that paint
mask for a neutral loader texture; source art is magenta, never white. Runtime derives and caches
blue/orange/etc. palettes from `scout-fixed.png` plus `scout-paint.png`. The 1920×1920 runtime atlas
has 32 320×320 frames in six columns; unused cells are transparent. Body frames are 0–15 and gun
frames 16–31, starting north and advancing clockwise by 22.5 degrees.

## Body-only shadows

`shadow-model.json` records the source model hash and primitive membership of three conservative
boxes: running gear, body shell and cabin. The boxes are computed from actual generation-mesh
vertices, not handwritten unrelated dimensions. Decorative mount/line primitives are omitted.
No gun, handle, barrel or pole shadow is generated. Contact-shadow footprint comes from the same
model's chassis. Both shadows use the exact snapped body direction of the sprites. A separate
ready-Scout-atlas gate preserves default/loading shadow behavior.

## Provenance and reproduction

Raw outputs are in `sources/`; successful built-in `image_gen` prompts are in `prompts/`.
The pre-edit gun sheet is retained. Historical even-heading source guide copies are under
`references/history/`; the old body style reference remains in the tracked
`kriegsia-55-ne-sw-candidates-v5/sources/scout_car-body-pair.png` asset. The even-heading prompts
retain their historical candidate status and reference names; those are generation records,
not current renderer selection metadata. New generation uses the current intermediate guides.

- `node scripts/art/prepare-scout-sixteen.mjs [--check]`: deterministic guides, one camera/model scale.
- `node scripts/art/pack-scout-sixteen.mjs [--check]`: material separation, landmark registration,
  native plate/lines, no clipping, alpha coverage preserved within one byte.
- `node scripts/art/build-scout-shadow-model.mjs [--check]`: source-derived simplified body boxes.
- `node tests/client_contracts/scout_sixteen_contracts.mjs`: 256 body/gun attachments, sixteen deck
  centers, independent frame selection, source hashes, shadow containment, material invariance.
- `RTS_INTERACT_EXPERIMENTAL_GRAPHICS=1 node scripts/art/capture-scout-sixteen.mjs`: sixteen actual
  fixed-anchor in-game views followed by an orbiting combat WebM. Use a fresh Interact daemon.

The previous experimental Scout Car drafts remain local authoring history and are not runtime
or build dependencies. Default graphics, portraits, minimap art, gameplay and collision are unchanged.
