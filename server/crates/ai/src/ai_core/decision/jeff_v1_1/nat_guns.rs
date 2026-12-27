//! Jeff's AI V1.1 meets an early Machine Gunner push on its natural with dug-in guns of its own
//! (`natguns`). Against Rush AI the first gun walks out at 1:06-1:10 in every game and the guns then
//! reach Jeff's natural one every 6-9 s from about 2:20; on Schone Tage they killed the natural's
//! Depot at about 3:00 in 19 of 20 games and Jeff stayed on one base. A gun dug in at the natural
//! out-ranges a gun walking in (7.1 tiles to 6.1) and fires for about 1.2 s before the other is set
//! up; four of them kill each arriving gun in about 1.3 s.
//!
//! - **Trigger** (fires once): an enemy Machine Gunner in sight at least `out_tiles` walking steps
//!   from the enemy start by `trigger_by` (1:45), or an enemy Rifleman or gun seen moving at Meth
//!   speed by `meth_by` (1:35). A later trigger is too late: the guns then walk into the stream and
//!   die. Pressure AI builds no guns; the one-decision speed read fired in 10 of 118 Pressure AI
//!   games without changing their results.
//! - **Guns**: from then until `train_until`, Barracks keep `guns` Machine Gunners (ahead of the
//!   other production) on a line `post_out` tiles out from the natural site toward the enemies in
//!   sight (else the enemy's walk in), `spacing` tiles apart, off the Depot's footprint and on tiles
//!   a unit can dig in on. Each is held there to dig in, and the line turns only slowly.
//! - **Natural**: while `COVER_GUNS` guns stand on their posts they guard the site and its route in
//!   place of the guard Riflemen, and each gun counts as `RIFLES_PER_GUN` Riflemen toward the
//!   natural's Rifleman count, so the Depot goes down under the line.
//! - **Rebuild**: every gun lost is trained again, up to `max_trained` in a game. A gun under
//!   `retire_hp` of its health (off by default) with an enemy fighter near steps back and is let go.
//! - **Fall back** (`ngfall`): with no Depot down at the natural and `ngfl` guns lost, the
//!   line is failing: its guns walk back to the main's front and return to the other systems, and
//!   no more guns are trained or taken for it. On The River against Rush AI the line lost all 9-10
//!   guns in most losses while the Depot never went down, and every other order for those guns was
//!   stripped while Rush broke into the main (2026-12-23).
//! - **Main first** (`ngmain`, testing, off): a raid on the main that the main's own fighters do not
//!   beat, while nothing comes at the line, calls the line's guns to the raid; they go back to their
//!   posts once the main has been clear for a few seconds. On Afrika (2v2) Rush AI's opening
//!   Riflemen went past the natural into the main while four or five guns stood idle on the line and
//!   five Riflemen at home would not take the fight (2026-12-24).
//! - **Home line** (`nghome`, testing, off): with no line by then, an enemy gun in sight walking at
//!   the main (nearer it than its own start, within `nghs` tiles) by `nghb` fires the defense at the
//!   main instead: the guns stand `nghp` tiles out from it. Against Rush AI on Chokes, The River and
//!   Crossroads the line never fired and the main's Riflemen fell back from the guns until its
//!   Depot went down at 3:20-3:40 (2026-12-24).
//! - **Watcher** (`ngwatcher`, testing, off): a free Rifleman standing on the enemy's walk to the
//!   natural, `watch_tiles` walking steps out from the enemy start, to see the first gun earlier.

use super::*;
use crate::ai_core::decision::geometry::{
    building_center, clamp_to_map, dist2, normalized_direction, squared, tile_center,
};
use crate::ai_core::decision::opening_rush::{estimate_trade, fighter};
use crate::ai_core::observation::AiEntityState;
use rts_rules::math::GameplayMath as _;
use rts_sim::game::command::SimCommand as Command;

const WATCH_FROM: u32 = config::TICK_HZ * 40;
/// The watcher backs off from enemy fighters this close (beside the road it sees the passers-by at
/// 5-9 tiles without running from each).
const FLEE_TILES: f32 = 6.0;
/// The watcher stands this far to the side of the enemy's way, forest first.
const WATCH_SIDE_MIN: f32 = 5.0;
const WATCH_SIDE_MAX: f32 = 9.0;
const WATCH_SIDE_BEST: f32 = 7.0;
const FLEE_BACK_TILES: f32 = 8.0;
const FLEE_HOLD_TICKS: u32 = config::TICK_HZ * 6;
const REORDER_TICKS: u32 = config::TICK_HZ * 4;
const ON_POST_TILES: f32 = 2.0;
const ON_SLOT_TILES: f32 = 1.5;
/// A gun firing this close to its post stays where it is.
const FIRING_SLOT_TILES: f32 = 3.0;
/// No turning the line while an enemy fighter is this close to one of its guns.
const FIGHT_TILES: f32 = 9.0;
/// Guns on their posts that guard the natural site in the guards' place.
const COVER_GUNS: usize = 3;
/// Posts stay this far (tiles, either axis) from the natural's centre, off its footprint.
const FOOTPRINT_CLEAR_TILES: f32 = 4.0;
const FRONT_TILES: u32 = 4;
/// Enemy fighters in sight this close to the natural set which way the gun line faces...
const FACE_TILES: f32 = 16.0;
/// ... turning only past this angle (cos 35 degrees), at most every `FACE_TICKS`: a moved gun digs
/// in again.
const FACE_COS: f32 = 0.82;
const FACE_TICKS: u32 = config::TICK_HZ * 20;
const RETIRE_THREAT_TILES: f32 = 8.0;
const RETIRE_BACK_TILES: f32 = 7.0;

