# Sixteen-bearing anti-tank review

**Historical diagnostic, rejected as the painted sprite review on 2026-12-01.**
The user requested a consistent painted pipeline. Do not reuse the ten model
references as finished sprites or silently substitute them into a new review.
See [the painted redo](../anti-tank-painted-redo-v1/README.md) for actual candidates
and the current generator blocker.

This opt-in Lab combines **six user-accepted painted views** (N/E/S/W/NE/SW) with
**ten flat 3D model references**, all displayed at 75% of the preceding physical size.
It is not a finished sixteen-direction painted sprite set. The image generator
blocked the first remaining-direction request; no new AI-painted output was returned.

Use `anti-tank-sixteen-model-review` with visual profile `anti-tank-sixteen-review`.
The 4×4 scene advances clockwise from north in row-major order:

| Row | Bearings |
| --- | --- |
| 1 | N, NNE, NE, ENE |
| 2 | E, ESE, SE, SSE |
| 3 | S, SSW, SW, WSW |
| 4 | W, WNW, NW, NNW |

The ten flat views are explicitly model previews pending painted generation. They
reuse the same accepted editable model, 55° camera elevation above ground (35° from
vertical), setup poses and sloped trail/spade shadow construction. All sixteen views
have eight setup poses and four recoil poses. Firing translates the upper assembly;
carriage, wheels and legs remain fixed. Setup/teardown can be tested with Lab controls.

The accepted six directions are copied pixel-for-pixel into four 2048×1792 pages,
without regeneration, resizing or mirroring. Each page holds four bearings 90° apart.
`supportWeaponHeadingIndices` identifies the authored north-based sixteen-bearing
indices; body and model shadows select pages using the same setup/firing facing.
Unique page image versions prevent texture-cache collisions. A single physical-scale
wrapper scales sprites, muzzle offsets, shadows, contacts and whole-unit recoil together.

Reproduce from repository root:

```sh
node scripts/art/build-at-gun-remaining-guides.mjs
node scripts/art/pack-at-gun-remaining-models.mjs --check
node scripts/art/pack-at-gun-sixteen-review.mjs --check
node tests/client_contracts/anti_tank_sixteen_review_contracts.mjs
```

The [remaining model pack](../anti-tank-remaining-model-review-v1/README.md) records the
blocked built-in imagegen request, exact prompt, reference order/hashes and model sources.
`generated/manifest.json` records every copied frame, source and appearance status.
Normal-match art routing remains unchanged. No appearance approval is implied for
the ten model previews or any future generated output.
