# Panzerfaust cardinal key-pose reference

The user approved the existing four-cardinal key-pose sheet and its sole-calibrated
packed appearance in the playable Lab on 2026-11-30, then requested this set be merged.
`approval.json` records the exact scope, source and reviewed layer hashes. The
review does not approve future drawings or a finished animation. This set is not
selected by default. The original asset/profile names retain their candidate suffix
for provenance; those names do not broaden the approval scope.
The opt-in `panzerfaust-cardinal` visual profile selects the loaded-unit review strip.
Unloaded units retain the existing rifleman presentation.

The single 4 × 4 source contains rows north, east, south, west and columns idle,
running stride, launcher unsling, launcher aim. It was generated together from the
same posed mannequin family and previous Panzerfaust style reference. The first
output was rejected for muted cloth; a material correction makes clothing and helmet
covers saturated magenta. Skin, brown leather, rifle and olive launcher stay fixed.
Exact built-in imagegen prompts and reference order are in `prompts/`.

Rebuild from repository root:

```sh
node scripts/art/build-panzerfaust-cardinal-guides.mjs
node scripts/art/pack-panzerfaust-cardinal-keyposes.mjs
node scripts/art/pack-panzerfaust-cardinal-keyposes.mjs --check
```

The packer splits cloth materials at source resolution before area filtering.
It checks nonempty material coverage, clipping and reconstructed alpha in three
team colors (maximum one byte quantization error). One shared scale for the entire
sheet matches the median helmet-to-foot span of the four current cardinal rifleman
idle references. Use visible boot soles rather than the legacy detector's brown
cuff components for the foot baseline. No per-direction or per-action size fitting or nonuniform stretching
is applied. Feet establish translation; running retains the idle ground baseline.
The measurements, exact source hashes, cells, origins, bounds and muzzle points are
saved in `generated/panzerfaust-registration.json`.

This is a **key-pose study, not a finished animation**. The runtime's 256 animation
slots reuse these 16 unique drawings: one run pose is held, missing equip/recoil
intermediates hold the nearest key, rifle firing holds idle, and other headings snap
to their nearest cardinal. Full running, rifle firing, launcher recovery and the
remaining directions are outside this approved key-pose scope and require their own
user visual review. Launch effects and
shadows retain existing renderer behavior; this sheet does not validate their final
alignment. The opt-in `panzerfaust-cardinal-candidate` Lab setup bundles the existing
1v1 No Terrain map for repeatable review. It changes no default match visuals.
