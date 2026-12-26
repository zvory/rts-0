//! `nestcrush` (testing): Jeff's AI V1.1's free Tanks crush an enemy infantry nest parked near its
//! bases with nothing near it that can hurt a Tank.
//!
//! Rifle and machine-gun fire does a Tank a quarter of its damage. Rush AI parks its Machine
//! Gunners about 20 tiles off Jeff's main on every map (29 of 240 combined-build games had 8+
//! Riflemen and Machine Gunners there with no enemy Tank or Panzerfaust within 16 tiles while 4+
//! of Jeff's Tanks stood at home). On Schone Tage as player 2 the nest sits between the main and
//! its north third site: the third's Rifle escort walked into 17-20 Machine Gunners and died at
//! 6:00, and at 8:00 ten of Jeff's Tanks stood at the main 25 tiles from the nest while Jeff never
//! took a third and lost 4 of 10. (`nestclear`, in `expansion_security`, is narrower: the natural's
//! Tank siege clears infantry camped on a given-up natural site.)
//!
//! - **Nest**: the densest knot of `NEST_MIN` enemy Riflemen and Machine Gunners within
//!   `KNOT_TILES` of each other, seen within `SEEN_TICKS`, within `NEAR_TILES` of a Jeff Depot, with
//!   no enemy Tank seen within `COVER_TILES` of it in `ARMOR_TICKS`, and no more than `MAX_FAUSTS`
//!   enemy Panzerfausts within `FAUST_TILES`.
//! - **Party**: the free healthy Tanks (counter-strike's test) within `GATHER_TILES` of the nest,
//!   at least `MIN_TANKS` and one for every `NEST_PER_TANK` infantry in the nest.
//! - **Go**: attack-move at the nest, re-aimed every `REORDER_TICKS` at the knot's centre.
//! - **Done**: no enemy infantry left within `CLEARED_TILES` of the nest with the party there;
//!   or enemy armour near the party (a Tank in sight within `COVER_TILES`, or more than
//!   `MAX_FAUSTS` Panzerfausts within `FAUST_TILES`); or out `OUT_TICKS`. Then the Tanks are let go
//!   and the place is left alone `HOT_TICKS` (`REST_TICKS` after a clear). A Tank below
//!   `LOW_HP` goes back to the others' rules at once.

use super::*;
use crate::ai_core::decision::geometry::{dist2, squared};

const NEST_MIN: usize = 8;
const KNOT_TILES: f32 = 6.0;
const SEEN_TICKS: u32 = config::TICK_HZ * 90;
const NEAR_TILES: f32 = 32.0;
const COVER_TILES: f32 = 16.0;
const ARMOR_TICKS: u32 = config::TICK_HZ * 30;
const FAUST_TILES: f32 = 12.0;
const MAX_FAUSTS: usize = 1;
const GATHER_TILES: f32 = 45.0;
const MIN_TANKS: usize = 4;
const NEST_PER_TANK: usize = 5;
const SET_OUT_HP: f32 = 0.7;
const LOW_HP: f32 = 0.4;
const CLEARED_TILES: f32 = 8.0;
const ARRIVE_TILES: f32 = 6.0;
const OUT_TICKS: u32 = config::TICK_HZ * 90;
const HOT_TICKS: u32 = config::TICK_HZ * 90;
const REST_TICKS: u32 = config::TICK_HZ * 20;
const REORDER_TICKS: u32 = config::TICK_HZ * 2;

/// V1.1's nest crush.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(in crate::ai_core::decision) struct NestCrushMemory {
    tanks: BTreeSet<u32>,
    nest: Option<(i32, i32)>,
    since: u32,
    ordered: u32,
    hot: Vec<((i32, i32), u32)>,
    sent: u32,
    cleared: u32,
    why: &'static str,
}