fn param(name: &str, default: f32) -> f32 {
    crate::ai_core::profiles::jeff_v1_1_param(name).unwrap_or(default)
}
fn guns() -> usize {
    param("ngn", 4.0).max(0.0) as usize
}
fn watch_tiles() -> u32 {
    param("ngwatch", 55.0).max(5.0) as u32
}
fn out_tiles() -> u32 {
    param("ngout", 35.0).max(0.0) as u32
}
fn trigger_by() -> u32 {
    (param("ngby", 105.0).max(0.0) * config::TICK_HZ as f32) as u32
}
/// `ngmeth`: an enemy Rifleman or gun seen moving at Meth speed by this many seconds fires the
/// defense too; 0 = off.
fn meth_by() -> u32 {
    (param("ngmeth", 95.0).max(0.0) * config::TICK_HZ as f32) as u32
}
fn train_until() -> u32 {
    (param("ngend", 360.0).max(0.0) * config::TICK_HZ as f32) as u32
}
fn retire_hp() -> f32 {
    param("nghp", 0.0)
}
/// How far out from the natural the gun line stands.
fn post_out() -> f32 {
    param("ngpost", 5.0)
}
fn spacing() -> f32 {
    param("ngsp", 2.0)
}
/// The most guns the defense trains in a game.
fn max_trained() -> u32 {
    param("ngmax", 8.0).max(0.0) as u32
}
/// `ngfl`: guns lost, with no Depot down at the natural, before the line falls back (`ngfall`).
fn fall_lost() -> u32 {
    param("ngfl", 3.0).max(1.0) as u32
}
/// `ngfall`: the line falls back when it is failing.
fn fall_on() -> bool {
    !super::off("ngfall")
}
/// `nghome`: a late sighting of a gun walking at the main fires the defense there (testing).
fn home_on() -> bool {
    !super::off("nghome")
}
fn home_by() -> u32 {
    (param("nghb", 165.0).max(0.0) * config::TICK_HZ as f32) as u32
}
fn home_seen() -> f32 {
    param("nghs", 40.0)
}
fn home_post() -> f32 {
    param("nghp", 6.0)
}
/// `ngmain`: a raid on the main calls the line's guns to it (testing).
fn main_on() -> bool {
    !super::off("ngmain")
}
/// `ngmr`: enemy fighters this close to the main (and nearer it than the natural) raid it.
fn main_raid_tiles() -> f32 {
    param("ngmr", 16.0)
}
/// `ngmn`: at least this many of them.
fn main_raid_min() -> usize {
    param("ngmn", 3.0).max(1.0) as usize
}
/// `ngmt=1`: the guns come only when the main's own fighters do not beat the raid on the volley
/// estimate. Off by default: on Afrika (2v2) the estimate gave five home Riflemen the fight against
/// six raiders, and they never closed in.
fn main_trade() -> bool {
    param("ngmt", 0.0) > 0.0
}
/// `ngmg` (default 1): a raid on the main with guns in it is met by the line re-formed in front of
/// the main, dug in, not by the guns walking into it: on Afrika (2v2) the called guns attack-moved
/// into Rush AI's set-up guns and died one after another (s82, 2026-12-24).
fn main_guns_line() -> bool {
    param("ngmg", 1.0) > 0.0
}
/// The main's own fighters this close count against the raid.
const MAIN_DEFENDER_TILES: f32 = 20.0;
/// Called guns go back to the line once the main has been clear this long.
const CALL_CLEAR_TICKS: u32 = config::TICK_HZ * 5;
/// Called guns are re-sent when the raid has moved this far, or this often while not firing.
const CALL_SHIFT_TILES: f32 = 4.0;
const CALL_REORDER_TICKS: u32 = config::TICK_HZ * 2;
/// The fallen line's guns walk this far out from the main toward the natural.
const FALL_FRONT_TILES: f32 = 6.0;
/// A Depot this close to the natural site's centre counts as down there.
const FALL_DEPOT_TILES: f32 = 4.0;
/// `ngwatcher=1` (testing, off): post a watcher. It died on the road to Rush AI's opening Riflemen
/// and cost the Meth strike its early sighting, so the trigger runs on what Jeff sees anyway.
fn watcher_on() -> bool {
    param("ngwatcher", 0.0) > 0.0
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(in crate::ai_core::decision) struct NatGunsMemory {
    /// Walking steps from the enemy start, row-major; empty until worked out.
    field: Vec<u32>,
    width: u32,
    /// The natural site's centre and the watch post (pixels), once known.
    natural: Option<(i32, i32)>,
    watch: Option<(i32, i32)>,
    watcher: Option<u32>,
    /// Whether the watcher is a starter taken from the Meth strike.
    from_starter: bool,
    watcher_ordered: u32,
    back_until: u32,
    /// When the trigger fired, and where the gun stood (tiles).
    fired: Option<u32>,
    seen: Option<(i32, i32)>,
    /// The defense's guns, their posts (pixels), and when and where each was last sent.
    guns: BTreeSet<u32>,
    slots: BTreeMap<u32, (i32, i32)>,
    sent: BTreeMap<u32, (u32, (i32, i32))>,
    /// Guns let go after stepping back hurt; never taken again.
    retired: BTreeSet<u32>,
    /// The gun line's facing (thousandths) and when it last turned.
    facing: Option<(i32, i32)>,
    faced_at: u32,
    adopted: u32,
    lost: u32,
    /// When Jeff first saw an enemy Rifleman or gun move at Meth speed (`ngmeth`).
    meth_seen: Option<u32>,
    /// When the line fell back (`ngfall`); it takes no guns after that.
    fell: Option<u32>,
    /// `ngmain`: when the guns were called to the main, the last tick a raid stood there, where
    /// they were last sent and when, and how many calls there were.
    called: Option<u32>,
    call_seen: u32,
    /// `nghome`: the line stands in front of the main, not the natural.
    home: bool,
    /// `ngmg`: the line stands in front of the main for now, against a raid there with guns.
    home_now: bool,
    call_to: Option<(i32, i32)>,
    call_sent: u32,
    calls: u32,
    /// Each enemy Rifleman and gun last seen: when and where (pixels), for its speed.
    sightings: BTreeMap<u32, (u32, i32, i32)>,
}

impl NatGunsMemory {
    /// Whether the defense owns `id` (its guns and its watcher).
    pub(in crate::ai_core::decision) fn holds(&self, id: u32) -> bool {
        self.guns.contains(&id) || self.watcher == Some(id)
    }

    pub(in crate::ai_core::decision) fn units(&self) -> impl Iterator<Item = u32> + '_ {
        self.guns.iter().copied().chain(self.watcher)
    }
}

