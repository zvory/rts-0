# Final four Sword Disciple bearings — candidates

Forty new sprites: SSE, WSW, WNW, NNW, each with relaxed idle, combat-ready, run3/5/8/10 and sword3/4/5/6. These are local candidates for user appearance review. They are not included in the approved12-bearing integration PR2174.

Exact prompts, reference hashes, generator invocation settings and unmodified raw alpha outputs are retained in `provenance.json`. Primary references are ten matching posed model renders with the dao attached under hand_r. Secondary sheets pair the corresponding original approved adjacent poses: SE/S, SW/W, W/NW and NW/N. The original Sword/Bow Disciple, Rifleman and Tank style sheet is also supplied.

## Measurement and registration

Named body spans use crown and shoe sole, not weapon bounds. Source annotations localize the head; a largest connected hair component rejects isolated fringe. Large shoe components supply a seed, and a localized connected opaque footprint recovers the shoe outline. Ambiguous overlaps use explicit anatomical rectangles with reasons: source SSE idle, source WSW attack6 and original W attack6. The last one has a sword grip below both boots, so a global brown-pixel maximum is not an anatomical foot point.

The shared model's span comes from head-weighted and foot-weighted skinned mesh vertices, excluding equipment and raised arms. For each phase, normalize both adjacent sprites by their corresponding model spans, interpolate those two scales at the intermediate bearing, and apply the result to the new model span. Uniformly rescale the complete source pose; do not fit individual limbs or a weapon outline.

Inspect both `review/named-body-overlays-*.png` files. `authoring/verify-packed.mjs` independently checks decoded packed sprites within the localized anatomical regions; it uses a connected hair component as well, so single dark sword-edge pixels cannot redefine the crown after downsampling. All40 current residuals are within2 native atlas pixels, max1.36px. Numerical checks do not establish visual approval.

Pelvis landmarks carry the shared model's ground registration. Packing preserves the exact80 original material cells and their world offsets. `authoring/crop-padding.mjs` removes only32px empty horizontal padding: rectangular160×192 cells make a1920×1920 atlas with12stored headings×10states. No visible alpha may be discarded, and every copied layer byte is verified. World scale, vertical padding and contact geometry remain intact.

Stored headings: N, NE, E, SE, SSE, S, SW, WSW, W, WNW, NW, NNW. Pose rows: idle, ready, run3, run5, run8, run10, attack3, attack4, attack5, attack6. The earlier approved NNE/ENE/ESE/SSW views are integrated separately; this review atlas contains only the four current trial bearings and original8 neighbors.

Rebuild: calibrate.mjs → pack.mjs → crop-padding.mjs → verify-packed.mjs → build-review.mjs → build-contact.mjs. Source crop boundaries are explicit in source-crops.mjs. All scripts are in authoring/.

## Game review

`capture.mjs` records SE→SSE→S, SW→WSW→W, W→WNW→NW and NW→NNW→N, through all four states with one selected unit at a fixed world anchor and camera. Run and sword phases repeat twice, followed by a0.4s hold before turning. The whole four-bearing comparison repeats twice in the finished134.4s WebM. Local forced-timeline/profile hooks are authoring-only and must not ship. The private task daemon closes after capture.

Final review WebM: http://olympus.tail6943f.ts.net:8091/p/tROgJ5lKbPo5kJZdlVEAR_Zj/video.webm (134.4s,30fps,960×768, two full passes). Final contact sheet: `review/final-four-contact-sheet.png`. Source overlays, body residuals, rejected measurement examples and capture metadata are retained. Task Lab server/browser daemon closed.
