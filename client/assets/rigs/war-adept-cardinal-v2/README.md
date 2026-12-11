# War Adept fitted kabuto cardinal sprites

On December 11, 2026, the user approved this cardinal idle and combat-ready set
in its in-game preview and asked to integrate it. Both rows face north, east,
south, and west. The unranked War Adept uses this page for stationary poses.
Movement, strike animations, and the War Master use their existing pages.

[The raw sheet](references/source.png) was generated in one ImageGen pass from
the [55° model pose guide](references/cardinal-guide.png), with existing
[Sword Disciple](references/sword-diagonal.png),
[Bow Disciple](references/bow-diagonal.png), and
[Rifleman](references/rifle-diagonal.png) northeast and southwest reference
frames from the game assets. See the
[exact prompt](references/imagegen-prompt.txt).

The [planted idle](references/planted-idle.glb) and
[combat-ready](references/attack-ready.glb) KinemIQ models have the fitted
kabuto, flared neck plates, layered collar armor, and plain shoulder plates.
The [model authoring script](references/build-model.mjs) can regenerate the
posed GLBs and upstream renderer JSON with Three.js 0.187.0 installed.

Run `node scripts/art/pack-war-adept-cardinal-v2.mjs` to reproduce the
runtime atlas, or add `--check` to verify it. The packer uses the reviewed
soft Gaussian filter, palette layers and registered world scale. Per-frame
origins retain the full spear while keeping its unit's anchor fixed.