pub(in crate::ai_core::decision) fn active(profile_id: &str) -> bool {
    is_jeff_v1_1(profile_id) && !super::off("natguns")
}

fn field_at(state: &NatGunsMemory, p: (f32, f32), ts: f32) -> u32 {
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

/// From `from` (tile), down the walking field toward the enemy start: `steps` steps, or until the
/// field reads `stop` or less.
pub(super) fn descend(
    field: &[u32],
    width: u32,
    height: u32,
    from: (u32, u32),
    steps: u32,
    stop: u32,
) -> Option<(u32, u32)> {
    let at = |t: (u32, u32)| {
        field
            .get((t.1 * width + t.0) as usize)
            .copied()
            .unwrap_or(u32::MAX)
    };
    let mut current = (0..=3_i32)
        .flat_map(|r| (-r..=r).flat_map(move |dy| (-r..=r).map(move |dx| (dx, dy))))
        .map(|(dx, dy)| (from.0 as i32 + dx, from.1 as i32 + dy))
        .filter(|(x, y)| *x >= 0 && *y >= 0 && (*x as u32) < width && (*y as u32) < height)
        .map(|(x, y)| (x as u32, y as u32))
        .find(|t| at(*t) != u32::MAX)?;
    for _ in 0..steps {
        let here = at(current);
        if here <= stop {
            break;
        }
        let next = (-1_i32..=1)
            .flat_map(|dy| (-1_i32..=1).map(move |dx| (dx, dy)))
            .map(|(dx, dy)| (current.0 as i32 + dx, current.1 as i32 + dy))
            .filter(|(x, y)| *x >= 0 && *y >= 0 && (*x as u32) < width && (*y as u32) < height)
            .map(|(x, y)| (x as u32, y as u32))
            .filter(|t| at(*t) < here)
            .min_by_key(|t| at(*t));
        match next {
            Some(t) => current = t,
            None => break,
        }
    }
    Some(current)
}

/// The nearest tile centre to `p` within 4 tiles where a gun can dig in (passable, off roads and
/// authored no-trench ground: a gun on the road stays at 6.1 tiles against a dug-in 7.1), else `p`.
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
                && analysis.tile_allows_entrenchment(*x as u32, *y as u32)
        })
        .map(|(x, y)| tile_center((x as u32, y as u32), observation.map.tile_size))
        .unwrap_or(p)
}

pub(super) fn enemy_start(observation: &AiObservation) -> Option<(u32, u32)> {
    let main = tile_center(observation.own_start_tile, observation.map.tile_size);
    observation
        .players
        .iter()
        .filter(|player| player.is_alive && observation.is_enemy_player(player.id))
        .map(|player| player.start_tile)
        .min_by_key(|start| {
            let c = tile_center(*start, observation.map.tile_size);
            dist2(c.0, c.1, main.0, main.1) as i64
        })
}

/// Guns this defense has in Barracks queues.
fn queued_guns(observation: &AiObservation) -> usize {
    observation
        .owned
        .iter()
        .filter(|b| b.is_complete && b.production_kind == Some(EntityKind::MachineGunner))
        .map(|b| b.production_queue_len.unwrap_or(0))
        .sum()
}

/// Trains the defense's guns once the trigger has fired, before the other production.
pub(in crate::ai_core::decision) fn train(
    actions: &mut AiActionContext<'_>,
    observation: &AiObservation,
    facts: &AiFacts,
    memory: &AiDecisionMemory,
    profile_id: &str,
) {
    let state = &memory.jeff_v1_1.nat_guns;
    if !active(profile_id)
        || state.fired.is_none()
        || state.fell.is_some()
        || observation.tick > train_until()
    {
        return;
    }
    let queued = queued_guns(observation);
    let have = state.guns.len() + queued;
    if have >= guns() || state.adopted + queued as u32 >= max_trained() {
        return;
    }
    let _ = actions::train_units(
        actions,
        TrainUnitsRequest {
            buildings: facts.production_buildings(EntityKind::Barracks),
            unit_priorities: &[EntityKind::MachineGunner],
            completed_building_kinds: facts.complete_building_kinds(),
            completed_upgrades: facts.completed_upgrades(),
            max_queue_depth: 2,
            save_for_tech: false,
            current_counts: &[(EntityKind::MachineGunner, have)],
            max_counts: &[(EntityKind::MachineGunner, guns())],
            balance_unit_priorities: false,
        },
    );
}