impl NestCrushMemory {
    pub(in crate::ai_core::decision) fn units(&self) -> impl Iterator<Item = u32> + '_ {
        self.tanks.iter().copied()
    }

    fn token(&self) -> String {
        format!(
            " ncr={}t s{}c{} {}",
            self.tanks.len(),
            self.sent,
            self.cleared,
            self.why
        )
    }

    fn stop(&mut self, tick: u32, hold: u32, why: &'static str) {
        if let Some(nest) = self.nest.take() {
            self.hot.push((nest, tick.saturating_add(hold)));
        }
        self.tanks.clear();
        self.why = why;
    }
}

pub(in crate::ai_core::decision) fn active(memory: &AiDecisionMemory) -> bool {
    memory.profile_id().is_some_and(is_jeff_v1_1) && !super::off("nestcrush")
}

fn hp_share(unit: &AiEntitySummary) -> f32 {
    let max = config::unit_stats(unit.kind).map_or(1, |stats| stats.hp.max(1));
    unit.hp as f32 / max as f32
}

fn point((x, y): (i32, i32)) -> (f32, f32) {
    (x as f32, y as f32)
}

fn stored((x, y): (f32, f32)) -> (i32, i32) {
    (x.round() as i32, y.round() as i32)
}

fn is_nest_kind(kind: EntityKind) -> bool {
    matches!(kind, EntityKind::Rifleman | EntityKind::MachineGunner)
}

/// Enemy units by id, last seen: in sight now, else remembered within `max_age`.
fn enemies(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    max_age: u32,
) -> BTreeMap<u32, (EntityKind, (f32, f32), u32)> {
    let tick = observation.tick;
    let mut out: BTreeMap<u32, (EntityKind, (f32, f32), u32)> = memory
        .jeff_v1_1
        .push
        .remembered()
        .filter(|(_, _, _, _, seen)| tick.saturating_sub(*seen) <= max_age)
        .map(|(id, kind, _, at, seen)| (id, (kind, at, seen)))
        .collect();
    for enemy in observation
        .visible_enemies
        .iter()
        .filter(|enemy| enemy.hp > 0)
    {
        out.insert(enemy.id, (enemy.kind, (enemy.x, enemy.y), tick));
    }
    out
}

/// The densest knot of nest infantry: its centre and size.
fn densest(points: &[(f32, f32)], ts: f32) -> Option<((f32, f32), usize)> {
    let reach = squared(KNOT_TILES * ts);
    let mut best: Option<((f32, f32), usize)> = None;
    for p in points {
        let knot: Vec<&(f32, f32)> = points
            .iter()
            .filter(|q| dist2(p.0, p.1, q.0, q.1) <= reach)
            .collect();
        if best.is_some_and(|(_, n)| knot.len() <= n) {
            continue;
        }
        let n = knot.len() as f32;
        let centre = (
            knot.iter().map(|q| q.0).sum::<f32>() / n,
            knot.iter().map(|q| q.1).sum::<f32>() / n,
        );
        best = Some((centre, knot.len()));
    }
    best
}

/// Enemy armour near `at`: Tanks seen in `ARMOR_TICKS` within `COVER_TILES`, or too many
/// Panzerfausts within `FAUST_TILES`.
fn armored(
    seen: &BTreeMap<u32, (EntityKind, (f32, f32), u32)>,
    tick: u32,
    at: (f32, f32),
    ts: f32,
) -> bool {
    let tanks = seen.values().any(|(kind, pos, when)| {
        matches!(kind, EntityKind::Tank | EntityKind::AntiTankGun)
            && tick.saturating_sub(*when) <= ARMOR_TICKS
            && dist2(pos.0, pos.1, at.0, at.1) <= squared(COVER_TILES * ts)
    });
    let fausts = seen
        .values()
        .filter(|(kind, pos, when)| {
            *kind == EntityKind::Panzerfaust
                && tick.saturating_sub(*when) <= ARMOR_TICKS
                && dist2(pos.0, pos.1, at.0, at.1) <= squared(FAUST_TILES * ts)
        })
        .count();
    tanks || fausts > MAX_FAUSTS
}

