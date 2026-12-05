# Sword Disciple — eight-view candidate v1

Authoring-only initial ImageGen experiment requested by the user. **Not visually approved.**
Normal-game graphics, animation timing and gameplay are unchanged. The requested local in-game review uses the authoring-only `sword-disciple-eight-candidate` Lab visual profile.

## What was requested and generated

One coherent sheet: standing guard and one running frame in NE, SE, SW, NW.
The user explicitly requested these eight initial views together; this is not approval
for additional directions, animation phases, or production use.

- Top row: standing / NE, SE, SW, NW.
- Bottom row: running / NE, SE, SW, NW.
- Normal adult proportions from the KinemIQ CC0 mannequin.
- Stationary pose: `Idle_with_a_sword`, time 0 seconds. This is a bent-knee sword guard,
  not a relaxed neutral idle.
- Run pose: `Run_jog_forwards`, time 0.15 seconds, identical gait phase in every direction.
- Orthographic camera: 55 degrees above horizontal ground / 35 degrees from vertical.
- Camera stays fixed; model rotates. Horizontal root travel is removed; vertical motion is retained.
- A simple authored Chinese dao is rigidly parented to anatomical `hand_r`.
- Robes/sash use magenta team-color material; skin/hair/steel/leather/brass are fixed materials.

## Files

- `sources/eight-view-candidate.png`: untouched built-in ImageGen output (1774 x 887).
- `sources/{standing,running}-{ne,se,sw,nw}-candidate.png`: raw cell crops, no independent fit.
  Exact integer crop boundaries are in `review/checks.json`; the raw sheet has fractional logical cells.
- `references/pose-guide-eight.png`: authoritative geometry input, 4 columns x 2 rows.
- `references/guide-*.png`: individual guides, 768 x 768.
- `references/sword-attached-mannequin.glb`: shared skinned model with dao and both clips.
- `authoring/sword-attachment.json`: hand-local grip transform and sword dimensions.
- `references/style-reference-sheet.png`: actual supplied secondary style input, showing
  the existing top-down sword/bow disciples, Rifleman, and tank hull.
- `references/style-reference-manifest.json`: historical source paths, crops, and hashes.
- `references/kinemiq/README.txt`: upstream license/provenance, CC0.
- `prompts/eight-view-candidate.txt`: exact prompt supplied to the built-in tool.
- `provenance.json`: tool/settings/reference roles/source hashes.
- `review/eight-view-review.png`: labeled large review on a dark background.
- `review/small-scale-review.png`: 25% raw-source preview, not an in-game calibration.
- `review/index.html`: local static comparison viewer; no server or runtime binding needed.

The references' historical top-down and oblique cameras are style-only. Their camera
angles do not replace the mannequin's explicitly defined 55-degree view.

## Reproduce and checks

Install the normal repository Node dependencies, plus Three.js at an external temporary
location. The guide builder reads `RTS_THREE_MODULE_ROOT` (default:
`/tmp/cultivator-human-mannequins/tools/node_modules/three`). It uses local headless Chrome
and a task-only HTTP listener, both closed on exit.

```sh
node client/assets/rigs/sword-disciple-eight-candidate-v1/authoring/build-guides.mjs
python client/assets/rigs/sword-disciple-eight-candidate-v1/authoring/build-review.py
```

The guide build checks nonempty content and padding for all eight cells. Review checks
verify eight generated cells, actual alpha, significant-alpha padding, a 66-joint skin,
anatomical right-hand sword parentage, and both animation clips in the exported GLB.
Alpha 8 is only a bounds-detection threshold; source alpha and soft edges are unmodified.

## Remaining review scope

The initial sheet is for appearance review. It has not been registered to stable body
landmarks, split into team materials, packed for runtime, or shown as integrated gameplay.
The raw generation has faint low-alpha gutter speckle; cleanup remains before runtime use.
The 25% preview is a style/readability check, not a claim of calibrated game-world scale.
No appearance approval is inferred from generation, technical checks, or agent inspection.

## Local in-game review

`authoring/pack-game-preview.mjs` uses the existing infantry material mask, splits fixed/paint
layers before resampling, and applies one shared 0.27 source scale with premultiplied
area downsampling into 128px cells. Runtime uses nearest-neighbor sampling, team
recoloring, and the production brightness/saturation target of 90/90.
The world scale is 0.5, matching the experimental Rifleman strip convention.

The stationary frames use sole contact anchors. Running frames use manually identified
pelvis/sash landmarks plus the shared posed model's pelvis-to-ground projection; raised
boots do not redefine the ground anchor. This is an initial review registration.

The local profile overrides only Sword Disciples and uses a Wind Adept entity to display
the unchanged original Sword Disciple strip for comparison. The Bow Disciple and
Rifleman use their existing art. All four actors are friendly.

`authoring/capture-game-preview.mjs` opens the authoritative Lab, places four comparison
actors, moves the candidate NE/SE/SW/NW across tile-center destinations, checks that
each movement starts and reaches its destination, and records four 3-second fixed-step
clips with the real Pixi renderer. It then concatenates and exports a WebM through
Interact's media commands and shuts down the owned game server/browser.

The video deliberately holds one running pose per direction; it is not a completed
run cycle. The original eight generated sprites remain unchanged. `review/game-capture.json`
records the actual capture IDs, inspections, finishing metadata and published result.
