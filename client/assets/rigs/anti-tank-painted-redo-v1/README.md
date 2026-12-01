# Painted AT sprite redo — partial candidate

The NW/SE component sheet was generated successfully with built-in imagegen from
the same accepted model and painted references as the previous six views. It is a
new painted candidate, not an approved asset. Native output is preserved unchanged
in `sources/nwse-layers.png`. Four recoil poses per heading are composed from
those painted components in `review/fire-composite.png`. They reuse identical
carriage/wheel/leg pixels and translate only the upper assembly at the measured
physical scale. `review/recoil-verification.json` records zero changed pixels
outside the moving upper footprint.

The other four opposing-pair requests and the NW/SE setup request were rejected by
the image tool. Their exact prompts, reference order/hashes, settings, moderation
stages/categories and request IDs are in `provenance.json`. No output image was
returned for those requests. The other setup prompts are prepared but uninvoked.

**The sixteen-direction painted set remains incomplete.** The eight intermediate
painted bearings and NW/SE setup animation are unavailable. This packet supplies
no model stand-ins, repeated holds pretending to be setup animations, or new Lab
profile. The previous mixed painted/model Lab is a historical diagnostic only.

`review/painted-eight-scale-review.png` compares actual painted views only:

| Row | Bearings | Sources |
| --- | --- | --- |
| 1 | N, E, S, W | Existing accepted painted references |
| 2 | NE, SE, SW, NW | Existing NE/SW references; new SE/NW candidates |

The comparison measures the two tires in each native fixed-carriage panel. A tire's
projected major axis is calibrated to the same modeled 1.04m wheel diameter; it does
not use the complete gun outline or canvas size. Source tire diameters range from
78 to 101 pixels, confirming that guide-canvas scaling alone did not establish equal
physical size. Each heading receives one aspect-preserving scale and one axle-based
ground anchor. East/west axle pins are explicitly marked because a dark axle stem
joins the tire silhouette. Every source feature, endpoint, scale, anchor and hash is
recorded in `review/wheel-calibration.json`.

The fixed review magnification gives every measured tire a 75-pixel major axis.
The corresponding runtime calibration is 14 world pixels/metre followed by the
requested 0.75 global scale: a 10.92-world-pixel wheel diameter. This is a calibration
candidate image; it has not changed the existing runtime strips or animations.

The guide camera is orthographic 55 degrees above horizontal ground, 35 degrees from vertical,
zero roll. The isolated barrel-axis check is within 3 degrees for both new views;
this is a projection check, not full camera reconstruction or appearance approval. Shared transparent-alpha/team-paint packing produces the blue comparison.
Generation prompts retain magenta material identifiers, matching the approved sources.

Reproduce from repository root:

```sh
node scripts/art/build-at-painted-scale-review.mjs
node scripts/art/build-at-painted-scale-review.mjs --check
node scripts/art/check-at-painted-layer-camera.mjs --check
node scripts/art/build-at-painted-recoil-review.mjs --check
```

Before another playable painted review: obtain the missing native painted sheets,
register setup states against wheel/axle features at a fixed per-heading scale,
verify all eight setup and four rigid-upper recoil poses, compare heading changes
at one fixed world anchor/camera, and label every new appearance as a candidate.
Only the user can grant appearance approval. Incomplete directions stay absent.
