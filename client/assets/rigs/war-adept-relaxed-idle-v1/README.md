# War Adept relaxed idle

Sixteen planted-spear headings, clockwise from north. The user approved the
set on December 12, 2026. It uses the same
[KinemIQ planted-idle model](../war-adept-black-steel-v1/references/planted-idle.glb)
as the previous War Adept. Two built-in ImageGen requests each rendered
eight headings at the 55° pose-guide angle.

- [North through SSE](references/candidate-0.png) used [guide 0](references/guide-0.png).
- [South through NNW](references/candidate-1.png) used [guide 1](references/guide-1.png).
- Both used the [style reference](references/style.png), which pairs the
  previous NE idle with three dark combat-ready views. The [prompts](references/prompts.txt)
  record both heading orders and transparent-background settings.

The individual [model views](references/kinemiq/) and
[registration](references/registration.json) record the projected
positions and scales. The packed version uses fifteen new views and
keeps the previous NE silhouette with a cooler tone. The
[tone report](references/tone-report.json) records the adjustments for
each heading against the dark ready set. The
[frame origins and bounds](references/origins.json) register the visible
art at the existing world anchor.

Run `node scripts/art/pack-war-adept-relaxed-idle.mjs --check` to check all
three packed layers against their reviewed decoded pixels. Omitting
`--check` rebuilds the layers from the sources. The War Adept uses this
page during relaxed idle and keeps a separate page for combat-ready.
