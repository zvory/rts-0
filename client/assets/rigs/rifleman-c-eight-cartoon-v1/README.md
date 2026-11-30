# Approved eight-direction cartoon Rifleman

User approved the corrected normal-actions preview on 2026-11-29 and authorized replacing the
previous experimental Rifleman. Approval covers S, SW, W, NW, N, NE, E and SE idle, run and firing
poses, including dark-magenta opacity and running-height corrections. `normal-actions-preview.json`
is the latest approval evidence; `preview.json` records the older turntable. Further intermediate
headings are outside this approval.

The experimental graphics flag selects 160 frames (4 idle, 8 run, 8 firing per heading), at the
fixed 55° elevation above ground / 35° from vertical camera. Sources, ordered prompts and hashes,
model/animation guides and selected NE/SE registrations remain here. Magenta cloth and helmets
receive team colors; skin, wood and steel retain their own materials. The red-fringe filter
preserves dark magenta. Every full action/heading uses one scale; running crown registration is
aligned with idle plus a small running dip, retaining source stride motion. Source origins are
preserved when moving atlas padding avoids clipping.

Rebuild from the repository root:

1. `node scripts/art/pack-rifleman-eight.mjs`
2. `node scripts/art/build-rifleman-eight-shadows.mjs`
3. `node scripts/art/pack-rifleman-eight.mjs`

The packed layers and metadata are deterministic from checked-in sources and guides. The
selected NE/SE registration, muzzle and shadow references preserve those approved views exactly.
`references/guide-manifest.json` records the historical guide invocation and source model hash;
all model and sampled clip data required for the shadow rebuild are retained locally.

Thirteen pose-matched shadow volumes come from the same skinned guide model and its pivots.
No baked muzzle effect or contact oval is present. Native muzzle effects use per-frame muzzle
coordinates and the existing 350ms presentation delay. Only presentation changes; no simulation,
damage, attack cadence, fog, orders or command coordinates change.

The latest normal-actions preview shows three riflemen moving, stopping and firing concurrently
under ordinary simulation commands, without turntable pose/facing overrides. It runs for eleven
seconds at 30 fps. Targets become hostile during firing intervals; camera and capture are continuous.
