# Binoculars

Local review draft · Phase 0 and 1 written · awaiting player review before code.
Keep implementation and footage local until the player approves merging.

## Phase 0 — Unit brief

Binoculars is a single unarmed infantry observer for the Barracks faction. Include him in
normal production and the Lab. He scouts for a mixed army and can watch a distant approach
from a trench. Flank the narrow field of view or rush the unarmed observer during pack-up.

**Tooltip** — Scouts 14 tiles in all directions. Press Z to watch a 30° arc out to 28 tiles.
While focused, he sees only 3 tiles around him outside the arc. Cannot attack.

Match Rifleman proportions. Give him short blond hair, no helmet, a WWII desert khaki
shirt and shorts, tall socks, boots, and a team-colored shoulder panel. Oversized dark
binoculars hang in front on a visible neck strap while running. At idle he raises them
and turns repeatedly to scan. Stagger the scans across a group. This motion is cosmetic.
When focused he holds the ordered bearing. Show raising and lowering distinctly, including
inside a trench. Use the standard infantry death treatment. No weapon effects or firing sounds.
Proposed first candidate poses are mid-stride with strap and stationary with lenses at eyes.
Review N/E/S/W in those two poses before expanding or selecting live art. Defer unique audio.

### Draft patch notes

- Train Binoculars at a Barracks after completing a Training Centre for 50 steel and 50 oil.
- Spread observers with a formation move, then Shift+Z to queue a fan of sight cones.
- Unarmed observers stop six tiles from visible enemies on attack-move. Methamphetamines
  improves their speed and Entrenchment lets them dig in.

## Phase 1 — Rules and balance

| Property | Rule |
| --- | --- |
| Production | Standard Barracks queue, completed Training Centre required as for Machine Gunner. Proposed fourth training slot A, 1 supply and 300 ticks (10 s). No new research. |
| Body | Rifleman selection and render dimensions, 9.9 px collision radius, 45 HP, Small armor class, unarmored infantry. Same terrain, damage and status rules. |
| Movement | Normal ground pathing and collisions at 1.6 px/tick, 2.0 with Methamphetamines for existing and future units. |
| Combat | No weapon, damage, attack range, windup, cooldown, target lock, pursuit, retaliation or projectile. Ignore direct attack orders. No work, repair or harvesting actions. |
| Entrenchment | Use Rifleman eligibility, 90 stationary ticks to dig after research, normal vacant trench occupation, protections and exit rules. Scanning and focusing in place preserve digging and occupation. No sight bonus. |
| AI | Opponents can see and target him under ordinary infantry rules. Defer AI production and deliberate cone placement to a later balance pass. |

### Orders and visibility

- Normal sight is a 14-tile disk. Focused sight is the union of a 3-tile disk and a
  28-tile sector within 15° either side of the ordered heading. Include boundaries.
  Apply existing sight blockers and detection rules. Use the same footprint for server
  visibility, client fog and minimap. Never disclose hidden contacts through orders or previews.
- Z or the card button enters aim mode. Preview the disk and sector per observer like AT gun
  arcs. Click to confirm, Esc or right-click cancels the preview. Ignore other selected types.
  Shift+Z appends focus after queued movement and previews from each assigned destination.
  Remember queue intent on keypress. Store a bearing per observer, independent of arrival order.
- Proposed fan control: aim from the group center toward the cursor. Order observers by
  lateral position, breaking ties by ID. Offset headings outward in proportion to lateral
  distance using atan2(lateral offset, forward distance), capped at 60° each way.
  A farther cursor tightens toward parallel. A nearer cursor opens the fan. One observer
  points straight at the cursor. Keep the last valid direction at zero distance.
- Focus is stationary, free and has no cooldown. Raising takes 30 ticks with normal sight
  until completion. Lowering takes 30 ticks with focused sight until completion. Never
  combine both footprints during a transition. Stop lowers and clears the queue. A move,
  attack-move or changed bearing lowers first, then executes. Queued follow-ups proceed
  after setup. Cancel incomplete raising back to normal sight. Repeated orders cannot skip or
  restart lowering. Identical focus orders have no effect. Death clears sight immediately.
- On attack-move check visible enemy units and buildings before moving each tick. Halt at
  six tiles center to center, or immediately if closer. Do not retreat, shoot or auto-focus.
  Proposed behavior is to hold while a visible contact remains within six tiles, then resume
  the route and preserve the queue. Ordinary Move bypasses this check. Other troops continue.

### Review and verification

Proposed defaults to review are production slot, supply and time, fan response, transition
and resume behavior, and the two seed poses. Tune after watching the local WebM.
Verify production gates and parity, exact transition ticks, cone edges and rear blind spot,
fog secrecy, movement speed, trench interactions, stale orders and mixed selection.
Record idle and running close-ups, solo sight changes with enemy reveals, spread and queued
fan aiming at two distances, mixed attack-move and trench use. Hold merge for footage review.
