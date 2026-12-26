//! Jeff's AI V1.1's home Anti-Tank Gun battery (`atbat=1` in `JEFF_V11_LINE`, testing, off).
//!
//! The AT gun review (2026-12-14/16) found two guns that turn toward the Tank they see paying back
//! about +1,450 Steel-equivalent a long game against human Tank pushes, for a 6 s median delay to
//! the next Tank, while guns that never turn paid back little (+235) and guns without Tanks lost.
//! So the battery is small and stands behind the front Depot, beside the Tanks, not in their place.
//!
//! - **Trigger**: from `atfrom` (4:00), once an enemy Tank has been seen and two Depots and the
//!   Engineering Complex stand, a Steelworks goes up on a Steel float (a Steelworks and a Tank in the
//!   bank, the Steelworks' Oil too).
//! - **Guns**: the Steelworks keeps `atn` (2) guns, never more than Jeff has Tanks, and rebuilds
//!   lost ones up to `atmax` (6) in a game. They train ahead of the other production.
//! - **Post**: `atback` (6) tiles behind the front Depot (the finished Depot fewest walking steps
//!   from the enemy start), `atsp` (3) tiles apart, across the enemy's walk in. Each sets up facing
//!   down that walk (range 22, arc +-20 degrees).
//! - **Turning** (`atturn`, on): a gun with no enemy Tank in its arc re-faces toward the nearest
//!   enemy Tank in range outside it, at most every `atgap` (8) s: 1 s teardown and 4 s setup. With no
//!   Tank seen near for `RESET_TICKS` it turns back down the walk.
//! - **Moving**: when the front Depot changes the guns walk to the new post, but not while an enemy
//!   Tank is near them.
//! - **Holding** (`athold`, off): with an enemy Tank near, a gun packs up or keeps walking only if
//!   the Tank will shoot other things first, the gun can get out of its reach in time, and the
//!   battery has nothing it can kill now or soon. Otherwise it stays set up, or stops and sets up.
//! - **Tank lead** (`atlead`, off): no Steelworks while Jeff has `atlead` more Tanks than the
//!   different enemy Tanks seen in the last `atleadmem` (180) s. Against Pressure AI on Wald des Todes the battery's
//!   Steelworks went up at 6:35 with Jeff 6 Tanks to 1, pushed the third Depot from 7:10 to 7:54,
//!   and Pressure rebuilt from 1,655 army at 8:00 instead of falling at 10:27.

use super::nat_guns::{descend, enemy_start};
use super::*;
use crate::ai_core::decision::geometry::{clamp_to_map, dist2, normalized_direction, squared};
use crate::ai_core::observation::AiEntityState;
use rts_rules::math::GameplayMath as _;
use rts_sim::game::command::SimCommand as Command;

/// Deployed AT gun range and half its arc.
const RANGE_TILES: f32 = 22.0;
const HALF_ARC_RAD: f32 = 20.0 * std::f32::consts::PI / 180.0;
/// Walking steps from the front Depot toward the enemy that set the way it comes in.
const WALK_STEPS: u32 = 14;
/// The default facing point stands this far out from the post, down the walk.
const FACE_OUT_TILES: f32 = 20.0;
const ON_SLOT_TILES: f32 = 1.5;
const REORDER_TICKS: u32 = config::TICK_HZ * 6;
/// No turning back to the default facing until no enemy Tank was seen this near for this long.
const RESET_NEAR_TILES: f32 = 30.0;
const RESET_TICKS: u32 = config::TICK_HZ * 20;
/// Turning back only past this much off the default facing.
const RESET_OFF_RAD: f32 = 30.0 * std::f32::consts::PI / 180.0;
/// No walking to a new post while an enemy Tank was seen this near a gun this recently.
const MOVE_SAFE_TILES: f32 = 26.0;
/// A post this far from the gun's current one counts as a new post.
const NEW_POST_TILES: f32 = 4.0;