/// Runs the watcher, the trigger and the guns over V1.1's finished decision; the defense's units
/// lose every other order.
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
    let main = tile_center(observation.own_start_tile, observation.map.tile_size);
    let mine: BTreeSet<u32> = memory.jeff_v1_1.nat_guns.units().collect();
    let reserved: BTreeSet<u32> = memory.squad_reserved().difference(&mine).copied().collect();
    let natural_site = memory.natural_site();
    let natural_holds: BTreeSet<u32> = observation
        .owned
        .iter()
        .filter(|u| memory.jeff_v1_1.natural.holds(u.id) || memory.jeff_v1_1.natclear.holds(u.id))
        .map(|u| u.id)
        .collect();
    let mut state = std::mem::take(&mut memory.jeff_v1_1.nat_guns);
    if state.field.is_empty() {
        let Some(enemy) = enemy_start(observation) else {
            memory.jeff_v1_1.nat_guns = state;
            return;
        };
        state.field = super::spotters::walk_field(analysis, width, height, enemy);
        state.width = width;
    }
    if state.natural.is_none() {
        if let Some(center) = natural_site.and_then(|site| {
            building_center(site, EntityKind::ResourceDepot, observation.map.tile_size)
        }) {
            state.natural = Some((center.0 as i32, center.1 as i32));
            let tile = ((center.0 / ts) as u32, (center.1 / ts) as u32);
            state.watch = watch_post(analysis, observation, &state.field, tile)
                .map(|p| (p.0 as i32, p.1 as i32));
        }
    }
    if state.meth_seen.is_none()
        && (memory.opening_rush.enemy_meth_seen() || meth_speed(&mut state, observation, analysis))
    {
        state.meth_seen = Some(tick);
    }
    // `ngmeth`: enemy Meth seen this early (Rush AI's lands about 1:10, Pressure AI's about 1:45) fires too.
    if state.fired.is_none() && state.meth_seen.is_some_and(|t| t <= meth_by()) {
        state.fired = Some(tick);
    }
    // Trigger: an enemy gun out on the map, early.
    if state.fired.is_none() && tick <= trigger_by() {
        if let Some(gun) = observation.visible_enemies.iter().find(|enemy| {
            enemy.kind == EntityKind::MachineGunner
                && enemy.hp > 0
                && field_at(&state, (enemy.x, enemy.y), ts) != u32::MAX
                && field_at(&state, (enemy.x, enemy.y), ts) >= out_tiles()
        }) {
            state.fired = Some(tick);
            state.seen = Some(((gun.x / ts) as i32, (gun.y / ts) as i32));
        }
    }
    // `nghome`: no line yet, and a gun walking at the main fires it there.
    if home_on() && state.fired.is_none() && tick <= home_by() {
        let enemy = enemy_start(observation).map(|t| tile_center(t, observation.map.tile_size));
        if let Some(gun) = observation.visible_enemies.iter().find(|e| {
            e.kind == EntityKind::MachineGunner
                && e.hp > 0
                && dist2(e.x, e.y, main.0, main.1) <= squared(home_seen() * ts)
                && enemy.is_none_or(|s| dist2(e.x, e.y, main.0, main.1) < dist2(e.x, e.y, s.0, s.1))
        }) {
            state.fired = Some(tick);
            state.home = true;
            state.seen = Some(((gun.x / ts) as i32, (gun.y / ts) as i32));
        }
    }
    let mut commands: Vec<Command> = Vec::new();
    // Watcher.
    let watching = watcher_on() && state.fired.is_none() && tick <= trigger_by();
    if !watching {
        state.watcher = None;
    }
    if let (true, Some(post)) = (watching, state.watch) {
        let post = (post.0 as f32, post.1 as f32);
        let alive = |id: u32| {
            observation
                .owned
                .iter()
                .any(|u| u.id == id && u.hp > 0 && u.kind == EntityKind::Rifleman)
        };
        if state
            .watcher
            .is_some_and(|id| !alive(id) || reserved.contains(&id))
        {
            state.watcher = None;
        }
        if state.watcher.is_none() && tick >= WATCH_FROM {
            state.watcher = observation
                .owned
                .iter()
                .filter(|u| {
                    u.kind == EntityKind::Rifleman
                        && u.is_complete
                        && u.hp > 0
                        && !reserved.contains(&u.id)
                        && !natural_holds.contains(&u.id)
                })
                .min_by(|a, b| {
                    dist2(a.x, a.y, post.0, post.1)
                        .total_cmp(&dist2(b.x, b.y, post.0, post.1))
                        .then(a.id.cmp(&b.id))
                })
                .map(|u| u.id);
            state.watcher_ordered = 0;
        }
        if let Some(unit) = state
            .watcher
            .and_then(|id| observation.owned.iter().find(|u| u.id == id))
        {
            let at = (unit.x, unit.y);
            let home = state
                .natural
                .map(|n| (n.0 as f32, n.1 as f32))
                .unwrap_or(main);
            let threat = observation.visible_enemies.iter().any(|enemy| {
                enemy.hp > 0
                    && enemy.kind.is_unit()
                    && !matches!(enemy.kind, EntityKind::Worker | EntityKind::Golem)
                    && dist2(enemy.x, enemy.y, at.0, at.1) <= squared(FLEE_TILES * ts)
            });
            if threat {
                if state.back_until <= tick {
                    let back = normalized_direction(at, home)
                        .map(|d| {
                            (
                                at.0 + d.0 * FLEE_BACK_TILES * ts,
                                at.1 + d.1 * FLEE_BACK_TILES * ts,
                            )
                        })
                        .unwrap_or(home);
                    let back = clamp_to_map(back, observation.map);
                    commands.push(Command::Move {
                        units: vec![unit.id],
                        x: back.0,
                        y: back.1,
                        queued: false,
                    });
                    state.watcher_ordered = tick;
                }
                state.back_until = tick + FLEE_HOLD_TICKS;
            } else if tick >= state.back_until
                && dist2(at.0, at.1, post.0, post.1) > squared(ON_POST_TILES * ts)
                && tick.saturating_sub(state.watcher_ordered) >= REORDER_TICKS
            {
                commands.push(Command::Move {
                    units: vec![unit.id],
                    x: post.0,
                    y: post.1,
                    queued: false,
                });
                state.watcher_ordered = tick;
            }
        }
    }
    // Guns: every own gun not let go is the defense's (V1.1 trains no other guns, `nomg`).
    let own_guns: BTreeMap<u32, &AiEntitySummary> = observation
        .owned
        .iter()
        .filter(|u| u.kind == EntityKind::MachineGunner && u.is_complete && u.hp > 0)
        .map(|u| (u.id, u))
        .collect();
    let before = state.guns.len();
    state.guns.retain(|id| own_guns.contains_key(id));
    state.lost += (before - state.guns.len()) as u32;
    // `ngfall`: a line losing guns with no Depot down at the natural covers nothing; its guns go
    // back to the main's front and to the other systems.
    if fall_on()
        && !state.home
        && state.fired.is_some()
        && state.fell.is_none()
        && state.lost >= fall_lost()
    {
        let depot_down = state.natural.is_some_and(|nat| {
            observation.owned.iter().any(|b| {
                b.kind == EntityKind::ResourceDepot
                    && b.hp > 0
                    && dist2(b.x, b.y, nat.0 as f32, nat.1 as f32) <= squared(FALL_DEPOT_TILES * ts)
            })
        });
        if !depot_down {
            state.fell = Some(tick);
            let front = state
                .natural
                .and_then(|nat| normalized_direction(main, (nat.0 as f32, nat.1 as f32)))
                .map(|d| {
                    (
                        main.0 + d.0 * FALL_FRONT_TILES * ts,
                        main.1 + d.1 * FALL_FRONT_TILES * ts,
                    )
                })
                .unwrap_or(main);
            let front = passable_near(analysis, observation, clamp_to_map(front, observation.map));
            let ids: Vec<u32> = state
                .guns
                .iter()
                .copied()
                .filter(|id| own_guns.contains_key(id))
                .collect();
            if !ids.is_empty() {
                commands.push(Command::Move {
                    units: ids,
                    x: front.0,
                    y: front.1,
                    queued: false,
                });
            }
            state.guns.clear();
        }
    }
    if state.fired.is_some() && state.fell.is_none() {
        for id in own_guns.keys() {
            if !state.retired.contains(id) && state.guns.insert(*id) {
                state.adopted += 1;
            }
        }
    }
    state.slots.retain(|id, _| state.guns.contains(id));
    state.sent.retain(|id, _| state.guns.contains(id));
    let max_hp =
        rts_rules::balance::unit_stats(EntityKind::MachineGunner).map_or(55, |s| s.hp.max(1));
    let mut retiring: Vec<u32> = Vec::new();
    for id in state.guns.iter() {
        let Some(unit) = own_guns.get(id) else {
            continue;
        };
        let hurt = (unit.hp as f32) < retire_hp() * max_hp as f32;
        let near = observation.visible_enemies.iter().any(|enemy| {
            enemy.hp > 0
                && enemy.kind.is_unit()
                && !matches!(enemy.kind, EntityKind::Worker | EntityKind::Golem)
                && dist2(enemy.x, enemy.y, unit.x, unit.y) <= squared(RETIRE_THREAT_TILES * ts)
        });
        if hurt && near {
            retiring.push(*id);
        }
    }
    for id in &retiring {
        if let Some(unit) = own_guns.get(id) {
            let at = (unit.x, unit.y);
            let back = normalized_direction(at, main)
                .map(|d| {
                    (
                        at.0 + d.0 * RETIRE_BACK_TILES * ts,
                        at.1 + d.1 * RETIRE_BACK_TILES * ts,
                    )
                })
                .unwrap_or(main);
            let back = clamp_to_map(back, observation.map);
            commands.push(Command::Move {
                units: vec![*id],
                x: back.0,
                y: back.1,
                queued: false,
            });
        }
        state.guns.remove(id);
        state.slots.remove(id);
        state.sent.remove(id);
        state.retired.insert(*id);
    }
    // `ngmain`: the main first. A raid there the main's own fighters do not beat calls the guns.
    let mut calling = false;
    let mut home_now = false;
    if main_on() && state.fired.is_some() && state.fell.is_none() && !state.guns.is_empty() {
        let raid = main_raid(observation, &state, main, ts);
        if let Some((_, true)) = raid.filter(|_| main_guns_line()) {
            // Guns in the raid: the line forms in front of the main instead.
            if state.called.is_none() {
                state.called = Some(tick);
                state.calls += 1;
            }
            state.call_seen = tick;
            home_now = true;
        } else if let Some((center, _)) = raid {
            if state.called.is_none() {
                state.called = Some(tick);
                state.calls += 1;
                state.call_to = None;
            }
            state.call_seen = tick;
            let moved = state.call_to.is_none_or(|p| {
                dist2(p.0 as f32, p.1 as f32, center.0, center.1) > squared(CALL_SHIFT_TILES * ts)
            });
            let due = tick.saturating_sub(state.call_sent) >= CALL_REORDER_TICKS;
            let ids: Vec<u32> = state
                .guns
                .iter()
                .copied()
                .filter(|id| {
                    own_guns.get(id).is_some_and(|g| {
                        g.state != AiEntityState::Attack
                            && (moved || due || g.state == AiEntityState::Idle)
                    })
                })
                .collect();
            if !ids.is_empty() && (moved || due) {
                commands.push(Command::AttackMove {
                    units: ids,
                    x: center.0,
                    y: center.1,
                    queued: false,
                });
                state.call_to = Some((center.0 as i32, center.1 as i32));
                state.call_sent = tick;
            }
            calling = true;
        } else if state.called.is_some() {
            if tick.saturating_sub(state.call_seen) >= CALL_CLEAR_TICKS {
                state.called = None;
                state.call_to = None;
                state.slots.clear();
                state.sent.clear();
            } else if state.home_now {
                home_now = true;
            } else {
                calling = true;
            }
        }
    }
    // The line moving between the natural and the main takes new posts.
    if home_now != state.home_now {
        state.home_now = home_now;
        state.slots.clear();
        state.sent.clear();
        state.facing = None;
    }
    // Posts: a line `post_out` tiles out from the natural, across the way the enemy comes at it:
    // toward the enemy fighters in sight within `FACE_TILES` of it, else down the walk field.
    let at_main = state.home || home_now;
    let anchor = if at_main {
        Some((main.0 as i32, main.1 as i32))
    } else {
        state.natural
    };
    let out = if at_main { home_post() } else { post_out() };
    if let (false, false, Some(nat)) = (calling, state.guns.is_empty(), anchor) {
        let nat = (nat.0 as f32, nat.1 as f32);
        let near: Vec<(f32, f32)> = observation
            .visible_enemies
            .iter()
            .filter(|enemy| {
                enemy.hp > 0
                    && enemy.kind.is_unit()
                    && !matches!(enemy.kind, EntityKind::Worker | EntityKind::Golem)
                    && dist2(enemy.x, enemy.y, nat.0, nat.1) <= squared(FACE_TILES * ts)
            })
            .map(|enemy| (enemy.x, enemy.y))
            .collect();
        let seen = (!near.is_empty())
            .then(|| {
                let n = near.len() as f32;
                let c = (
                    near.iter().map(|p| p.0).sum::<f32>() / n,
                    near.iter().map(|p| p.1).sum::<f32>() / n,
                );
                normalized_direction(nat, c)
            })
            .flatten();
        let tile = ((nat.0 / ts) as u32, (nat.1 / ts) as u32);
        let walk = descend(&state.field, width, height, tile, FRONT_TILES, 0)
            .map(|t| tile_center(t, observation.map.tile_size))
            .and_then(|front| normalized_direction(nat, front))
            .or_else(|| normalized_direction(main, nat))
            .unwrap_or((1.0, 0.0));
        let current = state
            .facing
            .map(|(x, y)| (x as f32 / 1000.0, y as f32 / 1000.0));
        let wanted = seen.or(current).unwrap_or(walk);
        let fighting = state
            .guns
            .iter()
            .filter_map(|id| own_guns.get(id))
            .any(|gun| {
                observation.visible_enemies.iter().any(|enemy| {
                    enemy.hp > 0
                        && enemy.kind.is_unit()
                        && !matches!(enemy.kind, EntityKind::Worker | EntityKind::Golem)
                        && dist2(enemy.x, enemy.y, gun.x, gun.y) <= squared(FIGHT_TILES * ts)
                })
            });
        let dir = match current {
            Some(c)
                if fighting
                    || c.0 * wanted.0 + c.1 * wanted.1 >= FACE_COS
                    || tick.saturating_sub(state.faced_at) < FACE_TICKS =>
            {
                c
            }
            _ => wanted,
        };
        let stored_dir = ((dir.0 * 1000.0) as i32, (dir.1 * 1000.0) as i32);
        if state.facing != Some(stored_dir) {
            state.facing = Some(stored_dir);
            state.faced_at = tick;
            state.slots.clear();
        }
        let front = (nat.0 + dir.0 * out * ts, nat.1 + dir.1 * out * ts);
        let across = (-dir.1, dir.0);
        let n = guns().max(1);
        let points: Vec<(i32, i32)> = (0..n)
            .map(|i| {
                let offset = (i as f32 - (n as f32 - 1.0) / 2.0) * spacing() * ts;
                let mut p = (front.0 + across.0 * offset, front.1 + across.1 * offset);
                // Off the Depot's footprint: guns on it kept the builder from placing the natural.
                for _ in 0..8 {
                    let clear =
                        (p.0 - nat.0).abs().max((p.1 - nat.1).abs()) >= FOOTPRINT_CLEAR_TILES * ts;
                    if clear {
                        break;
                    }
                    p = (p.0 + dir.0 * ts, p.1 + dir.1 * ts);
                }
                let p = passable_near(analysis, observation, clamp_to_map(p, observation.map));
                (p.0 as i32, p.1 as i32)
            })
            .collect();
        // Each unposted gun takes the free post nearest it.
        let mut unposted: Vec<u32> = state
            .guns
            .iter()
            .copied()
            .filter(|id| !state.slots.contains_key(id))
            .collect();
        unposted.sort();
        for id in unposted {
            let Some(unit) = own_guns.get(&id) else {
                continue;
            };
            if let Some(free) = points
                .iter()
                .filter(|p| !state.slots.values().any(|taken| taken == *p))
                .min_by(|a, b| {
                    dist2(unit.x, unit.y, a.0 as f32, a.1 as f32)
                        .total_cmp(&dist2(unit.x, unit.y, b.0 as f32, b.1 as f32))
                })
            {
                state.slots.insert(id, *free);
            }
        }
        for (id, slot) in state.slots.clone() {
            let Some(unit) = own_guns.get(&id) else {
                continue;
            };
            let at = (slot.0 as f32, slot.1 as f32);
            if dist2(unit.x, unit.y, at.0, at.1) <= squared(ON_SLOT_TILES * ts) {
                if unit.state == AiEntityState::Move {
                    commands.push(Command::HoldPosition {
                        units: vec![id],
                        queued: false,
                    });
                }
                continue;
            }
            // A gun firing near its post stays dug in where it is.
            if unit.state == AiEntityState::Attack
                && dist2(unit.x, unit.y, at.0, at.1) <= squared(FIRING_SLOT_TILES * ts)
            {
                continue;
            }
            if let Some((when, to)) = state.sent.get(&id) {
                if *to == slot
                    && tick.saturating_sub(*when) < REORDER_TICKS
                    && unit.state != AiEntityState::Idle
                {
                    continue;
                }
            }
            commands.push(Command::Move {
                units: vec![id],
                x: at.0,
                y: at.1,
                queued: false,
            });
            commands.push(Command::HoldPosition {
                units: vec![id],
                queued: true,
            });
            state.sent.insert(id, (tick, slot));
        }
    }
    // The defense owns its units: every other system's order for them goes.
    let held: BTreeSet<u32> = state.units().chain(retiring.iter().copied()).collect();
    if !held.is_empty() {
        decision
            .commands
            .retain_mut(|command| super::matchup::strip(command, &held));
    }
    decision.commands.extend(commands);
    decision.trace.notes.insert(
        0,
        format!(
            "natguns fired={} seen={} meth={} watch={} watcher={}{} guns={} q={} adopted={} lost={} retired={} fell={} called={} calls={} home={} rd={}",
            state.fired.map_or("-".to_string(), |t| t.to_string()),
            state.seen.map_or("-".to_string(), |s| format!("{},{}", s.0, s.1)),
            state.meth_seen.map_or("-".to_string(), |t| t.to_string()),
            state.watch.map_or("-".to_string(), |w| format!("{:.0},{:.0}", w.0 as f32 / ts, w.1 as f32 / ts)),
            state.watcher.map_or("-".to_string(), |id| id.to_string()),
            if state.from_starter { "s" } else { "" },
            state.guns.len(),
            queued_guns(observation),
            state.adopted,
            state.lost,
            state.retired.len(),
            state.fell.map_or("-".to_string(), |t| t.to_string()),
            state.called.map_or("-".to_string(), |t| t.to_string()),
            state.calls,
            state.home,
            memory.raid_defense.note,
        ),
    );
    memory.jeff_v1_1.nat_guns = state;
}

