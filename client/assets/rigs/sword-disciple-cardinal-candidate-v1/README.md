# Sword Disciple — approved eight-heading idle and held running poses

Eight new candidate sprites: idle and one running pose in N, E, S, W. The approved
diagonal idle/run family is retained exactly and used only as context in the eight-heading
review atlas. The user approved the cardinal art and fixed-anchor turntable. `approval.json` records
the exact scope and hashes. Experimental Graphics now selects this combined family.
Original candidate names and generation provenance are retained as historical evidence.

## Inputs and generation

`authoring/build-guides.mjs` reuses the rigged KinemIQ mannequin and its right-hand dao.
The idle pose is the user-selected Sword lowered model pose; the running phase is the
same 0.15s clip sample used for the reviewed diagonals. The camera is fixed orthographic
55 degrees above horizontal ground / 35 degrees from vertical, with one physical scale.
Only the model rotates. The guide sheet is N E S W, idle above running.

The built-in ImageGen call used, in priority order:

1. `references/cardinal-eight-guide.png` — authoritative poses, camera and headings.
2. The approved diagonal lowered-idle sheet — character/costume/style reference.
3. The earlier eight-view sheet — approved running design, not its rejected idle poses.
4. The original sword/bow disciple, Rifleman and tank style board.

The untouched output is `sources/cardinal-eight.png`; eight adjacent files are raw cell
crops. Exact prompt and settings/hashes are preserved in `prompts/cardinal-eight.txt`
and `provenance.json`. No model identifier is invented when the tool does not expose one.

## Packing and review

New cardinal cells use one shared 0.225 scale, selected against the shared adult body
span and approved infantry presentation, not individual blade-inclusive bounding boxes.
Standing soles establish stationary ground anchors. Running anchors use manually
identified pelvis landmarks plus the posed model's pelvis-to-ground projection.
Materials are split at source resolution and reduced together with premultiplied area
sampling. Runtime uses nearest filtering, normal team colors, 90/90 brightness/saturation
and the previously reviewed 0.5 world scale.

The combined 1024x256 atlas has eight 128px columns, two rows:

- N, NE, E, SE, S, SW, W, NW.
- First row idle; second row the held running poses.

Every approved diagonal cell in fixed, paint and neutral layers is checked for exact
pixel equality. Origins and bounds are copied unchanged. The generated cardinal cells subsequently received explicit user approval.

`review/cardinal-contact-sheet.png` displays only the new N/E/S/W cells enlarged uniformly
with nearest filtering. `review/blue-runtime-atlas.png` contains all sixteen review cells.

## Optional local-only stationary review turntable

The local-only `sword-disciple-eight-turntable` visual profile supplies a review sequence
to the renderer. It is not a gameplay rule and is not part of the integration sub-agent's
PR. One entity remains at world (2000,1904) while the visible artwork cycles in place.

- Eight idle views, 500ms each (four seconds).
- Eight held run-pose views, 500ms each (four seconds).
- Same heading order for both passes: N, NE, E, SE, S, SW, W, NW.
- Fixed 55-degree game camera, framing scale 4, 960x672 CSS viewport, DPR1.
- Capture is 30fps: exactly 15 frames per pose. This was checked across all 240 frames.

`authoring/capture-turntable.mjs` uses actual Interact/Pixi fixed captures, combines the
two four-second passes with Interact's media tools, and publishes a WebM. It verifies
that the authoritative entity's world position did not change. The result is eight
seconds, VP9, 960x720 including the media headings. All owned game/browser processes
are shut down on completion. The motion is a single run pose per direction, not an
authored full stride cycle. `review/turntable-capture.json` contains capture evidence.

## Rebuild

```sh
node client/assets/rigs/sword-disciple-cardinal-candidate-v1/authoring/build-guides.mjs
node client/assets/rigs/sword-disciple-cardinal-candidate-v1/authoring/pack-game-preview.mjs
node client/assets/rigs/sword-disciple-cardinal-candidate-v1/authoring/build-review.mjs
python client/assets/rigs/sword-disciple-cardinal-candidate-v1/authoring/compose-review.py

# Optional historical review only: requires the unshipped review hook/profile.
# node client/assets/rigs/sword-disciple-cardinal-candidate-v1/authoring/capture-turntable.mjs
```

The previous artifact folders, local review hook/profile, normal repository Node dependencies,
headless Chrome, and the existing temporary Three.js installation are required. Their source
model/motion is CC0, as documented in the earlier mannequin provenance.

Production verification uses profile-free Interact Lab scenes with Experimental Graphics
enabled; it never needs the stationary review hook. The checked-in capture helper is
historical optional authoring evidence, not a command that works in a clean production checkout.
