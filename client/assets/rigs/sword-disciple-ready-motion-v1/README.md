# Sword Disciple approved running and nearby-enemy guard family

The user approved the four-phase running cycle and then the eight new raised-sword ready views plus the actual combat behavior, requesting integration. [Approval and exact hashes](approval.json) retain that scope. Source references/prompts/mannequin/license and the original intermediate24 ready atlas remain in [the ready source family](../sword-disciple-ready-candidate-v1/README.md).

The80 cells use192px squares, eight columns,1536×1920 total:

- 0..7: unchanged relaxed lowered idle, N NE E SE S SW W NW.
- 8..39: unchanged four run phases3/5/8/10 per heading, direction-major,5fps.
- 40..71: unchanged actual sword phases3/4/5/6, phase-major, existing720ms feedback.
- 72..79: approved held sword-ready stance in the same eight headings.

Stopped Sword Disciples show the ready view only between strikes when their current server-authored enemy unit target is live, normally visible, and within melee reach plus eight world pixels of visual tolerance. Running and strike feedback keep priority. No proximity-based targeting, attack command, damage timing or server rule is added. Hidden/stale/dead/friendly/non-unit/far targets and HP-only/partial reveals do not activate it. Renderer-owned full visible records are used, never the worker's XY compatibility cache. Other units, classic graphics and trenches keep their existing routes.

The existing selection-oval bottom calibration applies to every frame. The first72 source pixels, origins, bounds, scale, contacts and contact orientations remain exact. New guard views retain their user-approved calibration and model foot contacts. [Packing](authoring/combine.mjs) and [mapping](generated/registration.json) are deterministic; `node client/assets/rigs/sword-disciple-ready-motion-v1/authoring/combine.mjs --check` verifies current outputs without rewriting. The production metadata module has no review timeline/profile fields.
