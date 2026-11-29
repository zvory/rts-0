# Machine gunner: shoulder carry NE/SW — candidates

The pilot contains 48 frames: four idle, eight running, eight prone firing and four intermediate getting-down poses for each heading. All fresh artwork remains a candidate for user appearance review. The isolated Lab profile `mg-human-ne-sw` changes no normal/live MG artwork.

The canonical fixed-length human model supplies the primary pose and camera reference: 55° above ground (35° from vertical), 170 pixels/metre in 512px guide cells. It retains the Pickelhaube, crossed cartridge belts, MG42 and selected C shoulder carry. New source sheets edit the posed guide in place, using southwest standing artwork as the surface/style reference. Exact prompts, ordered inputs and SHA256 hashes are retained. Superseded attempts are archived under `sources/rejected`, `prompts/rejected` and `references/rejected`.

## Body landmark fit

Southwest standing idle remains pixel- and origin-identical. Its visible anatomical annotations establish one actor scale: 0.4759684857 guide-to-atlas, or 40.4573 world pixels/metre. Northeast idle and all running, lowering and prone frames are fitted to that same actor.

The tool projects the model's helmet spike, elbows, shoulders and boot tips, then matches distinct visible outline patches in the generated drawing. Hidden or indistinct points are omitted. Whole-image bounds only locate search windows; they never set final size. Each frame fits multiple actual source points using uniform scale and translation together. It does not rotate the drawing or stretch individual limbs. Actual points, target positions, errors and omissions are saved in `references/body-landmarks.json`.

Every fitted frame currently has at least five visible landmarks. Maximum weighted error is 1.51 world pixels; maximum per-frame median head-to-foot span discrepancy is 4.71% (individual boot spans reach 9.12%). The final lowering-to-prone span changes are 1.07% northeast and 0.75% southwest. These are mechanical measurements, not appearance approval. Generation fails if fit error exceeds 3.2 atlas pixels, the median body span differs by over 6%, an individual boot span differs by over 10%, or the lowering/prone join differs by over 4%.

The reusable numerical solver is `scripts/art/fit-unit-body-landmarks.mjs`; anatomical outline matching is `scripts/art/match-body-outline-landmarks.mjs`. Contract tests verify that the packed scale and origin equal the fitted transform for every point, preventing a correction from being omitted or applied twice. Earlier helmet-only sizing and all-eight-idle preservation claims are superseded by this method.

## Rendering and preview

Fixed/team-paint layers split before one premultiplied area downsample, preserving opaque magenta cloth and natural materials. Thirteen model-derived shadow volumes follow each frame, with physically low prone shadows and no foot oval. Prone rotates about the abdomen. Setup uses standing, four lowering intermediates and prone; recovery reverses the sequence through the native setup timer. Only deployed units fire, using the native muzzle flash.

`anatomical-preview.json` supersedes previous recordings. It records native authoritative orders: lower and fire, rise and reverse direction while running, then stop. A stationary Rifleman provides a size reference. Playback is slowed to 0.65; gameplay timing is unchanged. Capture closes its private Lab server/browser afterward.

Rebuild from retained sources and posed guides:

```sh
node scripts/art/measure-machine-gunner-landmarks.mjs
node scripts/art/pack-machine-gunner-ne-sw.mjs
node scripts/art/pack-machine-gunner-deploy.mjs
node scripts/art/build-machine-gunner-ne-sw-shadows.mjs
node scripts/art/pack-machine-gunner-deploy.mjs
node tests/body_landmark_fitting.mjs
node tests/machine_gunner_human_contracts.mjs
node --experimental-strip-types scripts/art/capture-machine-gunner-anatomical.mjs
```

Pose-guide authoring uses `build-machine-gunner-ne-sw-poses.mjs`, `build-machine-gunner-deploy-poses.mjs` and `render-machine-gunner-ne-sw-guides.mjs` (with `--deploy` for lowering). Re-rendering guides does not regenerate art. Three.js can be located with `RTS_THREE_MODULE_ROOT`.
