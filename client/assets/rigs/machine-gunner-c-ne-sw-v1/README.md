# Machine gunner: shoulder carry NE/SW — candidates

User selected idle C (shoulder carry), then requested NE/SW idle, running and prone firing generations. This pilot now contains 48 frames: four idle, eight running, eight prone firing and four intermediate getting-down poses for each heading. The character retains the reviewed broad human model, Pickelhaube, crossed cartridge belts and MG42. All fresh sprite artwork awaits user review.

Primary references are actual posed skinned model renders: orthographic camera 55° above ground, 35° from vertical, 170 pixels/metre in 512px guide cells. Existing merged MG sprites supply character identity; the approved strongest cartoon Rifleman sheets supply surface style. Exact prompts, ordered images, raw output hashes and the corrected SW prone background-extraction pass are retained. The rejected SW sheet had a baked checkerboard/halo and is retained only under `sources/rejected`.

Canonical geometry and pose rotations are under `references`. The running cycle retargets the existing fixed-length run, preserving the selected right-shoulder carry and adding a free left-arm swing. The prone pose rotates around the abdomen; the gun/bipod remain stable while the upper body reacts. No baked muzzle flash. Runtime uses the game's native MG flash only when the authoritative weapon is deployed.

Processing preserves opaque magenta cloth and natural material colors. Fixed/team-paint layers split before one premultiplied area downsample. One scale per heading/action: standing/running use helmet spike and soles against the model, avoiding the overhead gun as a size reference; prone uses the guide's cloth region. Running registration stabilizes the helmet horizontally and uses a small dip relative to idle. Prone cloth registration preserves the model's abdominal ground anchor. Padding changes do not move the game origin.

Actual model geometry supplies 13 fitted shadow volumes per frame, physically low in prone. Native foot oval is suppressed. The candidate Lab profile `mg-human-ne-sw` changes no normal/live unit art. Setup uses the standing endpoint, four new lowering intermediates and the existing prone endpoint. Recovery runs that same sequence in reverse, using the native setup timer. No firing is shown before deployment completes.

Rebuild:

```sh
node scripts/art/build-machine-gunner-ne-sw-poses.mjs
node scripts/art/render-machine-gunner-ne-sw-guides.mjs
# Built-in image generation: retained prompts/inputs; not repeated by these scripts.
node scripts/art/pack-machine-gunner-ne-sw.mjs
node scripts/art/build-machine-gunner-deploy-poses.mjs
node scripts/art/render-machine-gunner-ne-sw-guides.mjs --deploy
node scripts/art/pack-machine-gunner-deploy.mjs
node scripts/art/build-machine-gunner-ne-sw-shadows.mjs
node scripts/art/pack-machine-gunner-deploy.mjs
node tests/machine_gunner_human_contracts.mjs
node --experimental-strip-types scripts/art/capture-machine-gunner-deploy.mjs
node --experimental-strip-types scripts/art/finish-machine-gunner-deploy.mjs
```

Three.js authoring location can be set with `RTS_THREE_MODULE_ROOT`. Preview capture uses Interact normal authoritative orders and closes its private server/browser afterward. All raw generations and source model inputs remain separate from downsampled runtime assets.

Transition provenance is in `prompts/deploy-ne.json` and `prompts/deploy-sw.json`; source sheets and posed GLBs remain alongside the first pilot. `deploy-preview.json` supersedes the earlier pose-switch recording. Both camera directions remain candidates awaiting user appearance review.
