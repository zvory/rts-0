# Approved combined Panzerfaust animation family

The user approved the combined eight-view Lab on 2026-11-30 and requested merging
that displayed set. `approval.json` records the reviewed profile, checkout and exact
source/runtime hashes. Experimental graphics now selects these same two pages in
normal matches, including launcher recovery and spent loadout. The opt-in
`panzerfaust-rifleman-motion` Lab retains the reviewed setup. Earlier candidate status
in source requests and generated metadata is historical provenance, not the current
approval decision.

Approval includes the displayed limitations: diagonal idle holds a passing run pose;
diagonal launcher and spent actions retain nearest-cardinal frames; unsupported
intermediate headings snap to the nearest authored view. It does not approve the
rejected twelve-direction family, new raw generation sheets, or a complete sixteen-view
animation. New generated replacements remain authoring-only until user review.

User requested reuse of the actual Rifleman animation rather than custom primitive mannequin motion. Source: rifleman-c-intermediate-cartoon-v1/references/authoring/rifleman-animated.glb, with the unchanged Running_HoldingRifle and Ranged_2H_Shooting clips used by the Rifleman authoring workflow. This does not use infantry-animation-poses.mjs or the custom Panzerfaust four-phase leg rotations.

A rigid launcher attachment is parented to the existing chest bone. No bone positions, rotations, scales, skin weights or animation tracks are edited. The guide renderer asserts that adding the attachment leaves the skeleton unchanged. Model and clip hashes, source frame indices and times are saved in references/guide-manifest.json. Frames are rotated into NE, SE, SW and NW views at the original 55-degree camera elevation. One common crop and scale covers all 32 running/shooting cells, with source clipping checks. Muzzle flash is disabled in guide images.

Each image generation uses only the corresponding Rifleman-motion guide and matching cardinal Panzerfaust activity sheet. Exact requests and reference hashes are retained. Those requests were initially authoring-only candidates; the later displayed-family approval above supersedes that historical status.

Reproduce guides with node scripts/art/build-panzerfaust-rifleman-motion-guides.mjs. It reuses the original Rifleman authoring renderer and GLB, with its existing Three.js runtime under /tmp/rts-human-model-tools/node_modules/three (and Chrome).

Local review Lab: `panzerfaust-rifleman-motion` uses loaded four-diagonal run/rifle candidates at the shared 0.5 world-units-per-texel density. Idle holds a passing running pose; launcher and spent-loadout sequences retain nearest-cardinal placeholders. It does not route through rejected twelve-direction sheets.

Combined review update: the same Lab profile now routes the original cardinal atlas and the new diagonal atlas as one eight-view family. Both rows are present in the saved setup. Unsupported intermediate angles snap within this family.
