# War Adept dark combat ready

Sixteen stationary combat-ready views, clockwise from north. The review used
two ImageGen passes on December 12, 2026, each with eight views from the
existing [blackened-steel ready model](../war-adept-black-steel-v1/references/attack-ready.glb)
and the [dark ready style reference](references/dark-ready-reference.png).
The original candidate, prompt, and 55-degree model guide sheet are saved
in [north](references/north) and [south](references/south). The user approved
this set for integration.

The [reviewed registration](references/registration.json) and
[frame origins](references/frame-origins.json) preserve the exact painted
pixels and anchors shown in the review. Rebuild the 4-by-4, 400-pixel layers
with `node scripts/art/pack-war-adept-dark-ready.mjs`, or add `--check` to
verify the saved files. A normal War Adept shows this page while aiming in
place. Its existing idle, movement, thrust, and fallback strike pages retain
their original bearings and timing. The War Master uses its separate art.
