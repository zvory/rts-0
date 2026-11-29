# Rifleman: remaining eight headings — candidates

Generated from the actual animated human model using user-selected idle C and the approved strongest cartoon NE/SE style. These 160 frames are isolated in the `rifleman-intermediate-playtest` Lab profile; they are not approved for live rendering.

Camera: orthographic, 55 degrees above horizontal ground (35 degrees from vertical).

Atlas order starts at SSW, world bearing 5π/8, then advances clockwise in screen/world coordinates in π/4 increments: SSW, WSW, WNW, NNW, NNE, ENE, ESE, SSE. They fill the odd slots of the eventual 16-direction set.

Each heading has four idle, eight run and eight firing cells. Model sample indices and ordered guide hashes are in references/guide-manifest.json. Exact image-generation prompts, ordered inputs and raw output hashes are in prompts/.

Processing preserves true alpha, removes extreme red edge contamination while preserving dark magenta cloth, splits team paint before one premultiplied area downsample, and uses one uniform scale per heading/action. Idle and firing use the lowest sole against the model ground origin, avoiding alternating near/far foot detections. Running aligns a stable crown to the idle height with a small running dip; source stride motion is retained. Frame origins compensate texture padding.

Model-derived occluders follow each actual pose and share a conservative fit per action/heading. The old circular shadow is suppressed. Muzzle flashes use the native game effect and per-frame weapon coordinates.

Rebuild: `node scripts/art/pack-rifleman-intermediate.mjs && node scripts/art/build-rifleman-intermediate-shadows.mjs && node scripts/art/pack-rifleman-intermediate.mjs`. Capture: `node scripts/art/capture-rifleman-intermediate-actions.mjs`, then `node scripts/art/finish-rifleman-intermediate-actions.mjs`.

The retained animated GLB and its viewer/clip inputs live in references/authoring/. The guide renderer uses Three.js from `RTS_THREE_MODULE_ROOT` (default `/tmp/rts-human-model-tools/node_modules/three`). After finishing the WebM, `node scripts/art/serve-rifleman-review.mjs` opens the bounded one-hour playback page on port 8773; its recorded expiry is never extended on restart.
