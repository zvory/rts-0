# Approved five-view mortar family

The user accepted the model-aligned N, NE, E, S and W views, then requested a
uniform **15% size increase and integration** on 2026-12-02. `approval.json`
records that exact statement, reviewed registration hash and source-image hashes.
Only these five static assembled views are approved. Other directions snap to the
nearest authored view; no sixteen-direction or animation completeness is claimed.

This family remains the immutable five-view source baseline and the
`mortar-approved-five` Lab profile. Normal experimental matches now select
`mortar-approved-sixteen-v1`, which reuses these five textures unchanged. The normal graphics setting retains the
existing articulated mortar. Simulation, deployment/reload clocks, abilities,
projectile/audio timing, collision and selection rules are unchanged. These
sprites hold a static assembled pose through those gameplay states.

## Shared model, scale and shadows

`references/hollow-guide/posed-model.json` is the actual hollow-tip generation
model. Its 55-degree camera and common physical dimensions remain fixed between
views. `scripts/art/pack-mortar-approved.mjs` registers the same carriage-top
surface against the model's `mount` box, using uniform scale and ground-origin
translation only. The approved seven world pixels/metre becomes **8.05 world
pixels/metre**, exactly the requested 1.15 multiplier. Texture sampling remains
0.5 world pixels/texel. Source-resolution fixed/team-paint separation precedes
premultiplied area filtering; alpha coverage differs by at most one byte.

`registration.json` contains source/model hashes, exact model/source corners,
occluded-corner inference and 6–10 source-pixel annotation uncertainty. Every
heading uses the same projected carriage area. Natural silhouette differences
and residual generated proportions remain; no whole-outline fit, bitmap rotation
or anisotropic stretching is applied.

`shadow-model.json` derives conservative boxes from those same model box/tube
primitives and the outer tube/rim mesh rings. Bore interior surfaces do not cast
separate boxes. Wheel contact ellipses come from the model's tire positions and
dimensions. Detailed and contact shadows use the selected sprite's snapped
bearing and common ground pivot. Each image has a distinct `imageVersion` so
texture caching cannot alias E/S/W to north.

## Provenance and reproduction

The accepted cardinal raw sheet is `sources/cardinals.png`; NE reuses the exact
original accepted `mortar-directional-candidate-v1/sources/mortar-ne.png` image.
`generation.json` preserves the actual built-in image-generation prompt and
historical input paths. Its `preservedReferences` maps those inputs to retained
files in this checkout. The original overhead material/style input remains in
`roster-team-color-review/source/mortar_team-v3.png`.

```sh
node scripts/art/pack-mortar-approved.mjs --check
node tests/client_contracts/mortar_approved_contracts.mjs
RTS_INTERACT_EXPERIMENTAL_GRAPHICS=1 node scripts/art/capture-mortar-approved.mjs
```

The capture uses ordinary experimental routing, not a Lab art override. It moves
one unit through each authored heading, resets it to the same world anchor and
captures selected-unit HP clearance and shadows at one camera/viewport. The
script shuts down its Interact session; captures remain local under `target/`.