/// `ngmain`: the centre of a raid on the main that the main's own fighters do not beat, while
/// nothing comes at the line. Raiders are enemy fighters within `ngmr` tiles of the main and nearer
/// it than the natural; the main's side is every other fighter of Jeff's near it.
fn main_raid(
    observation: &AiObservation,
    state: &NatGunsMemory,
    main: (f32, f32),
    ts: f32,
) -> Option<((f32, f32), bool)> {
    let armed = |e: &AiEntitySummary| {
        e.hp > 0
            && e.kind.is_unit()
            && !matches!(e.kind, EntityKind::Worker | EntityKind::Golem)
            && rts_rules::combat::default_weapon_profile(e.kind).is_some()
    };
    let nat = state.natural.map(|n| (n.0 as f32, n.1 as f32));
    let raiders: Vec<&AiEntitySummary> = observation
        .visible_enemies
        .iter()
        .filter(|e| {
            armed(e)
                && dist2(e.x, e.y, main.0, main.1) <= squared(main_raid_tiles() * ts)
                && nat.is_none_or(|n| dist2(e.x, e.y, main.0, main.1) < dist2(e.x, e.y, n.0, n.1))
        })
        .collect();
    if raiders.len() < main_raid_min() {
        return None;
    }
    // Something coming at the line keeps it there.
    if let Some(n) = nat {
        let reach = squared((post_out() + FIGHT_TILES) * ts);
        if observation.visible_enemies.iter().any(|e| {
            armed(e) && dist2(e.x, e.y, n.0, n.1) <= reach && !raiders.iter().any(|r| r.id == e.id)
        }) {
            return None;
        }
    }
    if main_trade() {
        let meth = observation
            .upgrades
            .contains(&UpgradeKind::Methamphetamines);
        let ours: Vec<_> = observation
            .owned
            .iter()
            .filter(|u| {
                armed(u)
                    && u.is_complete
                    && !state.guns.contains(&u.id)
                    && dist2(u.x, u.y, main.0, main.1) <= squared(MAIN_DEFENDER_TILES * ts)
            })
            .filter_map(|u| fighter(u, meth, false))
            .collect();
        let dug_from = crate::ai_core::decision::opening_rush::EARLIEST_ENTRENCHMENT_TICK;
        let theirs: Vec<_> = raiders
            .iter()
            .filter_map(|e| {
                fighter(
                    e,
                    false,
                    observation.tick >= dug_from && e.state != AiEntityState::Move,
                )
            })
            .collect();
        let trade = estimate_trade(&ours, &theirs, 0);
        if trade.units_killed >= theirs.len() && trade.value_lost <= trade.value_killed {
            return None;
        }
    }
    let n = raiders.len() as f32;
    let guns = raiders
        .iter()
        .any(|e| matches!(e.kind, EntityKind::MachineGunner | EntityKind::AntiTankGun));
    Some((
        (
            raiders.iter().map(|e| e.x).sum::<f32>() / n,
            raiders.iter().map(|e| e.y).sum::<f32>() / n,
        ),
        guns,
    ))
}

