# Machine-gunner idle pose review

Three static pose candidates, using the same machine-gunner body/loadout reviewed by the user. The Rifleman is the exact existing selected idle C (first breathing sample), beside the candidates at one shared camera scale.

- A: two-handed cradle, muzzle angled down across the body.
- B: muzzle-down carry at the right side, left hand at belt.
- C: supported shoulder carry, left hand at hip.

All are carries with folded bipods, not standing firing poses. Field firing still requires going prone and deploying the bipod.

`poses/*.json` records rotations against the unchanged canonical bind models. Fixed bone lengths and two-bone arm/leg constraints keep shoulder joints in place and both boot soles on the ground (within 0.6 mm). The right-hand weapon socket is solved to the grip, independently orienting the assembled MG42; the left hand supports the fore-end in A. Posed GLBs/JSON are baked review exports; future animation should use the canonical bind model plus the retained pose rotations.

`review/quarter.png` shows the Rifleman and A/B/C side by side. `review/rts.png` repeats the comparison at the actual 55° camera elevation. `review/comparison.png` stacks both. Appearance/pose selection awaits the user.

Rebuild:

```sh
node scripts/art/build-machine-gunner-idle-candidates.mjs
node scripts/art/render-machine-gunner-idle-candidates.mjs
```
