# Approved sixteen-direction mortar

The user approved all sixteen static directions in the playable Lab with
“Looks fantastic, let's get it merged.” `approval.json` retains the exact scope,
source hashes, reviewed registration hash and fixed-anchor review capture hash.
`reviewed-registration.json` preserves the exact registration file from that
review. Generation-time candidate labels in historical prompts are provenance,
not the current approval state.

Experimental graphics now selects every bearing at 22.5-degree intervals,
clockwise from north: N, NNE, NE, ENE, E, ESE, SE, SSE, S, SSW, SW, WSW, W,
WNW, NW, NNW. The `mortar-approved-sixteen` Lab profile uses the same family.
These are static assembled poses; no locomotion, deployment, loading or recoil
animation is claimed. Server simulation, collision, deployment/reload clocks,
audio/projectile timing and normal graphics remain unchanged.

## Existing views and scale

N/NE/E/S/W reuse `mortar-approved-five-v1` metadata and texture files exactly.
The packer independently reproduces their RGBA PNGs and fails if any byte differs
from the already merged five-view pack. The eleven additional images come from
the two raw sheets in `sources/`, with exact prompts/settings/ordered references
in `prompts/` and enlarged hollow-tip model guides in `references/`.

All sixteen share **8.05 world pixels/metre**, the previously reviewed seven
multiplied by the requested 1.15. Uniform scale uses the projected area of the
same model carriage-top surface; its center supplies the ground-origin
translation. `annotations.json` and `registration.json` preserve the model/source
corners, inferred occluded corners, source/model hashes, 6-pixel annotation
uncertainty for new views, corner residuals, clipping and alpha checks. No whole
outline fit, bitmap rotation/mirroring or nonuniform stretching is applied.

The shared source model is byte-identical to the five-view shadow source model.
Every page inherits those model-derived boxes and wheel contact footprints;
only its snapped shadow bearing changes. Each direction has its own texture
version, so cached pixels cannot alias north.

## Reproduction and validation

```sh
node scripts/art/prepare-mortar-approved-sixteen.mjs --check
node scripts/art/pack-mortar-approved-sixteen.mjs --check
node tests/client_contracts/mortar_sixteen_contracts.mjs
node scripts/art/capture-mortar-approved.mjs --sixteen
```

The packer checks material coverage for white, blue and orange within one byte
of quantization and zero clipped source pixels. Runtime contracts verify all
sixteen real texture-cache/page selections, body versus weapon/setup facing,
unchanged existing five-view registration, model-derived shadow bearings and HP
clearance. Interact captures use ordinary experimental routing, one fixed world
anchor, camera and viewport, with ready assets and no render errors.
