# Sword Disciple simplified model shadows

Baked from `../sword-disciple-eight-candidate-v1/references/sword-attached-mannequin.glb`, with the same authored lowered idle, sword-ready clip, run samples 3/5/8/10, and attack samples 3/4/5/6 used for sprite guides. The dao remains rigidly attached to `hand_r`.

`authoring/build-shadows.mjs` reproduces `model-shadow-poses.json` and the runtime module's embedded pose geometry using Three.js and headless Chrome. Resolve Three.js from the Node dependencies, or set `RTS_ART_THREE_DIR` to an installed Three.js package directory when reproducing. The matching clips and their license notice are retained in `references/`.

The fixed conversion is 28 world pixels per model metre. Proxy endpoints follow the posed skeleton; conservative radii collapse the torso, head and limb thickness into eleven oriented rectangular prisms, including one long dao prism. The dao span uses its source geometry's local longitudinal bounds. Geometry is stored in forward/right/height coordinates. No full mesh, skinning, animation mixer, CPU pose solve, per-foot ellipses or new draw call is used at runtime. The existing instanced GPU shadow pass consumes eleven parts (396 input vertices) per visible disciple and uses the selected sprite's snapped heading and pose clock.

The user approved this exact coarse proxy in the playable Lab on December 5, 2026. Sprite pixels, their world scale and registration are unchanged.
