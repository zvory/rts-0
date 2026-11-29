# Machine gunner: shoulder carry NE/SW — candidates

User selected idle C (shoulder carry), then requested NE/SW idle, running and prone firing generations. This pilot now contains 48 frames: four idle, eight running, eight prone firing and four intermediate getting-down poses for each heading. The character retains the reviewed broad human model, Pickelhaube, crossed cartridge belts and MG42. All fresh sprite artwork awaits user review.

Primary references are actual posed skinned model renders: orthographic camera 55° above ground, 35° from vertical, 170 pixels/metre in 512px guide cells. Existing merged MG sprites supply character identity; the approved strongest cartoon Rifleman sheets supply surface style. Exact prompts, ordered images, raw output hashes and the corrected SW prone background-extraction pass are retained. The rejected SW sheet had a baked checkerboard/halo and is retained only under `sources/rejected`.

Canonical geometry and pose rotations are under `references`. The running cycle retargets the existing fixed-length run, preserving the selected right-shoulder carry and adding a free left-arm swing. The prone pose rotates around the abdomen; the gun/bipod remain stable while the upper body reacts. No baked muzzle flash. Runtime uses the game's native MG flash only when the authoritative weapon is deployed.

Body sizes now use `references/body-landmarks.json`: named left/right helmet material landmarks are matched to the posed mesh at one shared model scale measured from the accepted standing idle. The cap search has one explicit receiver-overlap annotation in `landmark-overrides.json`. Running is reduced about 16–18%, prone about 19–22%; deployment intermediates use the same calibration. Each complete heading/action retains one uniform scale. Standing idle pixels are unchanged. Elbow and heel model landmarks are retained for inspection; hidden source joints are not guessed. This is a size check, not approval of the drawing’s anatomy.

Processing preserves opaque magenta cloth and natural material colors. Fixed/team-paint layers split before one premultiplied area downsample. The first pilot used helmet-spike/sole and cloth-height measurements; the new named helmet-width calibration supersedes those action sizes. Running registration stabilizes the helmet horizontally and uses a small dip relative to idle. Prone cloth registration preserves the model's abdominal ground anchor. Padding changes do not move the game origin.

Actual model geometry supplies 13 fitted shadow volumes per frame, physically low in prone. Native foot oval is suppressed. The candidate Lab profile `mg-human-ne-sw` changes no normal/live unit art. Setup uses the standing endpoint, four new lowering intermediates and the existing prone endpoint. Recovery runs that same sequence in reverse, using the native setup timer. No firing is shown before deployment completes.

Rebuild:

```sh
node scripts/art/build-machine-gunner-ne-sw-poses.mjs
node scripts/art/render-machine-gunner-ne-sw-guides.mjs
# Built-in image generation: retained prompts/inputs; not repeated by these scripts.
node scripts/art/measure-machine-gunner-landmarks.mjs
node scripts/art/pack-machine-gunner-ne-sw.mjs
node scripts/art/build-machine-gunner-deploy-poses.mjs
node scripts/art/render-machine-gunner-ne-sw-guides.mjs --deploy
node scripts/art/pack-machine-gunner-deploy.mjs
node scripts/art/build-machine-gunner-ne-sw-shadows.mjs
node scripts/art/pack-machine-gunner-deploy.mjs
node tests/machine_gunner_human_contracts.mjs
node --experimental-strip-types scripts/art/capture-machine-gunner-sized.mjs
node --experimental-strip-types scripts/art/finish-machine-gunner-sized.mjs
```

Three.js authoring location can be set with `RTS_THREE_MODULE_ROOT`. Preview capture uses Interact normal authoritative orders and closes its private server/browser afterward. All raw generations and source model inputs remain separate from downsampled runtime assets.

Transition provenance is in `prompts/deploy-ne.json` and `prompts/deploy-sw.json`; source sheets and posed GLBs remain alongside the first pilot. `deploy-preview.json` supersedes the earlier pose-switch recording. Both camera directions remain candidates awaiting user appearance review.

`landmark-preview.json` supersedes both earlier recordings with the reduced running/prone sizes. The accepted idle row remains pixel-identical; body fitting does not stretch individual limbs or fabricate invisible joints.
