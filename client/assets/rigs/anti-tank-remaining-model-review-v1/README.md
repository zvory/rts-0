# Remaining ten bearings: model references only

Painted generation is blocked. Built-in `image_gen.imagegen` rejected the first
NW/SE component request with HTTP 400 `moderation_blocked`, category `violence`, at
input. Request ID: `e1013e73-b597-4968-bd78-0020585bc3b2`. No image was returned or used.
The other four pair requests and all setup requests were prepared but not invoked.

`provenance.json` preserves the exact attempted prompt path, ordered references and
hashes, transparent-background setting and outcome. `prompts/` also contains the
uninvoked drafts, clearly distinguished by provenance from an actual generation.

The supplied views are deterministic `renderGuide` renders of the accepted revision-2
model: NW/SE, NNW/SSE, NNE/SSW, ENE/WSW and ESE/WNW. They are flat geometry references,
not new painted sprites. Camera is orthographic 55° above horizontal ground, 35° from
vertical, zero roll. Guide scale is 70 pixels/metre with fixed axle anchor [256,235]
in a 512-square cell. Raw physical scale is 14 world pixels/metre; combined review
applies the requested 0.75 scale coherently to all world-space attachments.

Each pair includes eight setup poses per direction, fixed carriage and isolated upper
components. Four recoil poses reuse the identical fixed carriage and translate only
the upper group. `generated/*-recoil-verification.json` verifies zero changed pixels
outside the moving assembly footprint. Shadow trails slope from hinges down to
grounded spades, with model-derived wheel and spade contacts.

Editable model snapshot is `references/rig.json`; the shared pose function is
`scripts/art/build-at-gun-pair-guides.mjs`. Sources and processing are reproducible
through the commands in the combined review README. Only the combined review's four
runtime atlas pages ship; these intermediate reference pages remain authoring assets.
