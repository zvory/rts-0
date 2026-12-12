# War Adept blackened-steel running keyframes

The user selected the +25% preview for the eight running keyframes on
December 11, 2026. The live page holds one painted frame per heading and
keeps the existing strike animation. The eight poses face clockwise from
north and use KinemIQ's `Run_jog_forwards` at 0.300 seconds.

[ImageGen source](references/source.png) came from a single generation with
the [55° run pose guide](references/run-guide.png), [Sword Disciple](references/sword-diagonal.png),
[Bow Disciple](references/bow-diagonal.png), and [Rifleman](references/rifle-diagonal.png)
as inputs. The [exact prompt](references/imagegen-prompt.txt),
[pose builder](references/build-model.mjs), and [posed model](references/run-key.glb)
retain the source context.

Run `node scripts/art/pack-war-adept-black-steel-run.mjs --check` to verify the
generated pages. The pack selects the approved 1.25× raster scale, uses the same
soft Gaussian filter and fixed/team-paint separation as the Lab, and preserves
the reviewed frame origins. The 400-pixel cells give the northwest spear and
the other silhouettes room around their complete extents.
