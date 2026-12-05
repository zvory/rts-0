# Sword Disciple lowered idle — candidate v2

The user selected model candidate **1: Sword lowered**, then requested new generations,
a contact sheet, and an in-game review. The user approved the four diagonal idle sprites and the retained running poses after
reviewing same-heading Rifleman comparisons in the actual game renderer. Experimental
Graphics now selects this family; the graphics opt-out retains the original art.
Approval scope and exact source/runtime hashes are recorded in `approval.json`.
Gameplay rules are unchanged. Existing melee attack and occupied-trench art remain in use.

## Reproduction

Run authoring commands from the repository root after `npm ci`. Guide generation also
needs Three.js 0.170.0: install it in ignored tooling storage with
`npm install --prefix target/art-tools three@0.170.0`, or set `RTS_THREE_MODULE_ROOT`
to another installation's `three` package directory. Historical absolute paths in
provenance identify the original generation invocation; retained local sources are
the portable copies. `authoring/pack-game-preview.mjs` recreates the runtime atlas
and metadata using those sources, without needing Three.js or image generation.
The v2 capture scripts now exercise the real Experimental Graphics route without
a Lab visual profile override.

## Inputs and generation

- `authoring/build-guides.mjs` reproduces the selected model pose in NE, SE, SW, NW.
- `references/lowered-idle-guide-four.png` is the primary input, arranged NE SE / SW NW.
- The previous generated eight-view character sheet is the secondary appearance reference.
- The original sword/bow disciple, rifleman and tank style sheet is also retained as an input.
- `prompts/lowered-idle-four.txt` is the exact built-in ImageGen prompt.
- `sources/lowered-idle-four.png` is the untouched output; the four adjacent source files are crops.
- `provenance.json` records input roles, tool settings, cache source and hashes.

The model is upright, near-straight knees, right hand hanging down with the dao, left
hand empty and relaxed. The same rigged pose rotates through the headings. The fixed
orthographic camera is 55 degrees above horizontal ground / 35 degrees from vertical.
The NW blade is largely occluded by the body, as in the 3D guide.

## Game preview

`authoring/pack-game-preview.mjs` splits fixed/paint materials before premultiplied area
sampling. New 640px source cells use one shared idle scale of 0.18; the new sheet's
source resolution differs from v1. Scale is based on the adult body span against the
shared model and infantry presentation, not the blade-inclusive silhouette. No independent
heading size fitting is applied. Stationary soles establish the ground anchor.

All running rows in fixed, paint and neutral layers are copied from v1 and checked for
exact decoded-pixel equality. Their frame origins, visible bounds and world scale are
also retained. The historical review profile `sword-disciple-lowered-idle` was local Lab authoring only;
normal Experimental Graphics now selects the same approved strip without a profile.
Runtime uses the same 128px cells, nearest-neighbor filtering, team paint, production
90/90 brightness/saturation, and 0.5 world scale as the prior review.

`review/contact-sheet.png` shows the actual blue runtime layers enlarged uniformly
with nearest-neighbor filtering: new idle above, unchanged run below, NE SE SW NW.

`authoring/capture-game-preview.mjs` records the actual Pixi game renderer: one running
pose held during movement, then the new waiting pose, in all four directions. Four
friendly comparison units show the original sword, bow and current Rifleman art.
Move starts and tile-center arrival positions are checked. The four 3-second clips
are finished through Interact's media tools, with results in `review/game-capture.json`.
The capture closes its owned browser and game server when complete.

## Rebuild

```sh
node client/assets/rigs/sword-disciple-lowered-idle-candidate-v2/authoring/build-guides.mjs
node client/assets/rigs/sword-disciple-lowered-idle-candidate-v2/authoring/pack-game-preview.mjs
node client/assets/rigs/sword-disciple-lowered-idle-candidate-v2/authoring/build-contact-sheet.mjs
python client/assets/rigs/sword-disciple-lowered-idle-candidate-v2/authoring/compose-contact-sheet.py
node client/assets/rigs/sword-disciple-lowered-idle-candidate-v2/authoring/capture-game-preview.mjs
```

The source models and temporary Three.js module location are the same as the preceding
model-pose review. Headless Chrome and the normal repository Node dependencies are required.
