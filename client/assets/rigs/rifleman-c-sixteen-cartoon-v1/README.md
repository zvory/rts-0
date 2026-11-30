# Approved sixteen-direction experimental Rifleman

The user visually approved the complete playable sixteen-direction Lab on 2026-11-29, covering all idle, running and firing headings. The existing experimental graphics checkbox selects this pack; normal graphics and loaded launcher art retain their established routes.

Order: S, SSW, SW, WSW, W, WNW, NW, NNW, N, NNE, NE, ENE, E, ESE, SE, SSE. First facing π/2, step π/8. Idle: 64 cells at 0 (4 per heading); run: 128 at 64 (8 per heading); firing: 128 at 192 (8 per heading).

`node scripts/art/combine-rifleman-sixteen.mjs` copies original and intermediate approved source pixels exactly, removing only transparent padding. Each destination cell is 102×124, with 20 columns in a 2040×1984 atlas. The manifest records each source cell and crop translation. Matching translations of frame origins and bounds preserve world registration at scale 0.5; muzzle positions and model-shadow boxes are copied unchanged. Native muzzle flashes retain the 350ms presentation windup; no flash or circular foot shadow is baked into the sprites.

`node tests/rifleman_sixteen_contracts.mjs` verifies all 320 reachable frames, all 960 layer cells, palette alpha, physical scale, effective origins, muzzle coordinates and model shadows. The source folders preserve raw generations, exact prompts, references and processing scripts. Their historical candidate labels describe the original generation stage; the approval above applies to the final combined playable Lab.
