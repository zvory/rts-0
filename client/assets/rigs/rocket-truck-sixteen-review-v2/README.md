# Gameplay-sized sixteen-direction Rocket Truck Lab review

The current review uses the authoritative client mirror `ROCKET_LAUNCHER_BODY.length` (48 world pixels) divided by the model chassis length (6.4 metres) to set 7.5 world pixels/metre. This is 68.18 percent of the prior 11 pixels/metre, a uniform 31.82 percent shrink across all sixteen views, including props and attachment positions. The contact ellipse uses half the authoritative 48 by 26.4 gameplay footprint. This matches model chassis length, without stretching the narrower model to fill the collision width or claiming exact generated silhouette parity.

Registration uses a broad saturated-painted vehicle span along the model-projected longitudinal chassis axis. The 1st to 99th percentile interval rejects isolated outliers. Saturation and channel-difference filters exclude the observed grey-purple steel false positive (RGB 90/65/77). This is a long vehicle comparison, never a hub or boot diameter. Painted hubs can remain but do not independently determine size. Translation aligns the clean convex-envelope centroid. Original artwork is unchanged, without stretching or regeneration. The same 55-degree model camera is retained; generated projection and local proportions can still differ.

The user requested integration of this size revision on 2026-12-03. This authorization covers the selectable Lab preview, not normal-match activation or a claim of exact visual parity. Three static rows of six props retain far-to-near sorting; firing/depletion remains outside scope. Normal gameplay and collision are unchanged. integration.json records the integrated runtime hashes.

Rebuild: `node scripts/art/pack-rocket-truck-sixteen-model-scale.mjs [--check]`
Check: `node scripts/art/check-rocket-truck-body-scale.mjs`
Overlay: `node scripts/art/rocket-truck-body-overlay.mjs`
Profile: `rocket-truck-model-scale-review`.

Current transforms, source/model hulls, source hashes, broad spans, and sorted attachment records are in loaded-preview/registration.json. extent-audit.json is regenerated with every pack and discloses width/height residuals; matching a long span still does not establish camera or silhouette parity. loaded-preview/body-model-overlay.png compares the current fit (cyan model, orange sprite). Existing in-game-sixteen-model-scale.png and fixed-anchor-sixteen.png are historical captures of the previous equal-area preview, not evidence for this new fit. The latest authoring comparison was captured through Interact with all sixteen trucks and four tanks on the same team; parent retains its local artifact and live Lab.
