# Rifleman 3D study

Opt-in Lab model. The portable GLB lives in [the experiment assets](../../client/assets/experiments/rifleman-live-3d/rifleman-animated.glb). It uses animated rigid groups and solid materials. The coat changes shape at the transition. The authored shoot clip raises the rifle, pulses the MuzzleFire child at the barrel at 350 ms, then recoils and settles with both feet planted. The viewer uses magenta base colors. The Lab applies the owner color only to materials with teamPaint extras and scales their display brightness to match the directional sprite.

From this worktree run `(cd tools/rifleman-3d && npm ci && node build.mjs && node check.mjs)` then `node tools/rifleman-3d/views.mjs`. The source motions are the idle embedded in KinemIQ_Mannequin.glb and Run_jog_forwards.glb under client/assets/rigs/bow-disciple-full16-candidate-v1/references. See [KinemIQ CC0 pack notes](../../client/assets/rigs/sword-disciple-eight-candidate-v1/references/kinemiq/README.txt). KinemIQ / Quaternius motion was sampled at 30 Hz, horizontal travel removed from the jog, and the upper body adapted to a two-handed carry. The original model geometry, clothing, and wooden rifle are built in build.mjs.

The Lab path adapts zvorygin/rifleman-live-3d at 4299766e9. The 55° orthographic camera covers the same area at 23.5 world pixels per metre. The model renders into a 96×96 viewport (22.5 texels per metre). Nearest-neighbor enlargement to the 384×384 Pixi frame gives each sample a 4×4 block while preserving the ground anchor and muzzle projection. Each unit uses its game facing and a slightly different clip phase. The terrain shadow pass projects the animated mesh from the same pose. This small-scene prototype has no performance claim.

An occupied trench uses the shared 85% scale and the shouldered pose at the end of the firing clip. A horizontal plane 1.21 model units above the feet clips the buried mesh and anchors the visible body at the trench center. The lower body darkens at the cut, and the exposed mesh draws over the rim so the barrel stays visible as the unit turns. Leaving the trench restores the open-ground placement and shading.

Open `/lab?rtsExperimentalGraphics=1&rtsRifleman3d=1` to see the model. In Interact, set `RTS_INTERACT_EXPERIMENTAL_GRAPHICS=1` and `RTS_INTERACT_RIFLEMAN_3D=1` before opening a fresh Lab session. Regular matches and Lab sessions without this flag continue to use sprites. The experiment includes the Three.js r187 runtime and its MIT license in the asset directory.

The same opt-in draws Panzerfaust troops using the animated rifleman body and the
[launcher and camouflage kit](../../client/src/renderer/panzerfaust_model.js).
The standing sprite comparison uses helmet to sole, excluding the slung warhead.
The rifleman calibration includes its 1.15 sprite multiplier. Removing that boost
puts the Panzerfaust at about 20.43 world pixels per metre throughout the run,
windup, launch and return to rifle fire. The projected muzzle uses the same scale.
The launcher kit follows the same trench clipping as the Rifleman.

## Standing machine gunner candidate

The same opt-in Lab flags also render the [machine gunner](../../client/assets/experiments/rifleman-live-3d/machine-gunner-animated.glb) in the open. Rebuild and verify from the repository root with `(cd tools/rifleman-3d && npm ci && node build.mjs --gunner && node check-gunner.mjs)`. The [earlier human model](../../client/assets/rigs/machine-gunner-human-v1/README.md) supplied the proportions, equipment and uniform reference. The geometry in gunner.mjs adapts that design to the animated rifleman rig and adds a folding tripod and cradle. The gunner is 6% taller with a wider chest and heavier arms.

Setup and pack-up sample the same one-second clip in opposite directions. The operator changes from a two-handed carry to the cradle handles. The shoot clip uses the weapon recoil phase to slide half the exposed barrel length into the receiver and return it. The cradle rocks slightly with the hands, followed by a smaller shoulder movement. Shoes and tripod pads stay planted. The checks sample grip registration, elbow angles, mounted recoil travel and the planted feet and pads. The tripod and operator cast shadows from their visible meshes. In trenches the gunner holds the weapon directly. The trench clip starts in the ready pose and samples recoil during a burst with the cradle and legs collapsed.