fn param(name: &str, default: f32) -> f32 {
    crate::ai_core::profiles::jeff_v1_1_param(name).unwrap_or(default)
}
fn guns() -> usize {
    param("atn", 2.0).max(0.0) as usize
}
fn max_trained() -> u32 {
    param("atmax", 6.0).max(0.0) as u32
}
fn from_tick() -> u32 {
    (param("atfrom", 240.0).max(0.0) * config::TICK_HZ as f32) as u32
}
fn back_tiles() -> f32 {
    param("atback", 6.0)
}
fn spacing() -> f32 {
    param("atsp", 3.0)
}
fn turning() -> bool {
    param("atturn", 1.0) > 0.0
}
fn turn_gap() -> u32 {
    (param("atgap", 8.0).max(0.0) * config::TICK_HZ as f32) as u32
}
/// Extra Steel past a Steelworks and a Tank before the Steelworks goes up.
fn float_steel() -> u32 {
    param("atfloat", 0.0).max(0.0) as u32
}
/// `atoil` (on): the Steelworks and each gun wait for a bank that covers a Tank besides.
fn float_only() -> bool {
    param("atoil", 1.0) > 0.0
}
/// `athome` (on): the battery stands behind the front one of the two Depots nearest the main,
/// not at a far base (on Classic the guns walked to a third base and died on the way).
fn home_only() -> bool {
    param("athome", 1.0) > 0.0
}
/// `atfollow` (testing, off): the battery stands `atfback` tiles behind Jeff's lead Tank (fewest
/// walking steps from the enemy start) among those within `atnear` tiles of a finished Depot, and
/// moves only when that point is `atrepost` tiles from where it stands. At home, 6 tiles behind
/// the front Depot, deployed guns had an enemy Tank within range for 36 of 3,556 s against Pressure
/// AI: 63% of what Pressure's Tanks hit is Jeff's Tanks, a median 10 tiles from the nearest one and
/// 35 from the home post. Replayed over 12 games, this post covers 26% of Pressure's Tank damage
/// (home 15-18%), guns ready 79% of the time, 3-4 moves a game.
fn follow() -> bool {
    param("atfollow", 0.0) > 0.0
}
fn follow_back() -> f32 {
    param("atfback", 8.0)
}
fn follow_near() -> f32 {
    param("atnear", 25.0)
}
fn move_gap() -> u32 {
    (param("atmovegap", 30.0).max(0.0) * config::TICK_HZ as f32) as u32
}
fn repost_tiles() -> f32 {
    param("atrepost", 20.0)
}
/// No walking to a new post while an enemy Tank was seen near a gun this many seconds ago.
fn hold() -> bool {
    param("athold", 0.0) > 0.0
}
/// How far ahead (s) `athold` counts the battery's shots when asking what it can kill.
fn hold_horizon() -> u32 {
    (param("athor", 10.0).max(0.0) * config::TICK_HZ as f32) as u32
}
/// An enemy Tank this far (tiles) past gun range and closing counts as coming into range soon.
fn soon_tiles() -> f32 {
    param("atsoon", 4.0).max(0.0)
}
fn safe_ticks() -> u32 {
    (param("atsafe", 15.0).max(0.0) * config::TICK_HZ as f32) as u32
}
/// `atlead` (testing, 0 = off): the Tank lead over the enemy that holds back the Steelworks.
fn lead_gate() -> usize {
    param("atlead", 0.0).max(0.0) as usize
}

/// How long (s) an enemy Tank seen once counts toward the enemy's Tanks for `atlead`.
fn lead_memory_ticks() -> u32 {
    (param("atleadmem", 180.0).max(0.0) * config::TICK_HZ as f32) as u32
}

/// The enemy's Tanks as far as Jeff knows: different enemy Tanks seen within `atleadmem`, or the
/// most seen together lately if more. A Tank killed still counts until it ages out, so the count
/// errs toward building the battery.
fn enemy_tanks_known(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    tank_ids: &BTreeMap<u32, u32>,
) -> usize {
    let since = observation.tick.saturating_sub(lead_memory_ticks());
    let mut ids: BTreeSet<u32> = tank_ids
        .iter()
        .filter(|(_, seen)| **seen >= since)
        .map(|(id, _)| *id)
        .collect();
    ids.extend(
        observation
            .visible_enemies
            .iter()
            .filter(|e| e.kind == EntityKind::Tank && e.hp > 0)
            .map(|e| e.id),
    );
    ids.len().max(memory.recent_enemy_tanks())
}

/// Whether Jeff is far enough ahead on Tanks (`atlead`) that the battery's spend would only slow
/// him down: his finished Tanks against the enemy Tanks he knows of.
fn tank_lead(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    tank_ids: &BTreeMap<u32, u32>,
) -> bool {
    let lead = lead_gate();
    lead > 0 && own_tanks(observation) >= enemy_tanks_known(observation, memory, tank_ids) + lead
}

pub(in crate::ai_core::decision) fn active(profile_id: &str) -> bool {
    is_jeff_v1_1(profile_id) && param("atbat", 0.0) > 0.0
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
struct Gun {
    /// The post (pixels) it was last sent to and the point it was told to face.
    post: (i32, i32),
    face: (i32, i32),
    /// When it was last ordered, and when it was seen set on its post.
    ordered_at: u32,
    set_at: Option<u32>,
    turned_at: u32,
    /// Times it was sent again without reaching its post.
    resent: u32,
    /// `athold`: it stopped off its post to fight and goes back once it may move.
    stand: bool,
}

/// `athold`'s verdict on one gun.
#[derive(Clone, Copy, Debug)]
struct Verdict {
    /// It may pack up or keep walking.
    mobile: bool,
    /// The enemy Tank to set up against when it stays.
    face: Option<(f32, f32)>,
}

const FREE: Verdict = Verdict {
    mobile: true,
    face: None,
};

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(in crate::ai_core::decision) struct AtGunsMemory {
    /// Walking steps from the enemy start, row-major; empty until worked out.
    field: Vec<u32>,
    width: u32,
    /// When an enemy Tank was first seen, and when one was last seen near the battery.
    tank_seen: Option<u32>,
    tank_near_at: Option<u32>,
    guns: BTreeMap<u32, Gun>,
    adopted: u32,
    lost: u32,
    turns: u32,
    resets: u32,
    moves: u32,
    /// The battery's centre and default facing point (pixels), this decision.
    centre: Option<(i32, i32)>,
    face: Option<(i32, i32)>,
    /// `atfollow`: the centre and facing point the battery holds until its lead Tank moves on.
    held: Option<((i32, i32), (i32, i32))>,
    /// When the held centre last moved (`atfollow`).
    held_at: u32,
    /// `athold`: enemy Tank positions last decision (to tell a closing Tank), guns stopped off their
    /// post to fight, and moves held back because a gun had to stay.
    last_seen: BTreeMap<u32, (i32, i32)>,
    stands: u32,
    holds: u32,
    /// `atlead`: decisions the Steelworks was held back for the Tank lead, and the last one.
    lead_held: u32,
    lead_held_at: Option<u32>,
    /// `atlead`: when each enemy Tank was last seen.
    tank_ids: BTreeMap<u32, u32>,
}

impl AtGunsMemory {
    pub(in crate::ai_core::decision) fn units(&self) -> impl Iterator<Item = u32> + '_ {
        self.guns.keys().copied()
    }
}

