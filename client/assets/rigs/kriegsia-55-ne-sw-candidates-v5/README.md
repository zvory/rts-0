# Per-unit NE/SW candidates, pass 5

NE/SW appearance approved by the user on 2026-11-29; see approval.json. Seven built-in
image_gen calls total: one per unit, both headings in each call. No revisions or further
headings generated. These pairs are archived references only. They are not selected by
the normal or experimental graphics renderer. The user authorized merging this archive
on 2026-11-29 while deferring the known Scout machine-gun alignment issue.
Task branch rebased on origin/main before this generation pass; commit recorded in
generation-results.json.

Each prompt in prompts/ records exact text and input order: assembled 3D pair, existing
production art, and a crop from an original in-game capture. In-game reference originals
are in output/kriegsia-55-v5-original-reference/. They were captured before the latest
rebase; that rebase brought in the separate infantry-animation work. No isolated-part
3D image was supplied to image generation. Primitive models and camera manifests are
under references/<unit>/. Worker shovel dimensions were reduced 25 percent about its
shoulder before posing. Final source sheets remain untouched in sources/<unit>-sheet.png.

Tank sheet: hull, then connected turret/barrel. Scout: body, then pedestal/MG.
Command car, mortar, rocket truck and worker: assembled pairs. AT requested carriage
and separate recoil, but output first row includes the barrel. Therefore this preview
uses the assembled first row, with no duplicate barrel overlaid. The second-row recoil
candidate is preserved in the raw source. AT component separation is unresolved.

Actual in-game captures are in output/kriegsia-55-v5-review/ from the worktree root:
vehicles.png; support-and-worker.png; katyusha-and-independent-weapons.png.
Yellow arrows show requested body heading, cyan independent weapon heading. Player 1
recolors magenta source paint blue. All three final captures reported ready, no renderer
errors. The first attempted capture after rebase had incomplete preview installation;
it was superseded by the successful complete installation and final evidence.json.

Packing: 9 component pairs / 18 views, uniform image scaling, explicit tank ring and
Scout pedestal contact landmarks. No bitmap heading rotation or stretch. Mortar uses
14 world pixels per modeled metre; worker hair-to-boot span is 44.3 world pixels.
Technical checks found no clipped packed pixels; team-mask alpha reconstruction error
is at most 1/255. These checks do not approve appearance or directional accuracy.

Reproduce from the task worktree using Node:

```sh
node scripts/art/prepare-kriegsia-angle-v5-preview.mjs
node scripts/art/pack-kriegsia-angle-v5.mjs
node scripts/art/install-kriegsia-angle-v5-preview.mjs
node scripts/art/capture-kriegsia-angle-v5.mjs
```

The install step temporarily patches renderer sources. Restore from
review/source-backups.json, then remove client/src/renderer/rigs/kriegsia_angle_preview.js
and review/source-backups.json. The installer checks all patch points before writing,
keeps recovery sources before installation, and refuses to overwrite an existing preview
or backup. Capture tools shut down Interact even if capture fails.
The delivered preview module is archived in review/preview-module.js. The original
worktree also retained a local preview-client.patch; it is not part of this archive.
Tracked source restoration and Interact shutdown were completed after final capture.
