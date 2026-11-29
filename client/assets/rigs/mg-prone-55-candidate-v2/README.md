# Single NE prone MG candidate — awaiting user review

This directory contains one new prone-aim candidate. The user accepted the center
sprite's appearance but requested a smaller size. A uniform 30% reduction is now
applied, pending user size review; it is not selected by live rendering. No additional headings or animation poses
are authorized by this candidate's existence or by passing technical checks.

The older sixteen-heading MG batch was rejected by the user. This experiment uses
an explicit orthographic pose guide at **55 degrees above the horizontal ground**,
equivalent to **35 degrees from vertical**. The guide's NE ground direction projects
at about 39.3 degrees up-right; camera elevation and ground-facing angle are distinct.
The older MG image supplies character/style reference only, not camera or pose.

Raw generation and the subsequent requested alpha-cleanup variant remain unchanged
in `sources/`; exact prompts and settings are in `prompts/`. The original source is
packed for the comparison. Inspection of its decoded alpha shows that much of the
apparent background haze in an RGB preview is already fully transparent. Zero-alpha
RGB contributes nothing to the packed result. The cleanup variant is retained as
provenance, without implying that either variant passed visual review.

From the repository root:

```sh
node scripts/build-mg-prone-55-guide.mjs --check
node scripts/build-mg-prone-55-candidate.mjs
node scripts/build-mg-prone-55-candidate.mjs --check
```

The guide generator retains its exact geometry and projection equation. The candidate
packer uses a uniform source-to-texture scale, a manual abdomen landmark, and a
22-texture-pixel initial helmet span. The user found that first in-game preview too
large, so the source-to-texture scale is multiplied uniformly by 0.70. The source
image, pose, natural materials and abdomen registration remain unchanged. It
extracts the magenta material mask before one premultiplied area downsample, checks
coverage reconstruction across team palettes, and keeps natural fixed materials.
The 256-pixel review textures are technical derivatives, not deployed runtime assets.

`manifest.json` records the source hash, registration and technical checks. World
scale 0.495 is the Rifleman scale 0.45 plus the requested 10%. These numerical checks
do not establish acceptable appearance, anatomy, camera fidelity or handedness.
Only explicit user visual approval can authorize directional expansion or live use.

The actual in-game comparison `review/in-game-ne-candidate.png` shows the rejected
older NE pose on the left, this single candidate in the center, and the existing
Rifleman on the right. Camera elevation is 55 degrees above ground. Yellow lines
are NE ground-direction guides. It uses paused Interact Lab Rifleman stand-ins on
`1v1-no-terrain`, with temporary art bindings, all textures ready and no frame errors.
Positions are (1800,1700), (1900,1700), (2000,1700); camera focus (1900,1700),
framingScale 3.4, viewport 1100x600 at DPR 1. Old/new MG worldScale is 0.495 and
Rifleman is 0.45. Only the user can accept the adjusted size. The capture
does not validate live MG state selection or final multi-pose registration.

The first oversized comparison is retained as `review/in-game-ne-candidate-before-size.png`;
`review/in-game-ne-candidate.png` shows the requested 30% reduction at the same camera.
