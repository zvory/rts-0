# Sword Disciple four-frame running candidate review

User selected model snapshots 3,5,8,10 (0.150,0.300,0.525,0.675 seconds). Snapshots 6 and 12 are excluded. The user subsequently approved all 32 views in the moving preview and requested integration. Source-family approval.json files preserve exact approved hashes; generation records remain historical evidence.

The actual-game preview holds a single unit at a fixed position and camera. For each of N NE E SE S SW W NW it repeats run 3→5→8→10 three times, 200ms per frame, then holds the approved relaxed idle in that same direction for 600ms before turning. Full compass pass is 24 seconds; the finished WebM concatenates three full passes, 72 seconds. The video includes repeated animation in the encoded file rather than relying on a video player's loop option.

Optional local-only historical review: rebuild calibrated intermediate atlases using authoring/calibrate.mjs and each source family's pack-game-preview.mjs. Run authoring/combine.mjs 3 5 8 10 and authoring/capture.mjs. Geometry/scale annotations, source prompts, references and raw outputs remain in source-family directories. review/sequence.json records exact timing/order and review/capture.json records actual Interact outputs and stationary entity evidence. Sources are preserved, no prior approved art overwritten. Metadata review sequence/profile and local runtime hook are temporary authoring facilities and must not ship.

## Exact successful prompts

- [Frame 3 prompt](../sword-disciple-run-frame-3-candidate-v1/prompts/run-eight.txt) and [raw candidate sheet](../sword-disciple-run-frame-3-candidate-v1/sources/run-eight.png)
- [Frame 5 prompt](../sword-disciple-run-frame-5-candidate-v1/prompts/run-eight.txt) and [raw candidate sheet](../sword-disciple-run-frame-5-candidate-v1/sources/run-eight.png)
- [Frame 8 prompt](../sword-disciple-run-frame-8-candidate-v1/prompts/run-eight.txt) and [raw candidate sheet](../sword-disciple-run-frame-8-candidate-v1/sources/run-eight.png)
- [Frame 10 prompt](../sword-disciple-run-frame-10-candidate-v1/prompts/run-eight.txt) and [raw candidate sheet](../sword-disciple-run-frame-10-candidate-v1/sources/run-eight.png)

## Moving preview

The later moving review uses authoring/build-moving.mjs to reorder the exact same 32 candidate run cells into the ordinary direction-major animation layout: eight idle cells, then four phases per direction. It removes all forced-frame review fields and uses the normal movement/facing selector at 5 animation frames per second. No artwork is regenerated or changed.

Authoring/capture-moving.mjs issues normal server-authoritative move commands around an eight-leg route on grass, with fixed camera. Every leg is inspected before movement, during movement, and after arrival, with at least 120 world pixels of actual translation required. Tile-centre destinations avoid navigation snapping. 3.3 seconds per captured leg leaves a settled idle pause before the next order. The eight legs are concatenated and the complete route repeated three times in the WebM. Reproduction evidence: review/moving-capture.json. Original stationary-turntable evidence remains unchanged.

## Production integration

The combined production atlas is ../sword-disciple-motion-v1. It uses ordinary movement
selection and never installs the stationary review hook or visual profiles. Historical
capture helpers require those unshipped authoring facilities and are not clean-checkout
production verification commands. Production captures use profile-free Interact.
