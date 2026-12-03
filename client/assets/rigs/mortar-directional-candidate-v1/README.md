# Mortar northeast prototype candidate

One assembled static mortar at the fixed 55-degree elevation camera, generated with
the built-in image tool. This is an **unapproved candidate**, not a directional set.
The existing wheeled mortar model supplies geometry; the existing team-painted
mortar supplies the character and material reference. Exact invocation: `prompt.json`.

The isolated Lab profile `mortar-directional-prototype` displays this single NE
view for every bearing. Default and experimental match graphics are unchanged.
No setup, locomotion, firing/recoil animation or directional shadow set is implied.
The preview uses a generic contact shadow only. No user visual approval is recorded.

`registration.json` records source/model hashes, manual wheel-hub landmarks,
annotation uncertainty, uniform scale and common ground origin. Calibration uses
the projected separation of the model's outer wheel hubs at 14 world pixels/metre;
it does not fit the whole image outline. No nonuniform stretching is applied.

Rebuild and verify from the repository root:

```sh
node scripts/art/render-unit-pose-guide.mjs --model client/assets/rigs/mortar-directional-candidate-v1/references/posed-model.json --heading ne --out client/assets/rigs/mortar-directional-candidate-v1/references/guide --check
node scripts/art/pack-mortar-prototype.mjs --check
node scripts/check-client-architecture.mjs
node scripts/art/capture-mortar-prototype.mjs
```

The shared source-resolution material split and premultiplied area sampler preserve
rubber/steel while recoloring magenta paint. Recomposition is checked against source
coverage for white, blue and orange, allowing at most one byte of quantization error.
The 256-square textures have transparent margins and fit the renderer's size limit.

The capture script opens an isolated Lab, places blue/orange candidates next to the
experimental Rifleman, selects the blue mortar for HP/ground-anchor review and
shuts down its owned session. Evidence is written to `output/mortar-prototype/`.

User visual approval of this exact prototype is required before directional expansion.
Subsequent work needs matching guide sheets, setup/recoil state planning, model-derived
shadow geometry and fixed-anchor review of every generated heading.