/// Whether the gun line stands guard on the natural site: at least `COVER_GUNS` of the defense's
/// guns on their posts and not walking.
pub(in crate::ai_core::decision) fn covering(
    memory: &AiDecisionMemory,
    observation: &AiObservation,
    profile_id: &str,
) -> bool {
    if !active(profile_id) {
        return false;
    }
    let state = &memory.jeff_v1_1.nat_guns;
    if state.fired.is_none() || state.home {
        return false;
    }
    let ts = observation.map.tile_size as f32;
    let posted = state
        .slots
        .iter()
        .filter(|(id, slot)| {
            observation.owned.iter().any(|unit| {
                unit.id == **id
                    && unit.hp > 0
                    && unit.state != AiEntityState::Move
                    && dist2(unit.x, unit.y, slot.0 as f32, slot.1 as f32)
                        <= squared(FIRING_SLOT_TILES * ts)
            })
        })
        .count();
    posted >= COVER_GUNS
}

/// `natguns`: takes the starter nearest the watch post's side out of the Meth strike's squad as the
/// watcher, so it stands on its post (about 1:00 on Schone Tage) before the first enemy gun walks
/// out (1:06-1:10 against Rush AI). A Rifleman trained at home got there at about 2:00.
pub(in crate::ai_core::decision) fn take_starter(
    memory: &mut AiDecisionMemory,
    profile_id: &str,
    starters: &mut BTreeSet<u32>,
) {
    if !active(profile_id) || !watcher_on() || starters.len() < 2 {
        return;
    }
    let state = &mut memory.jeff_v1_1.nat_guns;
    if state.watcher.is_some() || state.fired.is_some() {
        return;
    }
    if let Some(id) = starters.iter().next_back().copied() {
        starters.remove(&id);
        state.watcher = Some(id);
        state.from_starter = true;
    }
}

