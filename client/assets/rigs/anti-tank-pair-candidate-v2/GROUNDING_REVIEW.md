# Five grounding comparisons

The user confirmed the perspective on 2026-11-30 and requested five screenshot
alternatives for the floating appearance at the trail feet. After comparing the screenshots and checking candidate 3 in the playable Lab,
the user explicitly approved **sloped trails and grounded spades** on 2026-11-30.
The `anti-tank-pair` profile now selects that exact strip. The five comparison
profiles preserve their original artwork, world anchor, camera, scale, setup and
recoil animation; normal-match routing is unchanged. See [approval.json](approval.json)
for the reviewed source hashes and approval scope.

| Profile | Comparison |
| --- | --- |
| `at-grounding-low-all` | Scale every projected caster's height to 35%. |
| `at-grounding-flat-trails` | Keep the upper model; flatten only trail casters to thin ground-level slabs. |
| `at-grounding-sloped-trails` | Slope each trail from its modeled hinge to a ground-level end spade; add foot-contact pads. |
| `at-grounding-foot-contacts` | Omit projected trail casters; retain upper/wheel shadows and add raster-aligned foot contacts. |
| `at-grounding-contact-only` | Omit the entire directional cast shadow; retain wheel and raster-aligned foot contacts. |

The baseline represents trails as horizontal beams above ground and does not
include spades in its cast model. The sloped alternative is derived from the same
accepted geometry and hinge pivots, including thin spade boxes with bottoms at z=0.
The final two alternatives register small contact-pad centers to measured dark
interiors of the actual packed spade art, rather than assuming the generated
silhouette matches the model exactly. Contact locations follow every packed pose;
the existing code-driven whole-unit kick also applies to these pads.

Rebuild/check the compact model/landmark metadata:

```sh
node scripts/art/build-at-gun-grounding-geometry.mjs
node scripts/art/build-at-gun-grounding-geometry.mjs --check
node tests/client_contracts/anti_tank_grounding_contracts.mjs
```

Capture the five screenshots with a bounded task-only Interact server:

```sh
node scripts/art/capture-at-gun-grounding-candidates.mjs /absolute/output/directory
```

The capture helper restores the same bundled checkpoint for each variant, removes
practice targets and the scale figure, places NE/SW guns on the same flat grass
row, and captures one lossless PNG at tick 921 and render clock 1,000,000 ms.
Every image uses the 55-degree camera, the same 1100×600 CSS viewport at DPR 2,
and the map's northwest sun (azimuth 315°, elevation 35°). Each native screenshot
is recovered from the fixed capture's retained PNG via its media record, without
directory searching or lossy video extraction. The helper writes a local manifest
and shuts the Interact daemon/server down in `finally`; it creates no playable link.
Pass `--baseline` after the output directory to reproduce the unmodified comparison.

Only candidate 3 is approved. The other four alternatives remain unapproved and
separate for reproducible comparison. Approval covers this NE/SW prototype; it does
not approve future directional generations or enable normal-match routing.
