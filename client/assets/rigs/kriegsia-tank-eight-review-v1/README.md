# Eight-direction tank review candidates

User approved this eight-direction batch for merging into experimental graphics on
2026-11-29, with apparent scale and shadow alignment corrections deferred; see approval.json.
The approved NE/SW reference set is saved separately as authoring-only references.
Default graphics retain the existing tank. No sixteen-direction expansion or firing sprites.

The follow-up presentation fix normalizes deck/turret body area to the same generation
model (see SIZE_REGISTRATION.md), and replaces the experimental shadow proxy with three
boxes derived from that model (shadow-model.json). Hull and turret shadows rotate independently
around the same ring and snap to the rendered headings. The contact-shadow footprint follows
the hull even without detailed shadows. Original generated source pixels remain unchanged;
remaining drawn aspect differences are not corrected by nonuniform stretching.

Two built-in image_gen calls: one eight-view hull sheet and one eight-view connected
turret/barrel sheet. Each received the same assembled 3D tank guide, its approved
component art, and approved in-game tank reference. Exact prompts are in prompts/;
models, camera manifests and guide images are in references/. Original outputs remain
unchanged in sources/. Output origins are recorded in generation-results.json.

## Directions and registration

Canonical order: N, NE, E, SE, S, SW, W, NW. Source layouts are four columns by two rows.
Turret output follows that order. Hull output misplaced several headings; front hatches
and rear engine grilles/exhaust identify the actual direction. The packer maps canonical
hull frames to source cells [4,5,6,3,0,1,2,7] without rotating or mirroring pixels.
This is a source-cell mapping correction, not a visual approval.

The common orthographic camera is 55 degrees above ground / 35 from vertical, azimuth
and roll fixed. Hull and turret use manual ring/base contact landmarks and uniform
model-area scale; registrations and hashes are in packing.json. See [physical size registration](SIZE_REGISTRATION.md) for the landmark provenance, before/after area measurements and remaining limits. No bitmap
stretching. The turret pivot follows the hull's modeled ring, and turret direction is
selected independently from authoritative weaponFacing. Both parts snap to the nearest
of eight directions. Small procedural recoil uses the existing game recoil clock.

The integrated renderer maps firing-effect origins to the new turret's muzzle landmarks
and uses the existing game flash/tracer drawing. It changes no firing timing, damage,
target selection, authority, or wire protocol.

## Review scene and validation

The blue tank follows queued move orders around an eight-sided circuit while automatically
engaging the stationary orange tank. Both are invulnerable Lab subjects. The archived candidate preview used yellow arrows
for hull facing and cyan arrows for weapon facing; the integrated renderer omits those guides. The recording uses actual server movement,
target acquisition and shot feedback; no scripted pose replacement or firing-frame art.

Final capture/evidence live under output/kriegsia-tank-eight-review/ from the task root.
The fixed-step demo is 18 seconds, 270 original frames at 15 FPS; media export produces
a VP9 WebM at 30 FPS. Frame repetition from this explicit conversion is intentional.
An earlier real-time recorder draft reported deficient source coverage and was superseded.

Atlas packing checks: 16 component views, zero clipped packed source pixels, maximum
team-mask alpha reconstruction error 1/255. These are technical checks only. JS authoring
scripts pass syntax checks. Only the user may approve the new appearance.

## Reproduction

From this worktree with dependencies available:

```sh
node scripts/art/prepare-tank-eight-review.mjs
node scripts/art/pack-tank-eight-review.mjs
node scripts/art/capture-tank-eight-fixed-demo.mjs
```

Generation is not repeated by these commands; the two image-gen requests require the
image tool and remain documented in prompts/. Preparing references expects the approved
in-game screenshot at output/kriegsia-55-v5-review/vehicles.png; the generated reference
is already archived here, so skip preparation when replaying the existing candidate.

Capture uses the integrated renderer with `RTS_INTERACT_EXPERIMENTAL_GRAPHICS=1`.
No source installation or restoration is needed. The archived preview-module.js describes the original candidate. The packer now writes
review/strip.json and client/src/renderer/rigs/tank_eight_metadata.js together; use
`node scripts/art/pack-tank-eight-review.mjs --check` to check reproduction.
