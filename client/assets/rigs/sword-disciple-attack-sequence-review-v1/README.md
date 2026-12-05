# Approved Sword Disciple 3 → 4 → 5 → 6 attack sequence

The user approved the actual fixed-anchor, eight-heading sequential game preview and
requested integration. `approval.json` records exact source/runtime hashes and scope.
The historical `review`/`candidate` directory names and original capture manifests are
retained as provenance; their generation-time status predates this later approval.

Experimental Graphics plays the four approved poses once on actual `warrior_sword`
feedback, on the existing 720ms presentation clock (180ms per pose), then returns to
normal idle/run. This is a partial four-snapshot attack, not the entire source clip.
There is no time-driven attack loop and an attack order alone does not invent a strike.
Combat rules, damage timing, normal graphics, other units and occupied-trench fallback
are unchanged. No new running artwork is included.

## Sources and reproduction

The four component directories retain their untouched ImageGen outputs, exact prompts,
ordered image references, model/pose/camera guides and material packers. Model snapshots
come from the same rigged `Sword_slash` at 0.2, 0.3, 0.4 and 0.5 seconds, respectively.
Source-resolution fixed/paint processing is preserved from the reviewed component packs.

Run from the repository root after `npm ci`:

```sh
node client/assets/rigs/sword-disciple-attack-sequence-review-v1/authoring/combine.mjs
```

The combiner preserves the exact reviewed 1536×1152 runtime material atlases: 16 old
idle/run cells, then eight cells for each of the four attack phases. The first sixteen
cells have only transparent padding relative to the cardinal family; their source
pixels, visible bounds, ground origins, physical scale and world offsets are unchanged.
The renderer's `phase-major` firing layout follows these rows on the real recoil clock.

Model-derived contact pairs retain their original foot dimensions and spacing. Each
pair is translated to a detected planted boot sole, matched to the closest projected
model ball-of-foot; `generated/registration.json` records the landmark, model bone,
translation and measurement uncertainty for every attack cell. No body pixels, pivots
or sizes are adjusted to conceal generated pose differences. Idle/run contact ellipses
keep their previous ground orientation. The existing projected shadow proxy remains.

`authoring/capture.mjs` and `review/capture.json` document the historical local review:
250ms per pose, one stationary entity, fixed camera and eight headings. That forced-frame
profile/hook is deliberately absent from production. Live integration is verified with
real attack orders through Experimental Graphics without any visual profile overrides.