/// The watch post: on the enemy's walk to the natural, `watch_tiles` steps from the enemy start, then
/// moved `WATCH_SIDE_*` tiles to the side of that way (forest first), still in sight of it. Standing
/// on the road, the starter met the enemy's opening Riflemen coming the other way and died before the
/// first gun came by (Schone Tage 1:16).
fn watch_post(
    analysis: &AiMapAnalysis,
    observation: &AiObservation,
    field: &[u32],
    natural_tile: (u32, u32),
) -> Option<(f32, f32)> {
    let (width, height) = (observation.map.width, observation.map.height);
    let ts = observation.map.tile_size;
    let on_way = descend(field, width, height, natural_tile, u32::MAX, watch_tiles())?;
    let nearer = descend(
        field,
        width,
        height,
        natural_tile,
        u32::MAX,
        watch_tiles() + 6,
    )?;
    let p = tile_center(on_way, ts);
    let q = tile_center(nearer, ts);
    let Some(dir) = normalized_direction(p, q) else {
        return Some(p);
    };
    let tsf = ts as f32;
    let reach = WATCH_SIDE_MAX.ceil() as i32 + 1;
    let mut best: Option<((f32, f32), f32)> = None;
    for dy in -reach..=reach {
        for dx in -reach..=reach {
            let (x, y) = (on_way.0 as i32 + dx, on_way.1 as i32 + dy);
            if x < 0 || y < 0 || x >= width as i32 || y >= height as i32 {
                continue;
            }
            let (x, y) = (x as u32, y as u32);
            if !analysis.tile_is_passable(x, y) {
                continue;
            }
            let c = tile_center((x, y), ts);
            let (vx, vy) = ((c.0 - p.0) / tsf, (c.1 - p.1) / tsf);
            let side = (vx * dir.1 - vy * dir.0).abs();
            if !(WATCH_SIDE_MIN..=WATCH_SIDE_MAX).contains(&side) || (vx * vx + vy * vy) > 100.0 {
                continue;
            }
            let score = if analysis.tile_is_concealment(x, y) {
                100.0
            } else {
                0.0
            } - (side - WATCH_SIDE_BEST).abs()
                - 0.1 * (vx * vx + vy * vy).det_sqrt();
            if best.is_none_or(|(_, s)| score > s) {
                best = Some((c, score));
            }
        }
    }
    Some(best.map_or(p, |(c, _)| c))
}

