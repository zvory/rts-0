# Command Car: sixteen-heading review family

The user accepted the resized eight-view family with recessed rectangular headlights A, then requested the remaining eight intermediate views and merge. `approval.json` records that scope and exact fixed/paint/neutral source hashes. New intermediate generations remain candidates: only the user can approve their appearance.

## Runtime and review scope

Experimental graphics uses `COMMAND_ACCEPTED_EIGHT_STRIP`: the eight accepted source cells, unchanged byte for byte, at their reviewed size. Default graphics, gameplay, collision, portraits and minimap art retain their existing routes.
The authoring-only `command-sixteen-review` Lab visual profile selects `COMMAND_SIXTEEN_STRIP`, exposing all sixteen headings for appearance review with normal Lab commands. The eight new bearings are not selected in normal matches until explicit user approval. Neither merging nor technical validation grants appearance approval.

One frame per heading, clockwise from north in 22.5-degree steps. Eight accepted cardinal/diagonal frames occupy even indices; the eight new frames occupy odd indices. There are no locomotion/firing-state animations. Runtime textures are 1600 x 1600 (16 cells, four columns); the accepted page is 1600 x 800. Both use the same frame origins, world scale, team materials and model-derived contact/cast shadows.

## Scale and registration

The game body dimensions are Command Car 34.8 x 18.4 and Scout Car 40.8 x 21.6, approximately 85.3 percent linear size. Uniform scaling preserves artwork aspect ratios. Following the user's explicit antenna-exclusion request, new views match alpha-weighted body-only area against the matching live Scout body frame, with protruding masts and the Scout gun excluded. Measurement polygons never crop the delivered art: complete antennas remain visible. Hood-center landmarks register the ground origin independently of the size measure.
`packing.json` records source hashes, body polygons, measured area ratios, ground origins, transforms and annotation uncertainty (about six source pixels). Accepted eight-frame transforms are copied from the user's reviewed registration. Body-area normalization does not remove generated shape/aspect differences.

The posed model is in metres, +x forward, +y right, +z up. Guides fix orthographic 55 degrees above horizontal ground / 35 degrees from vertical with zero roll. Shadow bounds and the chassis footprint are derived from that same model; two conservative tall mast boxes remain distinct. Shadows and contacts follow the sprite's snapped body heading and packed world conversion.

## Provenance and rebuild

Built-in imagegen prompts and exact reference order are in `prompts/`. No model identifier was exposed. Historical absolute paths are actual invocation records; the equivalent inputs are retained here. `references/accepted-art-context.png` combines the prior cardinal/diagonal sources unchanged to fit the tool's five-reference limit, retaining the original character/material references across retries.
The first intermediate sheet repeated SSW in the NNE slot. A full-sheet correction added a second mast pair and was rejected. `nne-defect-retry.json` is the documented single-cell retry. Runtime uses that independent NNE source plus the seven other original intermediate cells. Rejected raw outputs remain for provenance; they are never runtime-selected.

- `node scripts/art/prepare-command-sixteen.mjs [--check]`: reproducible posed guides. The exact historical generation sheet remains alongside the deterministic area-filtered rebuild rather than being silently replaced.
- `node scripts/art/pack-command-sixteen.mjs [--check]`: area filtering, original eight-cell preservation, source hashes, size registration, model shadows and runtime metadata.
- `node tests/client_contracts/command_sixteen_contracts.mjs`: sixteen reachable frames, immutable accepted pixels, normal-match approval gate, HP clearance, world anchors, snapped model-shadow containment and palette/alpha invariance.
- `RTS_INTERACT_EXPERIMENTAL_GRAPHICS=1 node scripts/art/capture-command-sixteen.mjs`: sixteen real Lab captures at one fixed anchor/camera with a matching Scout. Interact owns the ephemeral scene; no arbitrary browser scripting is used. The `target/art-review/command-sixteen` evidence remains local, outside Git.

Packing separates magenta team materials before exact rectangle-area filtering in premultiplied form. Fixed gold/rubber/glass/steel remain invariant under team changes. No body/antenna pixels clip and reconstructed alpha differs by at most one byte. These are technical guarantees, not appearance approval.
