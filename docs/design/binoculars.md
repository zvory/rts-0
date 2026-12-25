# Binoculars

## Rifleman research

The Training Centre researches Binoculars for 75 steel and 75 oil over 600 ticks
(20 seconds). Existing and future Riflemen of the researching player gain 14 tiles
of ordinary vision, up from 11. They can press Z to focus. In this stance the
left hand lifts the binoculars to the face while the right hand keeps the rifle.
Riflemen resume firing after lowering the binoculars. A direct Attack order
lowers them before the Rifleman engages.

The standalone observer remains available through Lab spawning and stored setups.
The Barracks and Auto-Build no longer offer it.

## Standalone Lab observer

Binoculars is a single unarmed infantry observer retained in the Lab. He scouts for a mixed army and can watch a distant approach
from a trench. Flank the narrow field of view or rush the unarmed observer during pack-up.

**Tooltip** — Scouts 14 tiles in all directions. Press Z to watch a 30° arc out to 28 tiles.
While focused, he sees only 3 tiles around him outside the arc. Cannot attack.

Match Rifleman proportions. Give him short blond hair, no helmet, a British WWII desert uniform with a
short-sleeved khaki shirt, shorts, tall socks and ankle boots. Team color belongs on the
crossbody strap and the binocular barrels. Oversized binoculars hang in front on a visible
neck strap while running. When he stops, he raises them and holds his last heading.
After 20–22 seconds idle he makes one five-second turn, returning to that heading.
These cosmetic turns repeat every 20 seconds, staggered across a group.
When focused he holds the ordered bearing. Show raising and lowering distinctly, including
inside a trench. Use the standard infantry death treatment. No weapon effects or firing sounds.
## Phase 1 — Rules and balance

| Property | Rule |
| --- | --- |
| Availability | Lab spawning and stored setups. |
| Body | Rifleman selection and render dimensions, 11.88 px collision radius, 45 HP, Small armor class, unarmored infantry. Same terrain, damage and status rules. |
| Movement | Normal ground pathing and collisions at 1.6 px/tick, 2.0 with Methamphetamines for existing and future units. |
| Combat | No weapon, damage, attack range, windup, cooldown, target lock, pursuit, retaliation or projectile. Ignore direct attack orders. No work, repair or harvesting actions. |
| Entrenchment | Use Rifleman eligibility, 90 stationary ticks to dig after research, normal vacant trench occupation, protections and exit rules. Scanning and focusing in place preserve digging and occupation. No sight bonus. |
| AI | Opponents can see and target him under ordinary infantry rules. Defer AI production and deliberate cone placement to a later balance pass. |

### Orders and visibility

Both the Lab observer and researched Riflemen use these focus rules. The observer
alone uses six-tile standoff on attack-move and cosmetic idle scanning.

- Normal sight is a 14-tile disk. Focused sight is the union of a 3-tile disk and a
  28-tile sector within 15° either side of the ordered heading. Include boundaries.
  Apply existing sight blockers and detection rules. Use the same footprint for server
  visibility, client fog and minimap. Never disclose hidden contacts through orders or previews.
- Z or the card button enters aim mode. Preview the disk and sector per observer like AT gun
  arcs. Click to confirm, Esc or right-click cancels the preview. With AT guns selected, use the [shared setup fan](protocol.md) and their distance controls instead. Otherwise ignore other selected types.
  Shift+Z appends focus after queued movement and previews from each assigned destination.
  Remember queue intent on keypress. Store a bearing per observer, independent of arrival order.
- Fan control — aim from the group center toward the cursor. Offset each heading outward by lateral
  distance using atan2(lateral offset, forward distance), capped at 60° each way.
  A farther cursor tightens toward parallel. A nearer cursor opens the fan. One observer
  points straight at the cursor. Ignore zero-distance commands.
- Focus is stationary, free and has no cooldown. Raising immediately narrows peripheral sight
  to 3 tiles. The cone grows from 14 to 28 tiles over 30 ticks, reaching 21 at tick 15.
  Round forward reach down to whole tiles. Lowering takes 30 ticks with focused sight until completion. Never
  combine both footprints during a transition. Stop lowers and clears the queue. A move,
  attack-move or changed bearing lowers first, then executes. Queued follow-ups proceed
  after setup. Cancel incomplete raising back to normal sight. Repeated orders cannot skip or
  restart lowering. Identical focus orders have no effect. Death clears sight immediately.
- On attack-move check visible enemy units and buildings before moving each tick. Halt at
  six tiles center to center, or immediately if closer. Do not retreat, shoot or auto-focus.
  Hold while a visible contact remains within six tiles, then resume
  the route and preserve the queue. Ordinary Move bypasses this check. Other troops continue.

### Review and verification

The observer uses the animated Rifleman GLB with its original face, gait
and boots. Separate shorts hems follow the thighs, leaving the knees exposed. Both
hands follow the twin barrels, with articulated straps from the collar. The command
portrait uses the same equipped model. The equipment glyph is for icon consumers only.
Generated sprite work and bespoke sounds remain deferred. The local Lab capture uses Crossroads
in team vision for the solo and fan demonstrations. The formation travels first, then promotes
the queued focus order. Attack-move and the close-up comparison use full vision.

Run the Binoculars client contracts for research, Z targeting, vision and the one-handed rig pose.
Run the simulation tests filtered to binoculars for the research gate, transition timing,
fog boundaries, entrenchment and observer standoff.
