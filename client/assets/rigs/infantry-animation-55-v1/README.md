# Directional infantry animation candidates at 55°

The user approved the static directions from `infantry-static-55-review-v1`, excluded
Rifleman/Panzerfaust prone art, waived the MG SSW/WNW/W gun-angle imperfections, and
explicitly requested complete animation candidates be merged behind experimental
graphics for hands-on Lab review. `user-review.json` preserves that exact scope.
New animation frames are **candidates**, not agent-approved appearance.

There are 48 selected source sheets and 768 frames: 16 poses × 16 headings × 3 designs.
`prompts/` records exact built-in image-generator invocations and ordered references;
`sources/` keeps raw outputs; `references/` keeps posed editable 3D models, geometric
references and camera/scale data. Rejected technical variants are retained separately.
Four sheets needed image-tool edits to remove backgrounds/fringes or provide complete
source margins. These edits preserve gun-angle imperfections; they do not grant approval.

The fixed orthographic guide camera is 55° above horizontal ground, 35° from vertical.
Heading order is south, SSW, SW, WSW, west, WNW, NW, NNW, north, NNE, NE, ENE, east,
ESE, SE, SSE. The camera never rotates. Each source is 4×4, row-major; runtime atlases
have 16 pose columns × 16 heading rows, with 128px cells and a common .6 world scale.

- Rifleman: planted idle, ready, six running poses, three raise poses, aim, shot,
  recoil, bolt cycle and lower. The existing experimental visual ready/recoil clock
  remains; no server shot or damage timing changes.
- MG42: standing carry idle, six running poses, lower/kneel/half-prone/aim/shot,
  and four upright trench setup/aim/shot poses. Ground setup includes its initial
  standing pose before the four deployment poses. It cannot visually hip-fire.
  Prone registration uses the abdomen; standing registration uses feet. The prone
  shadow is a grounded 40×10×2.5 box; trench occupancy uses a shallow upright proxy.
- Panzerfaust: standing idle and rifle aim, six running poses, reach/unsling/shoulder/
  launcher aim, release/recover/stow and rifle shot. No prone art. The launcher stays
  on the back during rifle use and is separately equipped during authoritative windup.
  Launch flash/backblast and the projectile are native effects, separate from body art.

Scale follows the user's reviewed static body sizes, with the reviewed reduced prone
MG as the prone size reference. Running frames carry the idle ground registration and
register laterally at the belt rather than anchoring a raised boot. Prone images use
uniform registration against the posed guide's abdomen. Origins and muzzle points are
explicit per-frame metadata. These measurements are technical estimates, not approval.

Material classification runs at source resolution, preserving skin, leather, wood,
steel and brass. Fixed/paint coverage is then area-downsampled once in premultiplied
form. The neutral reconstruction and blue/orange coverage are checked to ≤1 alpha byte.
The 2048px atlases are deployment-whitelisted; raw sources and guides remain excluded.
The default-off preference alone selects these strips. Existing portraits, minimap and
death presentation are retained; this scope is idle, movement, deployment and firing.

Reproduction from repository root:

```sh
node scripts/art/build-infantry-animation-guides.mjs --check
node scripts/art/check-infantry-animation-sources.mjs
node scripts/art/pack-infantry-animations.mjs --check
node tests/infantry_animation_contracts.mjs
```

`source-validation.json` records source hashes, cell coverage, exact duplicate gait
checks and border/background failures. It must report all 48 sheets / 768 frames.
`generated/*-registration.json` records packed origins, scales, source hashes, clipping
and coverage reconstruction. Passing checks never establish visual acceptance.
See [the permanent pose-guide workflow](../../../../docs/design/unit-pose-guides.md).

Real Interact validation recorded 90 movement frames, 210 firing frames and 90 trench
firing frames, with ready assets and no render errors. Native captures show deployed
MG fire, launcher consumption and upright trench fire. A separate probe verified DPR
1→2 and viewport width changes without invalidating the tilted-plane GPU texture.
Capture recipes and metadata are under `references/`; image/video bytes remain local
Interact artifacts. This technical evidence does not approve animation appearance.
