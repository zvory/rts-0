# Physical scale registration

The approved source pixels are unchanged. This pass changes only uniform scale and the
translation needed to keep the existing turret-ring contact pinned to its modeled location.
World calibration remains 11 world pixels per metre; the ring remains `[0.25, 0, 1.56]` metres.
No bitmap rotation, reflection, nonuniform stretching or new image generation is used.

The old packer independently matched each whole component's principal-axis extent. Track
side visibility, exhaust silhouettes, barrel length and generated proportions all affect
that measurement. It is not a stable physical size reference.

The hull now uses four manually inspected top-deck corners from the approved source sheet.
`references/hull-deck-landmarks.json` records the exact points, source hash, corner order,
annotation method and source-pixel uncertainty. Chamfered corners are represented by the
intersection of their neighboring straight deck edges. The physical reference is the top
face of `upper-hull` in the generation model, with dimensions 5.8 × 2.95 metres. At the
fixed 55-degree elevation, its projected area is 1695.899 world-pixel squared at every yaw.
The packer chooses one uniform scale per view that matches that projected area, then pins
the ring as before. Transparent cell margins do not participate in calibration.

| Hull direction | Previous deck area | New deck area |
| --- | ---: | ---: |
| N | 1594.218 | 1695.899 |
| NE | 1828.938 | 1695.899 |
| E | 1561.298 | 1695.899 |
| SE | 1949.372 | 1695.899 |
| S | 1520.271 | 1695.899 |
| SW | 1769.226 | 1695.899 |
| W | 1496.853 | 1695.899 |
| NW | 1869.235 | 1695.899 |

Areas are world-pixel squared, before terrain perspective and camera zoom. Maximum/minimum
spread falls from 30.23% to numerical roundoff for these declared landmarks. This is a
geometric registration check, not a claim that all generated details are identical or that
the manual annotations have subpixel accuracy.

The turret uses its magenta-painted footprint area against the rendered model's painted
footprint, rather than a principal-axis extent that includes the long dark barrel. The
model's visible paint area may change with yaw because its shape and occlusion change;
that expected change is retained. The barrel remains attached to the same uniformly scaled
turret, and muzzle metadata is regenerated with the same transform.

Uniform scaling cannot fix generated differences in aspect ratio, corner angles or feature
proportions. Those remain visible for review. Also, a rotating physical object naturally has
changing screen bounds. A moving object on the tilted terrain can change screen size with
camera depth. Compare headings at an identical world anchor, viewport and camera when
judging the remaining inconsistency; do not normalize each heading to equal screen bounds.

`node scripts/art/pack-tank-eight-review.mjs --check` verifies all generated atlas, packing
and runtime-metadata files are reproducible. `node tests/tank_eight_size_contracts.mjs`
checks the unchanged source hashes, eight equal physical deck areas, pinned ring locations,
packed/runtime metadata agreement, atlas dimensions and independent turret offsets.
