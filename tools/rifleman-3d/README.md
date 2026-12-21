# Rifleman 3D study

Opt-in Lab model. The portable GLB lives in [the experiment assets](../../client/assets/experiments/rifleman-live-3d/rifleman-animated.glb). It uses animated rigid groups and solid materials. The coat changes shape at the transition. The authored shoot clip raises the rifle, pulses the MuzzleFire child at the barrel at 350 ms, then recoils and settles with both feet planted. The viewer uses magenta base colors. The Lab applies the owner color only to materials with teamPaint extras and scales their display brightness to match the directional sprite.

From this worktree run `(cd tools/rifleman-3d && npm ci && node build.mjs && node check.mjs)` then `node tools/rifleman-3d/views.mjs`. The source motions are the idle embedded in KinemIQ_Mannequin.glb and Run_jog_forwards.glb under client/assets/rigs/bow-disciple-full16-candidate-v1/references. See [KinemIQ CC0 pack notes](../../client/assets/rigs/sword-disciple-eight-candidate-v1/references/kinemiq/README.txt). KinemIQ / Quaternius motion was sampled at 30 Hz, horizontal travel removed from the jog, and the upper body adapted to a two-handed carry. The original model geometry, clothing, and wooden rifle are built in build.mjs.

The Lab path adapts zvorygin/rifleman-live-3d at 4299766e9. Orthographic elevation is 55 degrees, with a 384-square render target, 90 texels per metre, 23.5 world pixels per metre, and nearest sampling. Each unit uses its game facing and a slightly different clip phase. The engine still supplies its usual approximate directional shadows. This small-scene prototype has no performance claim.

An occupied trench uses the shared 85% scale and the shouldered pose at the end of the firing clip. A horizontal plane 1.21 model units above the feet clips the buried mesh and anchors the visible body at the trench center. The lower body darkens at the cut, and the exposed mesh draws over the rim so the barrel stays visible as the unit turns. Leaving the trench restores the open-ground placement and shading.

Open `/lab?rtsExperimentalGraphics=1&rtsRifleman3d=1` to see the model. In Interact, set `RTS_INTERACT_EXPERIMENTAL_GRAPHICS=1` and `RTS_INTERACT_RIFLEMAN_3D=1` before opening a fresh Lab session. Regular matches and Lab sessions without this flag continue to use sprites. The experiment includes the Three.js r187 runtime and its MIT license in the asset directory.

The same opt-in draws Panzerfaust troops using the animated rifleman body and the
[launcher and camouflage kit](../../client/src/renderer/panzerfaust_model.js).
The standing sprite comparison uses helmet to sole, excluding the slung warhead.
The rifleman calibration includes its 1.15 sprite multiplier. Removing that boost
puts the Panzerfaust at about 20.43 world pixels per metre throughout the run,
windup, launch and return to rifle fire. The projected muzzle uses the same scale.
The existing directional sprites still supply trench poses and shadow silhouettes.
