//! Jeff's AI V1.1's first push as most of his army, on a clock (testing; both off by default).
//!
//! Against Eco AI (120 games, main 77df9d1df) the first push carried 30% of Jeff's army value
//! (half his Tanks, 3-6 of his ~70 Riflemen) while 57 Riflemen stood on the base stations, 41 of
//! them at the third. It met Eco's middle army with 5 Tanks to 6 and lost 5.9 Tanks to 1.9 in 90 s
//! (Classic 2-7-1). First pushes that left in the 6:30 window went 60-5-8; those that left at 7:00
//! or later went 19-14-13, by when Eco's 3rd base (4:50) and 4th (6:50) were paying.
//!
//! - **`masspush`**: the push keeps only the home Tank back, takes `mprpt` (4) Riflemen per Tank up
//!   to `mprmax` (30) from wherever they stand, the station surplus first (bases past the natural
//!   keep `KEEP_BASE`, the main its floor, the natural's line all of its own), and leaves once the
//!   units gathered with it are `mpshare` (60%) of Jeff's army value, or `mpwait` (60 s) into its
//!   assembly.
//! - **`pushclock`**: the first push leaves at `pcat` (6:45) with `pcmin` (3) or more Tanks even
//!   when the Tank count or the remembered army near the route would hold it back, and from then until
//!   it leaves keeps no Tank home past the home Tank, so the push forms.

use super::*;
use crate::ai_core::decision::geometry::{dist2, squared};

/// Riflemen kept on each base line past the natural.
const KEEP_BASE: usize = 3;
/// The first-launch Riflemen this close to the push's centre count as gathered with it.
const GATHER_TILES: f32 = 14.0;
/// The escort is sized for at least this many Tanks, so Tanks that join later have Riflemen.
const MIN_ESCORT_TANKS: usize = 3;

/// `masspush` for this memory's profile.
pub(in crate::ai_core::decision) fn on(memory: &AiDecisionMemory) -> bool {
    memory.profile_id().is_some_and(is_jeff_v1_1) && !off("masspush")
}

/// `masspush`'s empty home, here. Under `mpschone` the push keeps the usual home Tanks on Schone
/// Tage, where it takes the southern way, and still takes its Riflemen and gathers: against
/// Pressure AI the first push took all of Jeff's Tanks but the home Tank south or through the V
/// while Pressure walked into the main by the other way (mains lost at 8:50-9:40 with Jeff ahead
/// on army). Schone Tage s80-99 both sides on main c87cb7ca8: Pressure AI 19-17-4 -> 40-0-0
/// (+0.475 +- 0.078); Rush AI s80-94 18-10-2 -> 15-12-3 (-0.117 +- 0.066), where Jeff as player 2
/// is already behind; standing all of `masspush` down there instead did worse (Pressure 35-2-3).
///
/// Testing: `mphome` keeps the usual home Tanks on every map; `mpfirst` empties the home only for
/// the first push, until it leaves. On Doppelganger against Pressure AI every Tank but the home
/// one stood in the assembling push, so no later base found a free escort Tank (`/e0`) and Jeff
/// stayed on three bases (then two) to Pressure's five; with `masspush` off he took bases 4-6.
fn home_on(observation: &AiObservation, memory: &AiDecisionMemory) -> bool {
    let schone = memory
        .profile_id()
        .is_some_and(|id| super::south_route::way(id, observation).is_some());
    on(memory)
        && (off("mpschone") || !schone)
        && off("mphome")
        && (off("mpfirst") || !memory.containment.wave_launched)
}

/// `pushclock` for this memory's profile.
fn clock_on(memory: &AiDecisionMemory) -> bool {
    memory.profile_id().is_some_and(is_jeff_v1_1) && !off("pushclock")
}

/// Tanks the push leaves at home past the home Tank: none with `masspush`, nor with `pushclock`
/// from its time until the first push leaves, so the push forms on the clock.
pub(in crate::ai_core::decision) fn keep_home(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    usual: usize,
) -> usize {
    let clock = clock_on(memory)
        && !memory.containment.wave_launched
        && observation.tick as f32 >= param("pcat", 405.0) * config::TICK_HZ as f32;
    if home_on(observation, memory) || clock {
        0
    } else {
        usual
    }
}

