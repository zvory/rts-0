# Model-calibrated sixteen-direction Rocket Truck local review

This revision replaces every prior wheel-landmark scale, including the original eight. Each empty source truck is registered to the same v4 3D model at its own heading, fixed orthographic 55-degree camera and 11 world pixels/metre.

The current reference is a broad convex envelope of sufficiently opaque, pure-magenta material pixels spanning the vehicle. This is not semantic body-part segmentation: painted wheel hubs and any qualifying paint spill also contribute. The convex envelope bridges panel seams and empty gaps. Steel rails, glass, black tyres, shadows and separately added rockets are excluded. Scale is one uniform factor derived from the model's projected shell area. Translation aligns the matching broad-region centroid while retaining the model's ground origin. No width/height stretching, tiny-part sizing, per-view arbitrary box fit, or old-scale preservation.

The earlier front/rear hub calibration included unreliable endpoints and retained old calibrations for the even headings. Compared with that pack, SSW becomes about 19 percent smaller, SW 12 percent smaller, and south 6 percent smaller. Natural model foreshortening remains. Generated shapes are not identical meshes: the envelope area/centroid is calibrated, but cabin/hood/rail proportions can still differ. Those residuals are visible in loaded-preview/body-model-overlay.png (cyan model, orange sprite shell, black ground-origin cross). The method does not claim pixel-identical model silhouettes.

A stricter alpha/material cutoff changes the resulting scale by at most about 2.4 percent across the sixteen sources; tests bound that measured matte uncertainty at 3 percent. Every reference spans at least 60x80 source pixels. registration.json retains source/model hulls, areas, transforms, source hashes, old/new scales and all sorted prop attachments.

Rebuild: node scripts/art/pack-rocket-truck-sixteen-model-scale.mjs [--check]
Checks: node scripts/art/check-rocket-truck-body-scale.mjs
Overlay: node scripts/art/rocket-truck-body-overlay.mjs

Local profile: rocket-truck-model-scale-review. Sixteen 320x320 frames in a 1280x1280 texture. Three static rows of six props, unchanged far-to-near depth sorting; firing/depletion remains outside scope. The comparison Lab places all sixteen on the same blue team in a tight 4x4 grid and uses a closer camera. All sixteen headings are also captured separately at one fixed world anchor and camera for technical QA. The user authorized merging this existing selectable Lab review on 2026-12-03, while explicitly questioning west-facing size. integration.json records scope and runtime hashes. The eight-view approved profile is retained separately; normal graphics/gameplay remain unchanged.

## Known width/height residuals

Equal area and centroid do not make source and model widths/heights equal. The current west envelope remains about 7.0 percent wider and 14.6 percent taller than its model projection. WSW is about 1.4 percent narrower/0.9 percent shorter; WNW 1.7 percent narrower/2.4 percent shorter; SE 3.4 percent narrower/3.6 percent shorter. extent-audit.json contains every direction. These are disclosed limitations of the current criterion, not appearance approval or a claim that turning-size issues are solved.
