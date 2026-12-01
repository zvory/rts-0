# Anti-tank cardinal candidates

North/south and east/west were generated as opposing pairs from the accepted revision-2
3D model. The user accepted these cardinal sprites after Lab review, then
requested a 25 percent reduction. `approval.json` records that scope and source hashes.
They remain in the opt-in `anti-tank-cardinals` visual profile. The approved NE/SW pair remains separate.

Each direction has eight setup poses and four recoil poses. Recoil reuses exactly the
same carriage, wheels and deployed trail pixels, moving only the barrel/cylinder/breech
assembly. A separate renderer-owned 0.8 world-pixel kick moves the complete unit.
The recoil verification JSON reports zero changed pixels outside the moving assembly.

Camera: orthographic 55 degrees above horizontal ground, 35 degrees from vertical.
Guide scale is 70 pixels/metre for all four directions (reduced uniformly from the
older pair's 75 to leave north-facing muzzle padding). Raw atlas calibration remains
14 world pixels/metre. `scaleAntiTankStrip` applies the requested 0.75 runtime scale
to the sprite and all world-space attachments, giving 10.5 world pixels/metre.
Texture pivots and bounds stay in their original texel coordinates. Registration uses the fixed guide axle anchor [256,235] per
512-square cell and the model's 1.04m wheel diameter; no per-frame silhouette fitting.
The east isolated upper component required one uniform registration against the
assembled context using its breech center and muzzle tip; this same calibration is
shared by all four recoil phases. Native source PNGs remain intact.
Generated views can still drift from the guide: these checks do not approve future appearance.

Trail shadow proxies slope from the modeled hinges down to grounded spades, using the
same construction selected by the user for NE/SW. Wheel and modeled spade contacts
follow every setup pose. The actual source/model geometry and camera are preserved.

Reproduce from the repository root:

```sh
node scripts/art/build-at-gun-cardinal-guides.mjs
node scripts/art/pack-at-gun-cardinals.mjs --check
```

`provenance.json` records native source hashes, ordered input-reference hashes, built-in
image generator/settings and processing. Exact generation prompts are in `prompts/`.
The source PNGs preserve native transparency. Extraction uses the existing shared
connected-alpha/pure-red artifact cleanup and team-material resampler.

The strip has 56 slots: four packed holds, four deployed holds, four groups of eight
setup poses, then four groups of four recoil poses; direction order N/E/S/W.
Final setup poses and deployed holds share the zero-recoil component composite.
Other bearings snap to the nearest cardinal in this review profile.

`anti-tank-cardinal-candidate` is a server-exported Lab checkpoint with N/E above S/W,
invulnerable practice tanks, and a Rifleman for scale. Use the normal teardown/setup
commands to inspect the transition. Normal-match art routing is unchanged.
