# Anti-tank gun: fixed camera and layered recoil candidates

This revision supersedes the first pass after user feedback about camera alignment
and legs closing during firing. The user approved the NE/SW prototype with
sloped trails and grounded spades on 2026-11-30; see
[grounding review](GROUNDING_REVIEW.md) and [scoped approval](approval.json).
The accepted editable 3D model remains unchanged in
[`../anti-tank-pair-candidate-v1/references/rig.json`](../anti-tank-pair-candidate-v1/references/rig.json).

Open `/lab?scenario=anti-tank-pair-candidate&visualProfile=anti-tank-pair`.
For a direct geometric comparison at identical anchors and scale, use the
`anti-tank-model-camera` visual profile. Both explicitly set the terrain camera
to 35 degrees from vertical, or 55 degrees above ground, independent of the
Experimental Graphics preference. Other normal-match settings retain their behavior.

## Recoil construction

Image generation produces one paired six-cell component sheet: NE and SW rows,
with assembled context, fixed carriage/wheels/fully deployed legs, and the complete
upper sliding assembly. Four firing poses per heading are then composed in code
from the **same fixed carriage pixels** and upper assembly translated backward by
0, .22, .12 and 0 metres. No independently generated whole-gun firing poses are used.
The compositor verifies that **zero pixels outside the moving assembly footprint
change** across firing. The final setup pose and deployed hold reuse the exact
zero-recoil composite, so entering firing cannot change leg spread.

The renderer adds a separate .8-world-pixel whole-unit recoil kick on the existing
shot envelope. The body's offset, muzzle, health-bar clearance and model-derived
shadow follow this same kick. Orders, collision, selection and authoritative world
position remain fixed. This is presentation only; simulation shot timing is unchanged.

Eight newly generated setup poses per direction use the accepted model guides and
the new component design. Packed movement holds the folded pose. Other bearings
snap to NE/SW; crew, wheel rolling and additional headings remain unauthored.

## Camera and registration

The exact 3D guide uses an orthographic camera 55 degrees above ground, 35 degrees
from vertical, with a fixed azimuth and roll. At NE/SW, its horizontal bore projects
at 39.3227 degrees to screen horizontal. The isolated generated forward barrels
measure 40.8969 and 40.0530 degrees respectively, within the documented 3-degree
technical tolerance. This axis check does not reconstruct the whole camera or
approve appearance; the direct-model Lab view supplies the geometric comparison.

All cells retain the guide's axle ground anchor and one model-derived pixels-per-metre
scale per source sheet. There is no per-frame centroid fit, anisotropic scaling or
bitmap rotation. Candidate geometry still has generation drift and needs visual review.
Magenta material splitting precedes premultiplied area resampling. Runtime textures
use .5 world pixels per texel, with at most one alpha quantization step of palette
reconstruction error. The candidate and model-reference atlases each fit 1344 × 768.

## Reproduction

From the repository root:

```sh
node scripts/art/build-at-gun-layer-guides.mjs
node scripts/art/build-at-gun-recoil-composite.mjs --check
node scripts/art/pack-at-gun-layered-pair.mjs --check
node scripts/art/check-at-gun-layer-camera.mjs --check
node tests/client_contracts/frame_strip_runtime_contracts.mjs
```

Omit `--check` to rebuild derived outputs. Source generation uses the built-in
image tool; exact prompts, ordered inputs, output hashes and the unsuccessful
unused cleanup attempt are recorded in `provenance.json`. The tool does not expose
a model identifier. The native layer image already has zero-alpha empty background;
hidden RGB glow in those transparent pixels is not rendered or packed as geometry.
The packer validates source provenance and checks recoil composition independently.

The user subsequently requested 25 percent smaller generated AT sprites. Runtime
profiles use `scaleAntiTankStrip` (factor 0.75) for body scale, muzzle offsets,
contact pads, shadow boxes and whole-unit recoil. Raw atlases/model metadata remain
unchanged, preserving the source and grounding comparison.
