# War Adept blackened-steel cardinal idle and ready

The user approved north, east, south, and west idle and combat-ready after
playing the blackened-steel Lab on December 11, 2026. The runtime atlas replaces
those eight cardinal frames and retains the prior [eight-direction
atlas's](../war-adept-eight-v1/README.md) diagonal stationary pixels and origins.
Movement, strikes, and the War Master continue to use their existing assets.

The [raw sprite sheet](references/source.png) came from one ImageGen pass
using the [55° pose guide](references/cardinal-guide.png) and the existing
[Bow Disciple](references/bow-diagonal.png), [Sword Disciple](references/sword-diagonal.png),
and [Rifleman](references/rifle-diagonal.png) northeast and southwest sheets.
The [exact prompt](references/imagegen-prompt.txt), authored model script, and
posed models are stored alongside the inputs. The generated sheet's browns
were replaced with a charcoal and blackened-steel palette through the model
and prompt for this pass.

Run `node scripts/art/pack-war-adept-black-steel.mjs` to rebuild the runtime
atlas or add `--check` to verify it. The cardinal pack uses the reviewed 0.77
scale and soft Gaussian filter. Idle origins move up 30 atlas pixels and the
north, east, and west combat-ready origins move up 10 atlas pixels to leave
room for the complete silhouettes. The frame-origin offsets preserve each
sprite's world anchor. Separate fixed-color and team-paint layers preserve
player coloring.