/// `natguns`: the defense's guns stand in for Riflemen the natural waits for (`riflenat`), two
/// each as under `nomg`; without it the gun money left the natural waiting for ten Riflemen at
/// home until 6-7 minutes on Schone Tage.
pub(in crate::ai_core::decision) fn rifle_credit(
    observation: &AiObservation,
    profile_id: &str,
) -> usize {
    if !active(profile_id) {
        return 0;
    }
    observation
        .owned
        .iter()
        .filter(|unit| unit.kind == EntityKind::MachineGunner && unit.is_complete && unit.hp > 0)
        .count()
        * super::RIFLES_PER_GUN
}

/// Whether an enemy Rifleman or gun in sight moved faster than its walk by `METH_SPEED_MARGIN` off
/// the road since the last decision (as the opening rush's check, which stops with the rush).
fn meth_speed(
    state: &mut NatGunsMemory,
    observation: &AiObservation,
    analysis: &AiMapAnalysis,
) -> bool {
    const METH_SPEED_MARGIN: f32 = 1.15;
    const SAMPLE_MAX_TICKS: u32 = 12;
    const MEMORY_TICKS: u32 = config::TICK_HZ * 2;
    let tick = observation.tick;
    let ts = observation.map.tile_size.max(1) as f32;
    let off_road = |x: f32, y: f32| {
        x >= 0.0 && y >= 0.0 && !analysis.tile_is_road((x / ts) as u32, (y / ts) as u32)
    };
    let mut fast = false;
    for enemy in &observation.visible_enemies {
        if !matches!(enemy.kind, EntityKind::Rifleman | EntityKind::MachineGunner) || enemy.hp == 0
        {
            continue;
        }
        if let Some(&(seen, x, y)) = state.sightings.get(&enemy.id) {
            let elapsed = tick.saturating_sub(seen);
            let (from_off, to_off) = (off_road(x as f32, y as f32), off_road(enemy.x, enemy.y));
            // Road to road counts too, against road speed: Rush AI's units walk the road.
            let terrain = if from_off && to_off {
                Some(1.0)
            } else if !from_off && !to_off {
                Some(rts_rules::terrain::ROAD_MOVEMENT_SPEED_MULTIPLIER)
            } else {
                None
            };
            if let (true, Some(terrain)) = ((1..=SAMPLE_MAX_TICKS).contains(&elapsed), terrain) {
                let speed = dist2(x as f32, y as f32, enemy.x, enemy.y).det_sqrt() / elapsed as f32;
                let base = rts_rules::defs::unit_def(enemy.kind).map_or(1.6, |def| def.stats.speed);
                if speed > base * terrain * METH_SPEED_MARGIN {
                    fast = true;
                }
            }
        }
        state
            .sightings
            .insert(enemy.id, (tick, enemy.x as i32, enemy.y as i32));
    }
    state
        .sightings
        .retain(|_, (seen, _, _)| tick.saturating_sub(*seen) <= MEMORY_TICKS);
    fast
}
