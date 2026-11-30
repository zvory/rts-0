# Local directional size review

No source artwork is regenerated, mirrored, rotated or stretched. Only each view's uniform scale
and the translation that pins its existing attachment point are changed. The user reviewed the local WebM, noted that visual issues remain, and requested merging this
revision as-is. This records integration authorization, not agent approval of its appearance.

The earlier body calibration used the exposed rear wood alone. That is a small, partly occluded
feature whose generated dimensions vary relative to the rest of the car. The revised reference
spans the hood front to the rear cargo floor: four declared corners from the same physical model.
Its large area is less sensitive to annotation error and local seat/floor proportions. The model's
different front and rear surface heights remain in the projection, preserving expected yaw changes.
Rear-floor corners independently set mount position, so changing size does not move the plate away
from the floor center. Native plate, dot and corner lines are recomputed at the same model scale.

The earlier gun calibration treated ambiguous visible receiver corners as a single flat top face.
Several annotations mixed top/side faces and the feed-box protrusion. The revision counts actual
receiver-assembly pixels inside an inspected outline and compares them to an isolated rendering of
the generation model's receiver plus ammo box at the same heading/camera. Barrel, pole and grips
are excluded from that size reference. This follows the tank turret's visible material-area method
rather than fitting the entire gun silhouette or forcing equal screen bounds.

`registration.json` preserves the source hashes, new body reference corners and receiver outlines.
`size-review.json` records old versus new scale and the corresponding normalized reference-area
ratios. With the old transforms, the newly declared body reference had a 67.4% maximum/minimum area
spread and the receiver reference 84.5%, after accounting for model projection. The new transforms
match their respective model reference areas to arithmetic precision. This is a measurement check,
not appearance approval; manual landmarks and generated aspect-ratio differences remain uncertain.

All 256 gun/body attachment pairs and all sixteen rear-deck centers still pass their contracts.
Review at a fixed world anchor/camera first; the orbiting video additionally changes terrain depth.
