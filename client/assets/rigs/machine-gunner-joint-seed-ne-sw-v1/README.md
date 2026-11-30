# Canonical joint NE/SW MG seed

Original NE/SW source approved by the user, retained unchanged as the canonical generation reference for all further headings. The eight-direction promotion is recorded in the sibling `machine-gunner-joint-eight-v1` asset.

Built-in image generation created the eight-cell seed in one request: idle NE/SW, running NE/SW, prone firing NE/SW, both-knees-down NE/SW. Subsequent running and lowering sheets both retain the exact seed plus original character/style inputs and both directions together. The first running attempt repeated the extended-leg pose too much and is retained under `sources/rejected` with its prompt. Exact prompts, ordered inputs, raw output paths and hashes are under `prompts`.

The actual posed model guides use 55 degrees above ground / 35 from vertical, 640px cells at 170px/metre, and wider framing to retain complete weapons and bipods. Camera and model scale stay fixed.

One shared scale is measured from the full helmet-spike-to-sole span of the seed's two standing characters against the previous standing reference. That single scale applies to all cells and all sheets (whole-canvas resolution compensation only). Registration translates the sprites to the model anchors; it does not stretch, rotate or independently resize any state/direction. No tiny feature widths or lengths are sizing rulers.

The native Lab preview uses all eight seed drawings. Idle and prone retain one seed pose each per heading; firing uses the native muzzle flash, not fabricated recoil drawings. Running has four distinct drawings per direction held over eight runtime cells; lowering has four intermediates per direction. The seed's running contact and both-knees poses remain in the native sequence. Twenty unique source cells occupy 48 runtime slots. Shadows follow the posed model with a physically low prone body. This paragraph describes the original isolated prototype. The sibling eight-direction atlas is now the experimental ground MG runtime.

Reproduction of the current runtime uses the sibling eight-direction packer and its README. This retained 48-slot atlas is an immutable source snapshot used to verify original NE/SW pixel parity, rather than the active runtime strip.

Exact generation records: [seed](prompts/seed.json), [running](prompts/run.json), [lowering](prompts/deploy.json). Raw source sheets: [seed](sources/seed.png), [running](sources/run.png), [lowering](sources/deploy.png).
