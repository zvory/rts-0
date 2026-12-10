# Bow sixteen-direction candidate

The complete current 160-cell family was visually approved by the user on 2026-12-10
following the actual Pixi run/turn/shoot WebM and Lab review: “That looks good, merge it.”
`approval.json` preserves the exact reviewed media and runtime file hashes. Normal-match
Bow Novices now use all four pages, with source-derived team paint, model shadows,
sole registration and arrow-rest origins. The candidate directory/profile names remain
historical provenance; this approval does not extend to future art changes.

The family has sixteen headings in clockwise order from north, one idle, four actual
run samples, three draw samples and two release/recovery samples: 160 painted cells.
This matches the current Sword Disciple family’s total of 160 cells; it does not
add longer run or attack cycles. The model clip times and yaw conventions are retained in `guides/`; exact prompts,
references, rejected sources and corrective selections are retained alongside the art.
Release0 south-through-northwest uses the original sheet except for SW/WSW, which use
the corrected source. `generated/registration.json` records every cell's source SHA.

Ten background-extraction edits used built-in imagegen with genuine transparency.
`extraction-provenance.json` records exact prompts, source/output hashes and raw
output paths. Originals remain unchanged. No background color key or alpha threshold
is used to make the final cutouts. Source RGB/alpha is split into fixed and designated
magenta paint contributions before premultiplied area filtering. Four 2048×1280 pages
stay within the 2048 texture limit; reconstruction differs by at most PNG quantization.

## Scale, annotation and shadows

The same posed KinemIQ model supplies head-weighted crown vertices, pelvis bone,
foot-weighted sole vertices, body/limb shadow segments and twelve short yumi-stave
shadow boxes. Guides use a fixed 55-degree elevation and the actual animation samples.
A uniform static normalization for each source view matches its broad crown-to-sole
span to that matching posed model. One runtime world scale applies to the entire
family; playback does not resize frames. It preserves source proportions, not identical
unscaled raw pixel density across independent generations.

The selected-pixel overlays in `review/*-landmarks.png` identify hair, garment and
foot candidates with named crown/pelvis/sole markers. A compact-foot component rule
excludes the thin bow tips found in the first estimator pass. The explicit release0
SSE sole annotation and its reason are in `authoring/landmark-overrides.json`.
Annotation uncertainty is approximately 8–10 source pixels. Fitted crown/sole equality
is by construction, not independent evidence of anatomical or pose parity. Independent
crown/pelvis residuals remain substantial for foreshortened running views, and the
painted clothing/limb articulation can differ from the mannequin. These remain review
uncertainties, not appearance acceptance.

Renderer-owned registration aligns the processed visible lower edge to the existing
selection-oval bottom without changing the authoritative position. The same final
registration applies to the model shadow proxy; there are no added foot circles.
The yumi shadow uses short stave boxes rather than filling the whole bow envelope.

## Playback and reproduction

Idle/movement selects body facing. Draw/release selects weapon facing in sixteen
22.5-degree steps. Snapshot-aware movement selects four genuine run frames. Target
acquisition starts the client presentation draw clock; actual shot feedback selects
the two release phases. Arrows and damage remain server-authored and are never delayed
by the candidate animation. The initial draw uses 240 ms per sampled phase and holds
full draw until feedback; source model sample times are pose references, not gameplay
windup promises.

Rebuild and verify:

```sh
node client/assets/rigs/bow-disciple-full16-candidate-v1/authoring/pack.mjs
node client/assets/rigs/bow-disciple-full16-candidate-v1/authoring/pack.mjs --check
node tests/client_contracts/bow_full16_candidate_contracts.mjs
```

`authoring/capture.mjs` regenerates the actual-model guides and metrics using a temporary
local helper and headless Chrome; it closes both. Set `RTS_THREE_MODULE_ROOT` to the
Three.js package directory if it is installed outside the repo's `node_modules`.
Both capture scripts accept `PUPPETEER_EXECUTABLE_PATH` for Chrome installations
outside the default macOS location. `authoring/review-landmarks.mjs` regenerates
technical overlays. `authoring/create-scenario.mjs` regenerates the owned
Bow Novices, Sword Disciple scale references and invulnerable practice targets from the
existing grass-map checkpoint format.

## Focused runtime review

Final four-page atlas (version 4, runtime scale 0.63 / 31.5 world pixels per metre)
was inspected in the actual Pixi Lab renderer. All four pages loaded without missing
textures or render errors. A settled same-heading east-facing comparison used the
same ground line and showed approximately matching Bow/Sword visible body heights.
A fixed-step movement capture showed four distinct run poses and selection-oval
contact; a six-second real attack capture showed draw/release feedback and actual
server-authored arrows. These checks establish runtime reachability and registration,
not appearance approval or a complete anatomical validation.

The focused candidate contracts cover all sixteen headings, all four run indices,
three draw indices, two release indices, model shadows, canonical source selection,
and bounded page dimensions. Deterministic packing check, the complete client contract
suite, client architecture, and documentation health passed during this review.
