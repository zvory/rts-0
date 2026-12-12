# War Adept blackened-steel running keyframes

The user selected the +25% preview for the eight running keyframes on
December 11, 2026 and switched to the +20% option on December 12. The
keyframes supply seven cardinal and diagonal headings. The eight original
poses face clockwise from north and use KinemIQ's `Run_jog_forwards` at 0.300 seconds.

[ImageGen source](references/source.png) came from a single generation with
the [55° run pose guide](references/run-guide.png), [Sword Disciple](references/sword-diagonal.png),
[Bow Disciple](references/bow-diagonal.png), and [Rifleman](references/rifle-diagonal.png)
as inputs. The [exact prompt](references/imagegen-prompt.txt),
[pose builder](references/build-model.mjs), and [posed model](references/run-key.glb)
retain the source context.

Run `node scripts/art/pack-war-adept-black-steel-run.mjs --check` to verify the
generated pages. The pack selects the approved 1.20× raster multiplier, uses the same
soft Gaussian filter and fixed/team-paint separation as the Lab, and preserves
the reviewed frame origins. The 400-pixel cells give the northwest spear and
the other silhouettes room around their complete extents.


## East run cycle

The user selected the earlier eight-frame eastward spear-hand swing at 80%
of its preview size for integration on December 12, 2026. The source was generated in one ImageGen pass from the exact
[eight-pose KinemIQ guide](references/east-cycle-guide.png) and the
[prior east keyframe](references/east-cycle-seed.png). The
[prompt](references/east-cycle-prompt.txt) and
[raw output](references/east-cycle-source.png) are retained. The prior keyframe
served as the character reference. The live cycle plays the eight generated
frames over one 866.667 ms stride.


## Intermediate run cycles

The approved 16-bearing run review on December 12, 2026 added eight stride
frames each for NNE, ENE, ESE, SSE, SSW, WSW, WNW, and NNW. The existing east
cycle retained its exact pixels and origins. The seven single-pose headings
were resized later as described above.
Idle, ready, and strike art are separate from this run atlas.

In [intermediate references](references/intermediate/), each bearing has the
exact prompt, 55° KinemIQ eight-pose guide, matching style reference, and
source image. The WNW reference also keeps the raw generation before background
cleanup. The registration report records the guide fit and crop bounds. The
three registered sheets contain the exact 400-pixel cells used in the approved
in-game capture. The packer copies these cells at their registered size.

The 16 existing frame slots retain their original runtime atlas. Four
1600 × 1600 pages store the intermediate cycles clockwise from north. Every animated
bearing uses an 866.667 ms stride. The WNW bearing uses the reviewed darker armor correction. A later approved
pass darkens all eight frames of NNE, ENE, SSE, SSW, and WSW to match the mean
luma of their two neighboring headings. The packer applies a gain per bearing
to the neutral, fixed and team-paint RGB channels, preserving all alpha values
and registration. Gains were measured in an origin-relative body region over
opaque pixels outside the team-paint mask.

## Full standard-heading run cycles

The approved full run preview adds eight stride frames per bearing for N,
NE, SE, S, SW, W, and NW, replacing the usual single-pose presentation
in those directions. East uses the existing approved eight-frame cycle.
The existing single-pose atlas remains available as a fallback.

[Full run references](references/full-run/) retain each original generation,
prompt, pose guide, and style reference. The registered cells and crop offsets
record the approved previews without repeating the generation. The three WNW
dark-registered sheets record the reviewed color correction. In production,
all sixteen headings select an eight-frame cycle with the same 866.667 ms
stride timing.

## Run size normalization

The approved Lab comparison enlarged east by 14% and reduced west by 13%.
It also adjusted ENE by +2%, NNE by −4%, and N by −5%. Each adjustment uses
one factor across all eight stride frames. The [registered size references](references/size-normalized/)
preserve the reviewed pixels and record the adjusted origins. The preview
resampled the existing layers with Lanczos around the registered world anchor.
The packer copies those cells after the run tone pass so the reviewed color
correction is carried into the resized NNE and ENE sprites.
