# Command Car: approved sixteen-heading family

The user approved the complete sixteen-view family in the fixed-anchor Scout comparison on 2026-12-03. `approval.json` records the exact reviewed layer hashes and user statement, alongside the historical eight-view approval.

## Runtime and review scope

Normal experimental graphics and the retained `command-sixteen-review` Lab profile select exactly `COMMAND_SIXTEEN_STRIP`. All sixteen body directions are reachable in 22.5-degree steps, clockwise from north. The historical `COMMAND_ACCEPTED_EIGHT_STRIP` remains a preserved authoring reference. Default graphics, gameplay, collision, portraits and minimap art retain their existing routes.

The sixteen source cells, body scale, frame origins, team materials and model-derived shadows are unchanged from the reviewed comparison. Original cardinal/diagonal cells occupy even indices, and intermediate views odd indices. There are no locomotion/firing-state animations. The runtime texture is 1600 x 1600 (16 cells, four columns).

## Scale and registration

The game body dimensions are Command Car 34.8 x 18.4 and Scout Car 40.8 x 21.6, approximately 85.3 percent linear size. Uniform scaling preserves artwork aspect ratios. Following the user's explicit antenna-exclusion request, new views match alpha-weighted body-only area against the matching live Scout body frame, with protruding masts and the Scout gun excluded. Measurement polygons never crop the delivered art: complete antennas remain visible. Hood-center landmarks register the ground origin independently of the size measure.
`packing.json` records source hashes, body polygons, measured area ratios, ground origins, transforms and annotation uncertainty (about six source pixels). Accepted eight-frame transforms are copied from the user's reviewed registration. Body-area normalization does not remove generated shape/aspect differences.

The posed model is in metres, +x forward, +y right, +z up. Guides fix orthographic 55 degrees above horizontal ground / 35 degrees from vertical with zero roll. Shadow bounds and the chassis footprint are derived from that same model; two conservative tall mast boxes remain distinct. Shadows and contacts follow the sprite's snapped body heading and packed world conversion.

## Provenance and rebuild

Built-in imagegen prompts and exact reference order are in `prompts/`. No model identifier was exposed. Historical absolute paths are actual invocation records; the equivalent inputs are retained here. `references/accepted-art-context.png` combines the prior cardinal/diagonal sources unchanged to fit the tool's five-reference limit, retaining the original character/material references across retries.
The first intermediate sheet repeated SSW in the NNE slot. A full-sheet correction added a second mast pair and was rejected. `nne-defect-retry.json` is the documented single-cell retry. Runtime uses that independent NNE source plus the seven other original intermediate cells. Rejected raw outputs remain for provenance; they are never runtime-selected.

- `node scripts/art/prepare-command-sixteen.mjs [--check]`: reproducible posed guides. The exact historical generation sheet remains alongside the deterministic area-filtered rebuild rather than being silently replaced.
- `node scripts/art/pack-command-sixteen.mjs [--check]`: area filtering, original eight-cell preservation, source hashes, size registration, model shadows and runtime metadata.
- `node tests/client_contracts/command_sixteen_contracts.mjs`: sixteen reachable frames, immutable accepted pixels, normal-match selection of the exact approved family, HP clearance, world anchors, snapped model-shadow containment and palette/alpha invariance.
- `RTS_INTERACT_EXPERIMENTAL_GRAPHICS=1 node scripts/art/capture-command-sixteen.mjs`: sixteen real Lab captures at one fixed anchor/camera with a matching Scout. Interact owns the ephemeral scene; no arbitrary browser scripting is used. The `target/art-review/command-sixteen` evidence remains local, outside Git.

Packing separates magenta team materials before exact rectangle-area filtering in premultiplied form. Fixed gold/rubber/glass/steel remain invariant under team changes. No body/antenna pixels clip and reconstructed alpha differs by at most one byte. These are technical guarantees, not appearance approval.