/// Whether the battery is armed: its time, an enemy Tank seen, two Depots and the Engineering
/// Complex up.
fn armed(observation: &AiObservation, facts: &AiFacts, memory: &AiDecisionMemory) -> bool {
    observation.tick >= from_tick()
        && memory.jeff_v1_1.at_guns.tank_seen.is_some()
        && facts.complete_building_count(EntityKind::ResourceDepot) >= 2
        && facts.complete_building_count(EntityKind::EngineeringComplex) > 0
}

/// Whether V1.1 places the battery's Steelworks this decision.
pub(in crate::ai_core::decision) fn wants_works(
    profile_id: &str,
    observation: &AiObservation,
    facts: &AiFacts,
    memory: &AiDecisionMemory,
) -> bool {
    if !active(profile_id)
        || facts.building_count(EntityKind::Steelworks) > 0
        || !armed(observation, facts, memory)
        || tank_lead(observation, memory, &memory.jeff_v1_1.at_guns.tank_ids)
    {
        return false;
    }
    let (works_steel, works_oil) = rts_rules::economy::cost(EntityKind::Steelworks);
    let factories = facts.production_buildings(EntityKind::Factory);
    (!float_only() || factories.iter().all(|factory| factory.queue_len > 0))
        && float_covers(observation, works_steel + float_steel(), works_oil)
}

/// Whether the bank covers `steel`/`oil` and, under `atoil` (on), a Tank besides: the battery is
/// paid from a float. Against Pressure AI a Steel-only rule spent the Oil of the next Tanks: Tanks
/// 5-8 came 25-50 s later and the main fell at 8:46 instead of 12:03 (The River).
fn float_covers(observation: &AiObservation, steel: u32, oil: u32) -> bool {
    let (tank_steel, tank_oil) = rts_rules::economy::cost(EntityKind::Tank);
    let (tank_steel, tank_oil) = if float_only() {
        (tank_steel, tank_oil)
    } else {
        (0, 0)
    };
    observation.economy.steel >= steel + tank_steel && observation.economy.oil >= oil + tank_oil
}

fn own_tanks(observation: &AiObservation) -> usize {
    observation
        .owned
        .iter()
        .filter(|u| u.kind == EntityKind::Tank && u.is_complete && u.hp > 0)
        .count()
}

fn queued_guns(observation: &AiObservation) -> usize {
    observation
        .owned
        .iter()
        .filter(|b| b.is_complete && b.production_kind == Some(EntityKind::AntiTankGun))
        .map(|b| b.production_queue_len.unwrap_or(0))
        .sum()
}

/// Trains the battery's guns at the Steelworks, ahead of the other production.
pub(in crate::ai_core::decision) fn train(
    actions: &mut AiActionContext<'_>,
    observation: &AiObservation,
    facts: &AiFacts,
    memory: &AiDecisionMemory,
    profile_id: &str,
) {
    if !active(profile_id) || !armed(observation, facts, memory) {
        return;
    }
    let state = &memory.jeff_v1_1.at_guns;
    let queued = queued_guns(observation);
    // Counted from the units, not the battery's list: a gun finished since the last decision is
    // not on it yet (the first games trained a third gun that way).
    let alive: Vec<u32> = observation
        .owned
        .iter()
        .filter(|u| u.kind == EntityKind::AntiTankGun && u.is_complete && u.hp > 0)
        .map(|u| u.id)
        .collect();
    let unlisted = alive
        .iter()
        .filter(|id| !state.guns.contains_key(id))
        .count() as u32;
    let have = alive.len() + queued;
    let target = guns().min(own_tanks(observation));
    let (gun_steel, gun_oil) = rts_rules::economy::cost(EntityKind::AntiTankGun);
    if have >= target
        || state.adopted + unlisted + queued as u32 >= max_trained()
        || !float_covers(observation, gun_steel, gun_oil)
    {
        return;
    }
    let _ = actions::train_units(
        actions,
        TrainUnitsRequest {
            buildings: facts.production_buildings(EntityKind::Steelworks),
            unit_priorities: &[EntityKind::AntiTankGun],
            completed_building_kinds: facts.complete_building_kinds(),
            completed_upgrades: facts.completed_upgrades(),
            max_queue_depth: 1,
            save_for_tech: false,
            current_counts: &[(EntityKind::AntiTankGun, have)],
            max_counts: &[(EntityKind::AntiTankGun, target)],
            balance_unit_priorities: false,
        },
    );
}

