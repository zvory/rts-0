# Prone MG camera and bearing review

The in-game capture `mg-prone-all-headings-55-ground.png` shows all sixteen available
MG prone-aim source candidates, in south-first manifest order. Yellow arrows are
world-space ground-direction guides; labels identify the intended heading.

The camera uses the shared experimental setting: **55 degrees above ground = 35
degrees from vertical/top-down**. The terrain projection convention was not reversed.
The source art retains its baked proportions; no heading-dependent stretching or
rotation was applied to make it fit the guide.

The source sheets are candidates, not approved production art. This capture exposes
clear bearing problems: SE and SSE point mostly east; SSW is too lateral; several
adjacent rear/right headings are too similar. Some diagonal bodies also read shallower
than the projected ground guide. A terrain-camera change cannot repair those baked
views. The new 55-degree generation instructions must govern corrections, with exact
22.5-degree ground bearings and one-heading in-game approval before another batch.
Existing generation prompts remain immutable provenance, not instructions for new art.

Reproduction: Interact Lab on `1v1-no-terrain`, seed 1, paused. Sixteen authoritative
Rifleman stand-ins carry the candidate art, positioned at x=1800+100*column,
y=1700+100*row. Camera focus (1950,1850), framingScale 2.2; viewport 1100x900,
DPR 1. The capture used the production camera/config changes from this branch with
the experimental preference enabled. Temporary preview bindings selected each
manifest `prone-aim` cell and were kept out of the production change.

Packing uses the source-family uniform scale recorded by the authoring review,
source-resolution magenta extraction and premultiplied area downsampling, then the
existing Pixi full-frame/upright rendering path at worldScale 0.495 (Rifleman 0.45
plus 10%). The approved NE abdomen landmark was retained; other stationary-preview
anchors approximate the abdomen with the uniform-cloth centroid. Grounded 44x12x3
shadow boxes rotate with the intended heading. This is an art/camera comparison,
not a validation of live MG state selection or final per-heading registration.