/// Runs the nest crush (see the module docs). `held`: units other systems hold.
pub(in crate::ai_core::decision) fn clear(
    actions: &mut AiActionContext<'_>,
    observation: &AiObservation,
    memory: &mut AiDecisionMemory,
    intents: &mut Vec<AiIntent>,
    held: &BTreeSet<u32>,
) {
    if !active(memory) {
        memory.jeff_v1_1.nest_crush = NestCrushMemory::default();
        return;
    }
    let tick = observation.tick;
    let ts = observation.map.tile_size as f32;
    let by_id: BTreeMap<u32, &AiEntitySummary> = observation
        .owned
        .iter()
        .filter(|unit| unit.hp > 0)
        .map(|unit| (unit.id, unit))
        .collect();
    let seen = enemies(observation, memory, SEEN_TICKS);
    {
        let state = &mut memory.jeff_v1_1.nest_crush;
        state.hot.retain(|(_, until)| tick < *until);
        state
            .tanks
            .retain(|id| by_id.get(id).is_some_and(|unit| hp_share(unit) >= LOW_HP));
        if state.nest.is_some() && state.tanks.is_empty() {
            state.stop(tick, HOT_TICKS, "lost");
        }
    }
    if memory.jeff_v1_1.nest_crush.nest.is_none() {
        launch(observation, memory, held, &by_id, &seen);
    }
    let Some(nest) = memory.jeff_v1_1.nest_crush.nest.map(point) else {
        return;
    };
    let tanks: Vec<&AiEntitySummary> = memory
        .jeff_v1_1
        .nest_crush
        .tanks
        .iter()
        .filter_map(|id| by_id.get(id).copied())
        .collect();
    let n = tanks.len().max(1) as f32;
    let mid = (
        tanks.iter().map(|unit| unit.x).sum::<f32>() / n,
        tanks.iter().map(|unit| unit.y).sum::<f32>() / n,
    );
    // Armour near the party, in sight now.
    let near_party = observation
        .visible_enemies
        .iter()
        .filter(|enemy| enemy.hp > 0);
    let tank_near = near_party.clone().any(|enemy| {
        matches!(enemy.kind, EntityKind::Tank | EntityKind::AntiTankGun)
            && tanks
                .iter()
                .any(|unit| dist2(unit.x, unit.y, enemy.x, enemy.y) <= squared(COVER_TILES * ts))
    });
    let fausts_near = near_party
        .filter(|enemy| enemy.kind == EntityKind::Panzerfaust)
        .filter(|enemy| dist2(mid.0, mid.1, enemy.x, enemy.y) <= squared(FAUST_TILES * ts))
        .count();
    if tank_near || fausts_near > MAX_FAUSTS {
        memory.jeff_v1_1.nest_crush.stop(tick, HOT_TICKS, "armor");
        return;
    }
    if tick.saturating_sub(memory.jeff_v1_1.nest_crush.since) >= OUT_TICKS {
        memory.jeff_v1_1.nest_crush.stop(tick, HOT_TICKS, "timeout");
        return;
    }
    // The knot as it stands now, near where it was.
    let infantry: Vec<(f32, f32)> = seen
        .values()
        .filter(|(kind, pos, _)| {
            is_nest_kind(*kind)
                && dist2(pos.0, pos.1, nest.0, nest.1) <= squared(CLEARED_TILES * ts)
        })
        .map(|(_, pos, _)| *pos)
        .collect();
    let arrived = dist2(mid.0, mid.1, nest.0, nest.1) <= squared(ARRIVE_TILES * ts);
    let in_sight: usize = observation
        .visible_enemies
        .iter()
        .filter(|enemy| enemy.hp > 0 && is_nest_kind(enemy.kind))
        .filter(|enemy| dist2(enemy.x, enemy.y, nest.0, nest.1) <= squared(CLEARED_TILES * ts))
        .count();
    if arrived && in_sight == 0 {
        let state = &mut memory.jeff_v1_1.nest_crush;
        state.cleared += 1;
        state.stop(tick, REST_TICKS, "cleared");
        return;
    }
    let aim = densest(&infantry, ts).map_or(nest, |(centre, _)| centre);
    memory.jeff_v1_1.nest_crush.nest = Some(stored(aim));
    if tick.saturating_sub(memory.jeff_v1_1.nest_crush.ordered) < REORDER_TICKS {
        return;
    }
    memory.jeff_v1_1.nest_crush.ordered = tick;
    let ids = tanks.iter().map(|unit| unit.id);
    if let Some(units) = actions::attack_move_units(actions, ids, aim.0, aim.1) {
        intents.push(AiIntent::Attack { units });
    }
}