fn field_at(state: &AtGunsMemory, p: (f32, f32), ts: f32) -> u32 {
    if p.0 < 0.0 || p.1 < 0.0 {
        return u32::MAX;
    }
    let (tx, ty) = ((p.0 / ts) as u32, (p.1 / ts) as u32);
    if tx >= state.width {
        return u32::MAX;
    }
    state
        .field
        .get((ty * state.width + tx) as usize)
        .copied()
        .unwrap_or(u32::MAX)
}

/// The nearest passable tile centre to `p` within 4 tiles, else `p`.
fn passable_near(
    analysis: &AiMapAnalysis,
    observation: &AiObservation,
    p: (f32, f32),
) -> (f32, f32) {
    let ts = observation.map.tile_size as f32;
    let (w, h) = (observation.map.width as i32, observation.map.height as i32);
    let (cx, cy) = ((p.0 / ts) as i32, (p.1 / ts) as i32);
    (0..=4_i32)
        .flat_map(|r| (-r..=r).flat_map(move |dy| (-r..=r).map(move |dx| (dx, dy))))
        .map(|(dx, dy)| (cx + dx, cy + dy))
        .find(|(x, y)| {
            *x >= 0
                && *y >= 0
                && *x < w
                && *y < h
                && analysis.tile_is_passable(*x as u32, *y as u32)
        })
        .map(|(x, y)| {
            crate::ai_core::decision::geometry::tile_center(
                (x as u32, y as u32),
                observation.map.tile_size,
            )
        })
        .unwrap_or(p)
}

fn angle(from: (f32, f32), to: (f32, f32)) -> f32 {
    (to.1 - from.1).det_atan2(to.0 - from.0)
}

fn angle_off(a: f32, b: f32) -> f32 {
    let mut d = (a - b) % std::f32::consts::TAU;
    if d > std::f32::consts::PI {
        d -= std::f32::consts::TAU;
    } else if d < -std::f32::consts::PI {
        d += std::f32::consts::TAU;
    }
    d.abs()
}

fn setup(commands: &mut Vec<Command>, id: u32, face: (f32, f32), queued: bool) {
    commands.push(Command::SetupAntiTankGuns {
        units: vec![id],
        x: face.0,
        y: face.1,
        queued,
    });
}

