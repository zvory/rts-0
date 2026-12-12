# War Adept eight-direction stationary sprites

The approved idle and combat-ready poses now cover all eight compass headings.
The first eight frames are idle, followed by eight combat-ready frames. Each
group starts at north and proceeds clockwise by 45°. The approved cardinal
frames from [war-adept-cardinal-v2](../war-adept-cardinal-v2/README.md) are copied
pixel for pixel. Movement, strikes, and the War Master use their existing art.

The user approved the diagonal frames on December 11, 2026, after reviewing one
clockwise rotation WebM alongside the existing reference units. The diagonal
[sprite sheet](references/source.png) came from a single ImageGen pass using the
[55° diagonal pose guide](references/diagonal-guide.png) and the same archived
[Sword Disciple](../war-adept-cardinal-v2/references/sword-diagonal.png),
[Bow Disciple](../war-adept-cardinal-v2/references/bow-diagonal.png), and
[Rifleman](../war-adept-cardinal-v2/references/rifle-diagonal.png) northeast and
southwest sprite references as the cardinals. The
[exact prompt](references/imagegen-prompt.txt) accompanies the raw output.
The guide uses the same fitted kabuto models as the cardinal set.

Run `node scripts/art/pack-war-adept-eight.mjs` to rebuild the runtime atlas, or
use `--check` to verify it. The diagonal source uses the reviewed 0.79 pack scale,
soft Gaussian filter, per-frame origins, and separate neutral, fixed-color,
and team-paint layers.
