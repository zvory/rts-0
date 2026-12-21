# Rifleman 3D study

Local appearance candidate. The portable GLB lives in [the experiment assets](../../client/assets/experiments/rifleman-live-3d/rifleman-animated.glb). It uses animated rigid groups and solid materials. The coat changes shape at the transition. No team recoloring, firing, or production shadow retargeting is included.

From this worktree run `(cd tools/rifleman-3d && npm ci && node build.mjs)` then `node tools/rifleman-3d/views.mjs`. The source motions are the idle embedded in KinemIQ_Mannequin.glb and Run_jog_forwards.glb under client/assets/rigs/bow-disciple-full16-candidate-v1/references. See [KinemIQ CC0 pack notes](../../client/assets/rigs/sword-disciple-eight-candidate-v1/references/kinemiq/README.txt). KinemIQ / Quaternius motion was sampled at 30 Hz, horizontal travel removed from the jog, and the upper body adapted to a two-handed carry. The original model geometry, clothing, and wooden rifle are built in build.mjs.

The Lab path adapts zvorygin/rifleman-live-3d at 4299766e9. Orthographic elevation is 55 degrees, with a 256-square render target, 90 texels per metre, 22 world pixels per metre, and nearest sampling. Each unit uses its game facing and a slightly different clip phase. The engine still supplies its usual approximate directional shadows. This small-scene prototype has no performance claim.

Open `/lab?rtsExperimentalGraphics=1&rtsRifleman3d=1` to see the model. In Interact, set `RTS_INTERACT_EXPERIMENTAL_GRAPHICS=1` and `RTS_INTERACT_RIFLEMAN_3D=1` before opening a fresh Lab session. Regular matches and Lab sessions without this flag continue to use sprites. The experiment includes the Three.js r187 runtime and its MIT license in the asset directory.
