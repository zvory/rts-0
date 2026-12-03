# Eighteen-round Rocket Truck gameplay art

Derived from the user-reviewed raised sixteen-direction truck and existing rocket source images. No image generation or source repainting. User accepted firing motion on 2026-12-03 and requested gameplay integration with eighteen rounds and existing impacts.

`node scripts/art/pack-rocket-truck-gameplay.mjs [--check]` reproducibly packs nineteen ammunition states for each of sixteen directions. States retain far-to-near prop depth ordering. Front model rank fires first, all six anatomical rails per rank. Crops retain the same world origin and 48-world-pixel chassis fit as the reviewed static atlas. Three pages stay below the 2048 texture limit. `projectile.png` is the existing east rocket aligned horizontally at the reviewed shorter/thicker proportions; flight rotates that image along its tangent.

Normal rendering selects page/state from the server's existing public, visibility-gated rocketRackCount. The client never schedules shots or damage. Actual MortarLaunch events initiate flights from the corresponding visible rack attachment, with an event-origin fallback if the shooter snapshot is absent. Existing Mortar impact, damage, decal, timing and fog ownership remain unchanged. Cosmetic trajectories reuse the original authoritative impact position and duration.

Verification includes all 304 frame routes, 288 slot pivots and continuous slide/flight endpoints, exact eighteen server launches and impacts, prior mortar-impact pixel commands, source palette/alpha preservation and bounded textures. Gameplay capture uses the normal server Barrage command in an authored Lab scene, not the standalone canvas motion study.