fn launch(
    observation: &AiObservation,
    memory: &mut AiDecisionMemory,
    held: &BTreeSet<u32>,
    by_id: &BTreeMap<u32, &AiEntitySummary>,
    seen: &BTreeMap<u32, (EntityKind, (f32, f32), u32)>,
) {
    let tick = observation.tick;
    let ts = observation.map.tile_size as f32;
    let depots: Vec<(f32, f32)> = observation
        .owned
        .iter()
        .filter(|unit| unit.kind == EntityKind::ResourceDepot && unit.hp > 0)
        .map(|unit| (unit.x, unit.y))
        .collect();
    let near = |at: (f32, f32)| {
        depots
            .iter()
            .any(|d| dist2(d.0, d.1, at.0, at.1) <= squared(NEAR_TILES * ts))
    };
    let infantry: Vec<(f32, f32)> = seen
        .values()
        .filter(|(kind, pos, _)| is_nest_kind(*kind) && near(*pos))
        .map(|(_, pos, _)| *pos)
        .collect();
    let Some((nest, size)) = densest(&infantry, ts) else {
        return;
    };
    if size < NEST_MIN {
        return;
    }
    let state = &memory.jeff_v1_1.nest_crush;
    if state.hot.iter().any(|(at, _)| {
        let at = point(*at);
        dist2(at.0, at.1, nest.0, nest.1) <= squared(CLEARED_TILES * ts)
    }) {
        return;
    }
    if armored(seen, tick, nest, ts) {
        memory.jeff_v1_1.nest_crush.why = "covered";
        return;
    }
    let reserved = memory.squad_reserved();
    let free = |unit: &AiEntitySummary| {
        unit.kind == EntityKind::Tank
            && unit.is_complete
            && unit.free_for_combat
            && hp_share(unit) >= SET_OUT_HP
            && !held.contains(&unit.id)
            && !memory.stays_out_of_home_defense(unit.id)
            && !reserved.contains(&unit.id)
            && !memory.later_bases.guards.contains(&unit.id)
            && !memory.containment.active_tanks.contains(&unit.id)
            && memory.home_defensive_tank != Some(unit.id)
            && !memory.jeff_v1_1.counter.holds(unit.id)
            && dist2(unit.x, unit.y, nest.0, nest.1) <= squared(GATHER_TILES * ts)
    };
    let tanks: Vec<u32> = by_id
        .values()
        .filter(|unit| free(unit))
        .map(|unit| unit.id)
        .collect();
    let need = MIN_TANKS.max(size.div_ceil(NEST_PER_TANK));
    if tanks.len() < need {
        memory.jeff_v1_1.nest_crush.why = "few";
        return;
    }
    let state = &mut memory.jeff_v1_1.nest_crush;
    state.tanks = tanks.into_iter().collect();
    state.nest = Some(stored(nest));
    state.since = tick;
    state.ordered = 0;
    state.sent += 1;
    state.why = "go";
}

