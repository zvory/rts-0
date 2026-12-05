# Approved industrial building sprites

The user selected Vehicle Works A1, Gun Works A1 and Engineering Complex A1 on
2026-12-04. `approval.json` preserves that decision. Only these three candidates
are routed into production; gameplay footprints remain three by three tiles.

Each candidate preserves its original transparent image and exact generation
prompt. `generation.json` records tool arguments, hashes and ordered references.
References include the editable model guide and existing game style assets.
Generated machinery interprets the model guide; it is not an exact unit mesh.

Run `node scripts/art/industrial-buildings-pipeline.mjs` to reproduce the atlases,
or append `--check` for byte-exact verification. Fixed materials and neutral team
paint occupy separate 1024-square frames at four pixels per world pixel. The
packing manifest records the approved model registration and height anchors.
The runtime adds shared procedural soil with no copied terrain or tire tracks.

The user subsequently selected the balanced-workshop revision in `gun-balanced-v1`.
It replaces Gun Works A1 at runtime with larger presses, a lathe and visible tooling.
The original A1 source and historical approval remain preserved. The revision includes
its exact prompt, ordered input copies, editable model and explicit user selection.
