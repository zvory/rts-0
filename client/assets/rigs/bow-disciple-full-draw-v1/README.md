# Bow Disciple cardinal full-draw hold

The user approved the four generated **raw** full-draw views on 2026-12-06 and
requested their integration: “Great well that looks good. ... let’s have a subagent
merge these”. `approval.json` binds that decision to the exact source image hash.

The `bow-full-draw-cardinal` Lab visual profile displays these four static holds for
`bow_novice`. North/east/south/west are authored; other headings snap to their nearest
cardinal. Every activity displays the same directional hold so it can be inspected
without triggering combat. This does not implement draw, release, locomotion, new
attack timing, or normal-match graphics. Existing normal-match bow art is unchanged.
No unapproved running or diagonal sources are included.

## Source and provenance

- `sources/cardinal-full-draw.png` is the untouched successful built-in image output.
- `prompts/successful-attempt.txt` is the exact successful prompt. Reference 1 was
  `references/full-draw-cardinal-guide.png`; reference 2 is retained as
  `references/character-style-reference.png`.
- The model pose is the user-selected final `bow_notch` sample at **1.1 seconds**.
  Source clips/mannequin are CC0 KinemIQ/Quaternius; their provenance is retained.
- `references/yumi-kit/source.glb` is the downloaded CC0 plain-wood Japanese yumi kit.
  `authoring/model.html` selects its `PW_*` meshes at the original firing grip. Its
  original string is replaced by two straight segments meeting the right palm.
  Wooden limbs are not physically deformed. This is a contact guide, not a physical
  simulation of bow tension. Idle midpoint carry is a different authoring state.
- The guide fixes the camera at 55 degrees above ground / 35 degrees from vertical.
  The male source mannequin is the user's authorized geometry fallback; only the
  generated woman is used by the Lab profile.

## Packing and remaining review

`authoring/pack.mjs` uses the existing connected-component cleanup and magenta material
mask at source resolution, then premultiplied area reduction. The white top stays in
the fixed layer. It writes 640×160 fixed/paint/neutral atlases, explicit frame metadata
and registration data. All four directions use **one shared .18 source reduction and
.5 world scale**, without stretching or per-heading fitting. The manually annotated
crown/pelvis/sole body landmarks exclude the bow; they are provisional measurements
with ±8-source-pixel uncertainty, not exact model-corrected scale approval.

Raw-art approval does not approve this new packing, physical scale, or live appearance.
The Lab profile is deliberately the next review surface. The visible sprite bottom
is renderer-aligned to the unchanged selection-oval bottom. Body and authoritative
world coordinates remain fixed. No model-derived drawn-bow shadow exists yet; the
Lab profile suppresses native shadows rather than displaying a mismatched caster.
Do not promote this partial family to normal gameplay until scale, shadows and the
remaining direction/state plan have been reviewed.

## Rebuild

From the repository root after `npm ci --ignore-scripts`:

```sh
node client/assets/rigs/bow-disciple-full-draw-v1/authoring/pack.mjs
node client/assets/rigs/bow-disciple-full-draw-v1/authoring/pack.mjs --check
```

The optional model-guide capture requires Chrome and an installed `three@0.170.0`:

```sh
BOW_REVIEW_THREE=/path/to/three CHROME=/path/to/chrome node client/assets/rigs/bow-disciple-full-draw-v1/authoring/render-guides.mjs
```

That capture owns and closes its temporary localhost server/browser and writes into
`target/bow-full-draw-guides`. It is not a persistent preview server.
