# Approved Bow Disciple move-and-fire Lab preview

User-approved visual-only Lab profile (`bow-gameplay-review`). No gameplay or production route is changed and no artwork is generated.

Locomotion uses the four-cardinal idle plus held running keyframe from the latest short-prompt
candidate (`sources/cardinal-idle-run.png`). It is split into fixed and magenta paint at source
resolution with the existing material mask; original RGBA coverage is retained through source-over
layer decomposition. White costume stays fixed while magenta cloth follows the normal team palette.
One provisional world scale 0.12 applies across all eight source cells.

Stationary targeting/firing selects the approved `bow-disciple-full-draw-v1` page copied from the
current main checkout, retaining its fixed/paint textures, scale, bounds and frame origins. Its
existing 0.5 world scale and bow grounding metadata are unchanged. A local page selector chooses
between locomotion and the drawn hold using renderer movement plus authoritative target/attack
state; the actual shot, arrow presentation, damage and effect systems are not changed.

The fixed-step review pairs a cardinal formation movement capture with a separate stationary
shooting capture against three hold-position enemy Sword Disciples. Both use ordinary orders in
an authoritative Interact Lab. The supplied inspection records target HP before and after firing.

The preview uses nearest-cardinal snapping, one held run frame and a static full-draw hold.
Relative scale and registration remain provisional, and some locomotion bow poses are inconsistent.
The user approved this mixed cardinal gameplay preview. See `approval.json` for the exact scope.

## Reproducing the review

From the repository root, run the scripts with Node. `authoring/prepare.mjs` rebuilds the atlas
outputs from the saved source image and renderer metadata.

`authoring/capture-fixed.mjs` captures 240 movement frames and an initial shooting take.
Pass the `movement-fixed.json` from its printed output directory to
`authoring/capture-shooting-fixed.mjs` for the separate 180-frame shooting take with the target
positions recorded in the approved review. Each output frame advances the authoritative simulation
by one 30 Hz tick. The combined WebM runs for 14 seconds.

Capture scripts write to fresh temporary directories and close their own Lab sessions. The
original real-time recipe remains available as `authoring/capture.mjs`. Its recorder reported
31 percent source coverage.
