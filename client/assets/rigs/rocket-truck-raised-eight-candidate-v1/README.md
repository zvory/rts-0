# Approved Rocket Truck eight-view sources

The user approved the empty raised-rack truck and separate rocket source sheets on 2026-12-03. `approval.json` records the accepted source hashes. These historical `candidate-v1` paths are retained so the exact generation provenance remains reproducible.

Both source sheets use N, NE, E, SE / S, SW, W, NW at the fixed 55-degree orthographic game camera. The truck has six wheels and six empty steel rails raised 30 degrees. Magenta marks team paint; glass, rubber and exposed steel remain fixed materials. All actual generation prompts, reference roles/order, source files and hashes are in `provenance.json`. The first rocket output is retained because it was the edit input for the final accepted source. Historical candidate wording in prompts records the original invocation, not current approval.

`node scripts/art/prepare-raised-truck-candidate-review.mjs [--check]` extracts individual transparent sprites, removes disconnected/red generator artifacts, and preserves the connected soft matte without changing source cell positions. Sources remain separate so later loading/firing work need not reconstruct projectiles from a baked truck image.

The approved resized and depth-corrected three-row loaded composition is in the sibling `rocket-truck-raised-eight-candidate-v2/loaded-preview` directory and the `rocket-truck-loaded-thick-preview` Lab visual profile. It is not normal-match artwork.