/// The trace token, on the matchup line.
pub(in crate::ai_core::decision) fn finish(decision: &mut AiDecision, memory: &AiDecisionMemory) {
    if !active(memory) {
        return;
    }
    let token = memory.jeff_v1_1.nest_crush.token();
    match decision.trace.matchup.as_mut() {
        Some(line) => line.push_str(&token),
        None => decision.trace.matchup = Some(format!("v1_1_mm{token}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const TS: f32 = config::TILE_SIZE as f32;

    fn at(x: f32, y: f32) -> (f32, f32) {
        (x * TS, y * TS)
    }

    #[test]
    fn densest_finds_the_knot_not_the_stragglers() {
        let mut points: Vec<(f32, f32)> = (0..9)
            .map(|i| at(30.0 + (i % 3) as f32, 32.0 + (i / 3) as f32))
            .collect();
        points.push(at(60.0, 60.0));
        points.push(at(70.0, 10.0));
        let (centre, size) = densest(&points, TS).unwrap();
        assert_eq!(size, 9);
        assert!((centre.0 / TS - 31.0).abs() < 0.5 && (centre.1 / TS - 33.0).abs() < 0.5);
    }

    #[test]
    fn a_tank_or_two_panzerfausts_cover_a_nest() {
        let tick = 10_000;
        let nest = at(30.0, 30.0);
        let mut seen: BTreeMap<u32, (EntityKind, (f32, f32), u32)> = BTreeMap::new();
        seen.insert(1, (EntityKind::Panzerfaust, at(34.0, 30.0), tick));
        assert!(!armored(&seen, tick, nest, TS));
        seen.insert(2, (EntityKind::Panzerfaust, at(30.0, 36.0), tick));
        assert!(armored(&seen, tick, nest, TS));
        seen.clear();
        seen.insert(
            3,
            (
                EntityKind::Tank,
                at(44.0, 30.0),
                tick - config::TICK_HZ * 10,
            ),
        );
        assert!(armored(&seen, tick, nest, TS));
        // Seen too long ago, or too far off, it does not count.
        seen.insert(
            3,
            (
                EntityKind::Tank,
                at(44.0, 30.0),
                tick - config::TICK_HZ * 40,
            ),
        );
        assert!(!armored(&seen, tick, nest, TS));
        seen.insert(3, (EntityKind::Tank, at(50.0, 30.0), tick));
        assert!(!armored(&seen, tick, nest, TS));
    }
}

/// `nestclear` (testing, in `expansion_security`, over its given-up `rejected_sites`): enemy
/// infantry camped on a natural site Jeff gave up, with no enemy armor
/// seen near it lately, is cleared by the natural's Tank siege once Jeff stands on two Depots, with
/// `ncn` (4) Tanks once `ncmin` (4) are free. On Schone Tage as player 2 against Rush AI 11-15
/// Machine Gunners sat on the near natural from 3:12 to the tick cap; `natmove` moved the natural
/// south, the third's Rifleman escorts were driven off the old site at 5:00, and 7-16 Jeff Tanks
/// stood at the south base while Rush took four bases: 6 of 20 games drawn or lost. A Machine
/// Gunner barely scratches a Tank, and the siege stands out of every infantry reach. Returns the
/// camped unit nearest Jeff's main.
pub(in crate::ai_core::decision) fn nest_point(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    rejected_sites: &BTreeSet<(u32, u32)>,
) -> Option<(f32, f32)> {
    if !memory.profile_id().is_some_and(is_jeff_v1_1) || off("nestclear") {
        return None;
    }
    let ts = observation.map.tile_size as f32;
    let since = observation.tick.saturating_sub(NEST_SEEN_TICKS);
    let main = tile_center(observation.own_start_tile, observation.map.tile_size);
    rejected_sites
        .iter()
        .filter_map(|site| {
            crate::ai_core::decision::geometry::building_center(
                *site,
                EntityKind::ResourceDepot,
                observation.map.tile_size,
            )
        })
        .filter(|center| {
            !super::push::armor_seen_near(memory, *center, NEST_ARMOR_TILES * ts, since)
        })
        .flat_map(|center| {
            super::push::infantry_seen_near(memory, center, NEST_SITE_TILES * ts, since)
        })
        .min_by(|a, b| dist2(a.0, a.1, main.0, main.1).total_cmp(&dist2(b.0, b.1, main.0, main.1)))
}

/// `nestclear`: enemy infantry seen this close to a given-up natural lately is camped on it...
const NEST_SITE_TILES: f32 = 15.0;
const NEST_SEEN_TICKS: u32 = config::TICK_HZ * 45;
/// ... unless an enemy Tank, anti-Tank Gun, artillery or rocket launcher was seen this close.
const NEST_ARMOR_TILES: f32 = 18.0;