/// Runs the battery over V1.1's finished decision; its guns lose every other order.
pub(in crate::ai_core::decision) fn finish(
    decision: &mut crate::ai_core::decision::AiDecision,
    observation: &AiObservation,
    map_analysis: Option<&AiMapAnalysis>,
    memory: &mut AiDecisionMemory,
) {
    if !active(decision.profile_id) {
        return;
    }
    let Some(analysis) = map_analysis else {
        return;
    };
    let ts = observation.map.tile_size as f32;
    let tick = observation.tick;
    let (width, height) = (observation.map.width, observation.map.height);
    let main = crate::ai_core::decision::geometry::tile_center(
        observation.own_start_tile,
        observation.map.tile_size,
    );
    let mut state = std::mem::take(&mut memory.jeff_v1_1.at_guns);
    if state.field.is_empty() {
        let Some(enemy) = enemy_start(observation) else {
            memory.jeff_v1_1.at_guns = state;
            return;
        };
        state.field = super::spotters::walk_field(analysis, width, height, enemy);
        state.width = width;
    }
    let enemy_tanks: Vec<(f32, f32)> = observation
        .visible_enemies
        .iter()
        .filter(|e| e.kind == EntityKind::Tank && e.hp > 0)
        .map(|e| (e.x, e.y))
        .collect();
    let tanks_seen: Vec<&AiEntitySummary> = observation
        .visible_enemies
        .iter()
        .filter(|e| e.kind == EntityKind::Tank && e.hp > 0)
        .collect();
    if state.tank_seen.is_none() && !enemy_tanks.is_empty() {
        state.tank_seen = Some(tick);
    }
    // The battery's post: behind the front Depot, across the enemy's walk in.
    let mut depots: Vec<&AiEntitySummary> = observation
        .owned
        .iter()
        .filter(|u| u.kind == EntityKind::ResourceDepot && u.is_complete && u.hp > 0)
        .collect();
    if home_only() {
        depots.sort_by(|a, b| {
            dist2(a.x, a.y, main.0, main.1)
                .total_cmp(&dist2(b.x, b.y, main.0, main.1))
                .then(a.id.cmp(&b.id))
        });
        depots.truncate(2);
    }
    let front = depots
        .into_iter()
        .min_by_key(|u| (field_at(&state, (u.x, u.y), ts), u.id));
    state.centre = None;
    state.face = None;
    if let Some(depot) = front {
        let at = (depot.x, depot.y);
        let tile = ((at.0 / ts) as u32, (at.1 / ts) as u32);
        let walk = descend(&state.field, width, height, tile, WALK_STEPS, 0)
            .map(|t| crate::ai_core::decision::geometry::tile_center(t, observation.map.tile_size))
            .and_then(|p| normalized_direction(at, p))
            .or_else(|| normalized_direction(main, at))
            .unwrap_or((1.0, 0.0));
        let centre = clamp_to_map(
            (
                at.0 - walk.0 * back_tiles() * ts,
                at.1 - walk.1 * back_tiles() * ts,
            ),
            observation.map,
        );
        let face = clamp_to_map(
            (
                centre.0 + walk.0 * FACE_OUT_TILES * ts,
                centre.1 + walk.1 * FACE_OUT_TILES * ts,
            ),
            observation.map,
        );
        state.centre = Some((centre.0 as i32, centre.1 as i32));
        state.face = Some((face.0 as i32, face.1 as i32));
    }
    if follow() {
        let near_depot = |x: f32, y: f32| {
            observation.owned.iter().any(|d| {
                d.kind == EntityKind::ResourceDepot
                    && d.is_complete
                    && d.hp > 0
                    && dist2(d.x, d.y, x, y) <= squared(follow_near() * ts)
            })
        };
        let lead = observation
            .owned
            .iter()
            .filter(|u| u.kind == EntityKind::Tank && u.is_complete && u.hp > 0)
            .filter(|u| near_depot(u.x, u.y))
            .min_by_key(|u| (field_at(&state, (u.x, u.y), ts), u.id));
        if let Some(tank) = lead {
            let at = (tank.x, tank.y);
            if let Some(home) = normalized_direction(at, main) {
                let centre = clamp_to_map(
                    (
                        at.0 + home.0 * follow_back() * ts,
                        at.1 + home.1 * follow_back() * ts,
                    ),
                    observation.map,
                );
                let face = clamp_to_map(
                    (at.0 - home.0 * 12.0 * ts, at.1 - home.1 * 12.0 * ts),
                    observation.map,
                );
                state.centre = Some((centre.0 as i32, centre.1 as i32));
                state.face = Some((face.0 as i32, face.1 as i32));
            }
        }
        // Hold the last centre until the new one is `atrepost` tiles away.
        if let (Some(c), Some(f)) = (state.centre, state.face) {
            // ... and at most every `atmovegap` s: with two Tank groups near different bases
            // the lead flipped between them and the guns turned back mid-walk.
            match state.held {
                Some((hc, _))
                    if dist2(hc.0 as f32, hc.1 as f32, c.0 as f32, c.1 as f32)
                        <= squared(repost_tiles() * ts)
                        || tick.saturating_sub(state.held_at) < move_gap() => {}
                _ => {
                    state.held = Some((c, f));
                    state.held_at = tick;
                }
            }
            if let Some((hc, hf)) = state.held {
                state.centre = Some(hc);
                state.face = Some(hf);
            }
        }
    }
    // Every own gun is the battery's (V1.1 trains no other).
    let own_guns: BTreeMap<u32, &AiEntitySummary> = observation
        .owned
        .iter()
        .filter(|u| u.kind == EntityKind::AntiTankGun && u.is_complete && u.hp > 0)
        .map(|u| (u.id, u))
        .collect();
    let before = state.guns.len();
    state.guns.retain(|id, _| own_guns.contains_key(id));
    state.lost += (before - state.guns.len()) as u32;
    for id in own_guns.keys() {
        if !state.guns.contains_key(id) {
            state.guns.insert(*id, Gun::default());
            state.adopted += 1;
        }
    }
    let near_battery = own_guns.values().any(|gun| {
        enemy_tanks
            .iter()
            .any(|t| dist2(t.0, t.1, gun.x, gun.y) <= squared(MOVE_SAFE_TILES * ts))
    });
    if near_battery {
        state.tank_near_at = Some(tick);
    }
    let move_safe = state
        .tank_near_at
        .is_none_or(|t| tick.saturating_sub(t) >= safe_ticks());
    let mut commands: Vec<Command> = Vec::new();
    if let (Some(centre), Some(face)) = (state.centre, state.face) {
        let centre = (centre.0 as f32, centre.1 as f32);
        let face = (face.0 as f32, face.1 as f32);
        let Some(dir) = normalized_direction(centre, face) else {
            memory.jeff_v1_1.at_guns = state;
            return;
        };
        let across = (-dir.1, dir.0);
        let n = guns().max(state.guns.len()).max(1);
        let slots: Vec<(i32, i32)> = (0..n)
            .map(|i| {
                let offset = (i as f32 - (n as f32 - 1.0) / 2.0) * spacing() * ts;
                let p = (centre.0 + across.0 * offset, centre.1 + across.1 * offset);
                let p = passable_near(analysis, observation, clamp_to_map(p, observation.map));
                (p.0 as i32, p.1 as i32)
            })
            .collect();
        let ids: Vec<u32> = state.guns.keys().copied().collect();
        // Each gun keeps the slot nearest its post; new guns take the free slot nearest them.
        let mut taken: BTreeSet<(i32, i32)> = BTreeSet::new();
        let mut wanted: BTreeMap<u32, (i32, i32)> = BTreeMap::new();
        let mut order = ids.clone();
        order.sort_by_key(|id| (state.guns[id].set_at.is_none(), *id));
        for id in &order {
            let Some(unit) = own_guns.get(id) else {
                continue;
            };
            let gun = &state.guns[id];
            let from = if gun.ordered_at > 0 {
                (gun.post.0 as f32, gun.post.1 as f32)
            } else {
                (unit.x, unit.y)
            };
            if let Some(slot) = slots.iter().filter(|s| !taken.contains(*s)).min_by(|a, b| {
                dist2(from.0, from.1, a.0 as f32, a.1 as f32)
                    .total_cmp(&dist2(from.0, from.1, b.0 as f32, b.1 as f32))
            }) {
                taken.insert(*slot);
                wanted.insert(*id, *slot);
            }
        }
        let verdicts: BTreeMap<u32, Verdict> = if hold() {
            let battery: Vec<(&AiEntitySummary, &Gun)> = state
                .guns
                .iter()
                .filter_map(|(id, g)| own_guns.get(id).map(|u| (*u, g)))
                .collect();
            battery
                .iter()
                .map(|(u, g)| {
                    (
                        u.id,
                        judge(
                            u,
                            g,
                            tick,
                            observation,
                            &tanks_seen,
                            &battery,
                            &state.last_seen,
                            ts,
                        ),
                    )
                })
                .collect()
        } else {
            BTreeMap::new()
        };
        for id in ids {
            let (Some(unit), Some(slot)) = (own_guns.get(&id).copied(), wanted.get(&id).copied())
            else {
                continue;
            };
            let at = (unit.x, unit.y);
            let gun = state.guns.get_mut(&id).expect("gun listed");
            let slot_f = (slot.0 as f32, slot.1 as f32);
            let verdict = verdicts.get(&id).copied().unwrap_or(FREE);
            let new_post = gun.ordered_at == 0
                || gun.stand
                || dist2(gun.post.0 as f32, gun.post.1 as f32, slot_f.0, slot_f.1)
                    > squared(NEW_POST_TILES * ts);
            if !verdict.mobile {
                let walking =
                    gun.set_at.is_none() || (unit.state == AiEntityState::Move && !gun.stand);
                let on_post = gun.ordered_at > 0
                    && dist2(at.0, at.1, gun.post.0 as f32, gun.post.1 as f32)
                        <= squared(ON_SLOT_TILES * ts);
                if walking && !(on_post && unit.state != AiEntityState::Move) {
                    // Stop and set up here, facing the Tank.
                    if let Some(face) = verdict.face {
                        setup(&mut commands, id, face, false);
                        gun.face = to_i(face);
                        if gun.ordered_at == 0 {
                            gun.post = to_i(at);
                        }
                        gun.ordered_at = tick;
                        gun.set_at = Some(tick);
                        gun.turned_at = tick;
                        gun.stand = true;
                        state.stands += 1;
                        continue;
                    }
                } else if new_post && gun.set_at.is_some() {
                    state.holds += 1;
                }
            }
            // Walk to the post (a new gun, or the front moved and no Tank is near).
            if new_post && verdict.mobile && (gun.ordered_at == 0 || move_safe) {
                if gun.ordered_at > 0 {
                    state.moves += 1;
                }
                commands.push(Command::Move {
                    units: vec![id],
                    x: slot_f.0,
                    y: slot_f.1,
                    queued: false,
                });
                setup(&mut commands, id, face_from(slot_f, dir, ts), true);
                gun.post = slot;
                gun.face = to_i(face_from(slot_f, dir, ts));
                gun.ordered_at = tick;
                gun.set_at = None;
                gun.resent = 0;
                gun.stand = false;
                continue;
            }
            let post = (gun.post.0 as f32, gun.post.1 as f32);
            let on_post = dist2(at.0, at.1, post.0, post.1) <= squared(ON_SLOT_TILES * ts);
            if gun.set_at.is_none() {
                if on_post && unit.state != AiEntityState::Move {
                    gun.set_at = Some(tick);
                } else if unit.state == AiEntityState::Idle
                    && !on_post
                    && tick.saturating_sub(gun.ordered_at) >= REORDER_TICKS
                    && gun.resent >= 2
                {
                    // Its post can't be reached (a building or blocked ground on it): set up where
                    // it stands. On Crossroads two guns were sent to theirs every 6 s for 4 minutes.
                    // Its slot stays its post, so the next decision does not send it again.
                    let face = (gun.face.0 as f32, gun.face.1 as f32);
                    setup(&mut commands, id, face, false);
                    gun.ordered_at = tick;
                    gun.set_at = Some(tick);
                } else if unit.state == AiEntityState::Idle
                    && !on_post
                    && tick.saturating_sub(gun.ordered_at) >= REORDER_TICKS
                {
                    gun.resent += 1;
                    // Stopped short (blocked, or another order got through): send it again.
                    let face = (gun.face.0 as f32, gun.face.1 as f32);
                    commands.push(Command::Move {
                        units: vec![id],
                        x: post.0,
                        y: post.1,
                        queued: false,
                    });
                    setup(&mut commands, id, face, true);
                    gun.ordered_at = tick;
                }
                continue;
            }
            // Set on its post: turn toward a Tank outside its arc, or back down the walk.
            let facing = angle(at, (gun.face.0 as f32, gun.face.1 as f32));
            let in_range: Vec<(f32, f32)> = enemy_tanks
                .iter()
                .copied()
                .filter(|t| dist2(t.0, t.1, at.0, at.1) <= squared(RANGE_TILES * ts))
                .collect();
            let in_arc = in_range
                .iter()
                .any(|t| angle_off(angle(at, *t), facing) <= HALF_ARC_RAD);
            let gap_ok = tick.saturating_sub(gun.turned_at) >= turn_gap()
                && tick.saturating_sub(gun.ordered_at) >= turn_gap();
            if turning() && !in_arc && gap_ok {
                if let Some(target) = in_range.iter().copied().min_by(|a, b| {
                    dist2(a.0, a.1, at.0, at.1).total_cmp(&dist2(b.0, b.1, at.0, at.1))
                }) {
                    setup(&mut commands, id, target, false);
                    gun.face = to_i(target);
                    gun.turned_at = tick;
                    state.turns += 1;
                    continue;
                }
            }
            let default_face = face_from(post, dir, ts);
            let quiet = state
                .tank_near_at
                .is_none_or(|t| tick.saturating_sub(t) >= RESET_TICKS)
                && !enemy_tanks
                    .iter()
                    .any(|t| dist2(t.0, t.1, at.0, at.1) <= squared(RESET_NEAR_TILES * ts));
            if quiet && gap_ok && angle_off(facing, angle(at, default_face)) > RESET_OFF_RAD {
                setup(&mut commands, id, default_face, false);
                gun.face = to_i(default_face);
                gun.turned_at = tick;
                state.resets += 1;
            }
        }
    }
    // The battery owns its guns: every other system's order for them goes.
    let held: BTreeSet<u32> = state.units().collect();
    if !held.is_empty() {
        decision
            .commands
            .retain_mut(|command| super::matchup::strip(command, &held));
    }
    decision.commands.extend(commands);
    for tank in &tanks_seen {
        state.tank_ids.insert(tank.id, tick);
    }
    let since = tick.saturating_sub(lead_memory_ticks());
    state.tank_ids.retain(|_, seen| *seen >= since);
    if state.tank_seen.is_some()
        && !observation
            .owned
            .iter()
            .any(|b| b.kind == EntityKind::Steelworks)
        && tank_lead(observation, memory, &state.tank_ids)
    {
        state.lead_held += 1;
        state.lead_held_at = Some(tick);
    }
    state.last_seen = tanks_seen
        .iter()
        .map(|t| (t.id, (t.x as i32, t.y as i32)))
        .collect();
    decision.trace.notes.insert(
        0,
        format!(
            "atbat tank_seen={} centre={} guns={} set={} q={} adopted={} lost={} turns={} resets={} moves={} stands={} holds={} tanks={}/{} lheld={}@{}",
            state.tank_seen.map_or("-".to_string(), |t| t.to_string()),
            state.centre.map_or("-".to_string(), |c| format!(
                "{:.0},{:.0}",
                c.0 as f32 / ts,
                c.1 as f32 / ts
            )),
            state.guns.len(),
            state.guns.values().filter(|g| g.set_at.is_some()).count(),
            queued_guns(observation),
            state.adopted,
            state.lost,
            state.turns,
            state.resets,
            state.moves,
            state.stands,
            state.holds,
            own_tanks(observation),
            enemy_tanks_known(observation, memory, &state.tank_ids),
            state.lead_held,
            state.lead_held_at.map_or("-".to_string(), |t| t.to_string()),
        ),
    );
    memory.jeff_v1_1.at_guns = state;
}