fn combat_value(unit: &AiEntitySummary) -> u32 {
    match unit.kind {
        EntityKind::Tank
        | EntityKind::Rifleman
        | EntityKind::MachineGunner
        | EntityKind::Panzerfaust
        | EntityKind::ScoutCar => super::push::unit_value(unit.kind),
        _ => 0,
    }
}

/// `masspush`: the push's Riflemen, nearest `anchor` first, or `None` when off.
pub(in crate::ai_core::decision) fn escorts(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    anchor: (f32, f32),
) -> Option<Vec<u32>> {
    if !on(memory) {
        return None;
    }
    let per_tank = param("mprpt", 4.0).max(0.0) as usize;
    let most = param("mprmax", 30.0).max(0.0) as usize;
    let tanks = memory.containment.active_tanks.len().max(MIN_ESCORT_TANKS);
    let wanted = (per_tank * tanks).min(most);
    let stations = &memory.jeff_v1_1.stations;
    let surplus: BTreeSet<u32> = stations.rifle_surplus(KEEP_BASE).into_iter().collect();
    let mut riflemen: Vec<&AiEntitySummary> = observation
        .owned
        .iter()
        .filter(|unit| {
            unit.kind == EntityKind::Rifleman
                && unit.is_complete
                && unit.hp > 0
                && unit.free_for_combat
                && (memory.containment.active_riflemen.contains(&unit.id)
                    || surplus.contains(&unit.id)
                    || stations.rifle_post(unit.id).is_none())
                && !memory.expansion_security.riflemen.contains(&unit.id)
                && !memory
                    .route_line
                    .reserved()
                    .any(|reserved| reserved == unit.id)
                && !memory.third_pressure.is_reserved(unit.id)
                && !memory.jeff_v1_1.deny.holds(unit.id)
                && !memory.jeff_v1_1.rifle_raid.holds(unit.id)
                && !memory.jeff_v1_1.counter.holds(unit.id)
                && !memory.jeff_v1_1.tank_raid.holds(unit.id)
        })
        .collect();
    // Riflemen already with the push stay with it; the rest come nearest first.
    riflemen.sort_by(|left, right| {
        let held = |id: u32| !memory.containment.active_riflemen.contains(&id);
        held(left.id)
            .cmp(&held(right.id))
            .then_with(|| {
                dist2(left.x, left.y, anchor.0, anchor.1)
                    .total_cmp(&dist2(right.x, right.y, anchor.0, anchor.1))
            })
            .then(left.id.cmp(&right.id))
    });
    Some(
        riflemen
            .into_iter()
            .take(wanted)
            .map(|unit| unit.id)
            .collect(),
    )
}

/// `masspush`: whether the assembling push has gathered enough of the army to leave: the push
/// units within `GATHER_TILES` of `center` are worth `mpshare` of Jeff's army, or the assembly has
/// run `mpwait` seconds. Always true when off.
pub(in crate::ai_core::decision) fn gathered(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    units: &[u32],
    center: (f32, f32),
    assembly_elapsed: u32,
) -> bool {
    if !on(memory) {
        return true;
    }
    let wait = (param("mpwait", 60.0).max(0.0) * config::TICK_HZ as f32) as u32;
    if assembly_elapsed >= wait {
        return true;
    }
    let near = squared(GATHER_TILES * observation.map.tile_size as f32);
    let army: u32 = observation
        .owned
        .iter()
        .filter(|unit| unit.is_complete && unit.hp > 0)
        .map(combat_value)
        .sum();
    let push: u32 = observation
        .owned
        .iter()
        .filter(|unit| unit.is_complete && unit.hp > 0 && units.contains(&unit.id))
        .filter(|unit| dist2(unit.x, unit.y, center.0, center.1) <= near)
        .map(combat_value)
        .sum();
    push as f32 >= param("mpshare", 0.6) * army as f32
}

/// `pushclock`: the first push leaves now whatever holds it back by weight.
pub(in crate::ai_core::decision) fn clock_due(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    tanks: usize,
) -> bool {
    clock_on(memory)
        && !memory.containment.wave_launched
        && observation.tick as f32 >= param("pcat", 405.0) * config::TICK_HZ as f32
        && tanks as f32 >= param("pcmin", 3.0)
}
