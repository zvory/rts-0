# Anti-tank gun opposing-pair candidates

Historical first pass, superseded by
[`../anti-tank-pair-candidate-v2`](../anti-tank-pair-candidate-v2/README.md)
after user feedback about camera alignment and firing-leg motion. The current
`anti-tank-pair` profile uses that replacement; these original sources remain for provenance.

Authoring-only NE/SW first pass. The user accepted revision 2 of the editable 3D
model on 2026-11-30. Generated appearance and animation are **not approved**.
Normal-match routing is unchanged; the `anti-tank-pair` Lab visual profile opts in.

Open `/lab?scenario=anti-tank-pair-candidate&visualProfile=anti-tank-pair`.
Two friendly guns engage invulnerable practice tanks, with a Rifleman for scale.
Select a gun, tear down, move and redeploy to review setup and recovery. Other
bearings snap to the nearest of these two authored headings. Packed movement holds
the folded setup pose; wheel rolling, crew and additional headings are not authored.

## Reproduction

Run from the repository root:

```sh
node scripts/art/build-at-gun-model.mjs
node scripts/art/build-at-gun-pair-guides.mjs
node scripts/art/pack-at-gun-pair.mjs
node scripts/art/pack-at-gun-pair.mjs --check
node tests/client_contracts/frame_strip_runtime_contracts.mjs
```

`references/rig.json` holds the accepted editable geometry; the glTF has separate
carriage, recoil and left/right trail nodes, with real hinge pivots. The model
builder is the editable source for geometry regeneration. The guide builder rotates
this same model at a fixed orthographic 55-degree elevation above ground (35 degrees
from vertical). Eight setup poses open the attached trails from zero to 30 degrees;
four firing poses translate the complete recoil group by 0, .22, .12 and 0 metres.
Both directions are rendered together for each generation request.

`provenance.json` records exact prompt files, reference order, output hashes and
tool identity. The firing request was restored from the exact tool invocation
after an initial asynchronous capture error. The built-in image tool does not
expose a model identifier.
`references/style-concept.png` is the earlier rendered style candidate, not a
replacement for the accepted 3D geometry or an approved production sprite.

## Packing and limits

The two setup rows per heading contain eight poses; the firing row contains four.
The 28-slot atlas uses folded/deployed holds plus all 24 unique source cells:
packed 0–1, deployed 2–3, setup 4–19 and recoil 20–27. `frameDirections` explicitly
maps every slot to its baked heading. Setup follows the existing server-owned
deployment progress in both directions; recoil follows the existing shot clock.
There is no simulation timing change.

Packing splits magenta paint at source resolution, then area-filters premultiplied
coverage and material contributions at .5 world pixels per texture texel. Team
palettes retain alpha to within one PNG quantization step. Atlas dimensions are
1344 × 768, below the renderer limit. The named near-wheel major diameter supplies
one estimated scale per source sheet, with ±3 source-pixel measurement uncertainty.
The central breech landmark registers each cell; the generated shapes still drift
from the accepted model, so this is provisional calibration for review.

Simplified shadow boxes come from that same posed model and use its trail pivots.
Muzzle landmarks come from each generated barrel tip. Health bars clear the active
frame bounds. The model's axle ground anchor remains the shared world position.
Contact, alignment, leg spacing, scale and the setup-to-fire seam still need user
review; technical checks do not approve appearance.