/// `athold`: with enemy Tanks near, a gun packs up or keeps walking only if all three hold:
/// 1. every such Tank has other targets it shoots first. A Tank shoots an AT gun inside its range
///    before anything else, nearest first; a gun outside its range is safe while the Tank has other
///    Jeff units in its range.
/// 2. the gun gets out of that Tank's reach (its range plus 2 tiles) before the Tank is done with
///    them and could drive up, stop 3 s and fire.
/// 3. the battery has nothing it can kill now or soon: an enemy Tank in range, or closing from up to
///    `atsoon` tiles past it, whose HP the guns that reach it can take in `athor` s.
///
/// Otherwise it stays, facing the Tank to kill, or else the Tank it can't get away from.
#[allow(clippy::too_many_arguments)]
fn judge(
    gun: &AiEntitySummary,
    gun_state: &Gun,
    tick: u32,
    observation: &AiObservation,
    tanks: &[&AiEntitySummary],
    battery: &[(&AiEntitySummary, &Gun)],
    last_seen: &BTreeMap<u32, (i32, i32)>,
    ts: f32,
) -> Verdict {
    let (Some(tank), Some(stats)) = (
        config::unit_stats(EntityKind::Tank),
        config::unit_stats(EntityKind::AntiTankGun),
    ) else {
        return FREE;
    };
    let at = (gun.x, gun.y);
    let dist = |x: f32, y: f32, p: (f32, f32)| dist2(x, y, p.0, p.1).det_sqrt();
    let gun_reach = RANGE_TILES * ts;
    let soon_reach = gun_reach + soon_tiles() * ts;
    let near: Vec<&AiEntitySummary> = tanks
        .iter()
        .copied()
        .filter(|t| dist(t.x, t.y, at) <= soon_reach)
        .collect();
    if near.is_empty() {
        return FREE;
    }
    let setup_ticks = u32::from(rts_rules::balance::ANTI_TANK_GUN_SETUP_TICKS);
    let teardown_ticks = u32::from(rts_rules::balance::ANTI_TANK_GUN_TEARDOWN_TICKS);
    let horizon = hold_horizon();
    // Shots a battery gun gets at a point within `horizon`: set and facing it now, after a turn
    // (teardown and setup), or after setting up from packed.
    let shots = |g: &AiEntitySummary, gs: &Gun, p: (f32, f32), reach: f32| -> u32 {
        if dist(g.x, g.y, p) > reach {
            return 0;
        }
        let ready = match gs.set_at {
            Some(set) if g.state != AiEntityState::Move => {
                let face = angle((g.x, g.y), (gs.face.0 as f32, gs.face.1 as f32));
                if angle_off(angle((g.x, g.y), p), face) <= HALF_ARC_RAD {
                    let turned = if gs.turned_at > 0 {
                        gs.turned_at + teardown_ticks + setup_ticks
                    } else {
                        0
                    };
                    (set + setup_ticks).max(turned).saturating_sub(tick)
                } else {
                    teardown_ticks + setup_ticks
                }
            }
            _ => setup_ticks,
        };
        if ready > horizon {
            0
        } else {
            1 + (horizon - ready) / stats.cooldown.max(1)
        }
    };
    // 3. Something to kill now or soon.
    let kill = near
        .iter()
        .filter(|t| {
            let d = dist(t.x, t.y, at);
            d <= gun_reach
                || last_seen
                    .get(&t.id)
                    .is_some_and(|p| dist(p.0 as f32, p.1 as f32, at) > d + 0.25 * ts)
        })
        .filter(|t| {
            let total: u32 = battery
                .iter()
                .map(|(g, gs)| shots(g, gs, (t.x, t.y), soon_reach))
                .sum();
            total * stats.dmg >= t.hp
        })
        .min_by(|a, b| dist(a.x, a.y, at).total_cmp(&dist(b.x, b.y, at)));
    if let Some(t) = kill {
        return Verdict {
            mobile: false,
            face: Some((t.x, t.y)),
        };
    }
    let tank_reach = tank.range_tiles * ts;
    let packed = gun_state.set_at.is_none() || gun.state == AiEntityState::Move;
    let teardown = if packed { 0 } else { teardown_ticks };
    for t in &near {
        let stay = Verdict {
            mobile: false,
            face: Some((t.x, t.y)),
        };
        if t.target_id == Some(gun.id) {
            return stay;
        }
        let d = dist(t.x, t.y, at);
        // 1. What it shoots before this gun.
        let first: Vec<&AiEntitySummary> = observation
            .owned
            .iter()
            .filter(|u| u.id != gun.id && u.hp > 0 && u.is_complete)
            .filter(|u| dist(u.x, u.y, (t.x, t.y)) <= tank_reach)
            .filter(|u| {
                if d <= tank_reach + ts {
                    u.kind == EntityKind::AntiTankGun && dist(u.x, u.y, (t.x, t.y)) < d
                } else {
                    config::unit_stats(u.kind).is_some()
                }
            })
            .collect();
        if first.is_empty() {
            return stay;
        }
        // 2. Out of its reach before it is free.
        let busy: u32 = first
            .iter()
            .map(|u| u.hp.div_ceil(tank.dmg.max(1)) * tank.cooldown.max(1))
            .sum();
        let drive = if d > tank_reach {
            ((d - tank_reach) / tank.speed.max(0.01)) as u32 + 3 * config::TICK_HZ
        } else {
            0
        };
        let leave =
            teardown + ((tank_reach + 2.0 * ts - d).max(0.0) / stats.speed.max(0.01)) as u32;
        if leave + config::TICK_HZ >= busy + drive {
            return stay;
        }
    }
    FREE
}

fn face_from(post: (f32, f32), dir: (f32, f32), ts: f32) -> (f32, f32) {
    (
        post.0 + dir.0 * FACE_OUT_TILES * ts,
        post.1 + dir.1 * FACE_OUT_TILES * ts,
    )
}

fn to_i(p: (f32, f32)) -> (i32, i32) {
    (p.0 as i32, p.1 as i32)
}
