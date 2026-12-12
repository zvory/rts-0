# War Adept cardinal seed

The user approved the in-game WebM showing this specific eight-cell sprite
sheet on December 10, 2026, then requested its integration. Approval covers
the four idle and ready facings of the unranked War Adept. Its run and strike
still use the existing War Adept animations. The War Master retains its own art.

The upper row is planted idle and the lower row is combat-ready. Each runs
north, east, south, west. The approved art is the original transparent ImageGen
output in [references/source.png](references/source.png). The exact
[ImageGen prompt](references/imagegen-prompt.txt) accompanied the
[model-derived cardinal guide](references/cardinal-guide.png) and the
[Bow Disciple style reference](../bow-disciple-full16-candidate-v1/references/approved-cardinal-idle-crop.png).
The guide uses the game's 55° overhead camera. The model spear is 2.55 m long
in idle and at the ready.

The [planted idle](references/planted-idle.glb) and [combat-ready](references/attack-ready.glb)
models use the KinemIQ mannequin and the `Idle_relaxed` and `Idle_with_a_sword`
clips sampled at 0.1 seconds. The ready model adds authored arm IK and turns
the body relative to the horizontal spear. Both models include the revised
armor, magenta team paint areas, and unadorned spear.

Run `node scripts/art/pack-war-adept-cardinal.mjs` to reproduce the runtime
neutral, fixed and paint pages. Pass `--check` to verify them. The atlas uses
authored cell origins and one shared world scale matching the approved Lab
preview. The renderer applies the team palette through the existing fixed and
paint compositor. The shoulders and helmet crest carry the paint mask.
