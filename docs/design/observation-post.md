# Observation Post

Kriegsia Resource Depots can install one rooftop Observation Post after Field Fortifications.
Use the lower-left command-card button (Z). Installation costs 100 steel, takes 15 seconds in
the depot queue, and grants a 30-tile circular sight radius. The depot retains its HP and
footprint. Engineers retain Barbed Wire and Tank Trap construction.

The standalone tower listed below is the historical design and remains available to fixtures.

## Reviewed brief and rules (Phases 0 and 1)

The user approved the canvas-tower appearance and authorized implementation and merge after
specifying the final cost and construction duration. Final name: **Observation Post**. Kriegsia
workers build it from the **basic structures** menu, after a completed **Training Centre** and **Fortifications** research.
Description: "Reveals a circular area through buildings. Fragile, unarmed observation tower."

It trades resources and a vulnerable fixed position for map awareness. Enemy fire can remove
its vision cheaply; it has no weapon, production, research, resource storage, aura or supply benefit.

| Property | Final rule |
| --- | --- |
| Cost | 100 steel, 0 oil |
| Construction | 15 seconds (450 ticks at 30 Hz) |
| Health | 100 HP |
| Armor | Unarmored |
| Sight | 30-tile circular radius centered on the post; sees through buildings |
| Placement/collision | 2x2 tiles; ordinary land-building validation and ground blocking |
| Appearance | Approved thin steel tower, rough plank deck, team-tinted canvas; about 5 tiles tall |
| Prerequisite | Completed Training Centre and Fortifications research |
| Builder/menu | Kriegsia Worker, basic structures (default grid key S) |

Routine lifecycle defaults follow existing non-producing worker buildings: normal construction,
cancellation/refunds, repair, deconstruction, damage/death removal and remembered-building fog.
No capture, upgrade, transformation, special death spawn, or special immunity. Its physical height
does not bypass terrain; sight ignores buildings, while ordinary terrain, smoke, elevation modifiers and visibility
filtering apply. Construction uses the standard incomplete-building sight policy. Owner/team vision
uses normal destruction/lingering-sight behavior. No new snapshot fields, information leaks or per-frame reveal effects.
No dedicated AI build strategy is added; faction availability and normal targeting include the kind.

The two-tile placement plot contains a slender base rather than forcing the legs to its corners.
Uniform doubled artwork preserves the approved model proportions (approximately 5.3 tiles tall).
Canvas alone is a shaded team material; steel and wood keep fixed colors. Shadow geometry derives
from the same model, with any integration limitations documented alongside assets.

## Implementation checklist

- [x] Phase 0: purpose, faction, creation, tradeoff and appearance reviewed in chat.
- [x] Phase 1: final cost, time, health, armor, footprint, sight and prerequisite reviewed in chat;
      ordinary lifecycle defaults recorded above.
- [x] Register kind, mirrored rules, wire vocabulary and worker menu.
- [x] Integrate approved source art with canvas team tint, scale, anchor and shadow.
- [x] Verify construction/prerequisite, sight removal, unarmored damage and ordinary lifecycle routing.
- [x] Focused rules, protocol, rendering, asset and construction checks completed.

Delivery uses the owned PR workflow; merge and authoritative CI status are tracked in GitHub.

Future tuning is deferred to playtests; no unresolved number blocks implementation.
