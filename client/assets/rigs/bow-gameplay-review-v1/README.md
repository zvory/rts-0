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

The demo moves three archers north/east/south/west across grass, then stops them to fire at three
hold-position enemy Sword Disciples. It uses normal `formationMove`, `holdPosition` and `attack`
commands in an authoritative Interact Lab. Friendly god mode prevents accidental losses; enemies
remain damageable. Footage shows current behavior, including any remaining art limitations.

Limitations: only N/E/S/W artwork with nearest-cardinal snapping; one held run frame rather than a
full gait; a static full-draw hold rather than a painted release/recovery cycle; no new matched
shadow proxy; provisional relative scale/registration across old locomotion and approved draw art.
The south idle carry and some candidate bow details are still inconsistent. The user explicitly approved this running/shooting video with “that looks great”; see `approval.json`. This approval covers this mixed cardinal preview only.

`authoring/capture.mjs` owns the Interact session and closes the Lab/game/browser and daemon in
`finally`. It records 24 seconds of gameplay and exports/publishes through Interact media finishing
as VP9/yuv420p WebM, retaining authoritative before/after inspection and media verification JSON.


## Preferred fixed-step delivery

`authoring/capture-fixed.mjs` supersedes the first real-time recording for delivery.
It stages four ordinary queued cardinal formation moves, captures 240 fixed frames
(eight seconds), then stages target attacks and captures 180 fixed frames (six seconds).
Interact advances authoritative simulation by one 30 Hz tick per output frame. Supported
media concatenation produces a 14-second WebM. Original fixed captures retain lossless
sources. The earlier 24-second realtime capture remains only as a provisional artifact:
its recorder diagnostic reported 31% source coverage, so it is not the preferred delivery.
