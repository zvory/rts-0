//! Jeff's AI V1.1 takes base 3 by safety and bank rather than by Tank count. V1.0 waited for five
//! Tanks, three of them free, with the home reserve still home after two guards left; against
//! Pressure AI it held 0-3 Depots while Pressure ran five bases.
//!
//! - **Escort, not reserve**: the base goes once an escort is free, two Tanks or, short of them, a
//!   squad of `ESCORT_RIFLES` Riflemen and `ESCORT_GUNS` Machine Gunners; the home reserve no longer
//!   holds it back.
//! - **Bank trigger**: Steel at `BANK_STEEL` or more for `BANK_TICKS` takes it too, Tanks or not, and
//!   meanwhile that Steel buys Riflemen and guns (`banked`).
//! - **Safer sites**: a site on the enemy's route to the main costs `ROUTE_PENALTY_SCALE` times as
//!   much head start as V1.0's.
//! - **Quick retry**: a failed site is ruled out and the next one tried after `RETRY_TICKS`.
//! - **Site retry** (`siteretry`): a site is ruled out only after V1.0's `MAX_SITE_FAILURES`, and
//!   for `SITE_REJECT_TICKS`, not for good. On Crossroads vs Pressure AI the escort to the best
//!   third, 20 tiles short of it, lost 2 of 10 Riflemen to a passing wave at 5:20; the site was
//!   never tried again and the later tries went to far sites, where the builder died.

use super::*;
use crate::ai_core::decision::geometry::dist2;

const ESCORT_TANKS: usize = 2;
const ESCORT_RIFLES: usize = 4;
const ESCORT_GUNS: usize = 2;
pub(in crate::ai_core::decision) const BANK_STEEL: u32 = 600;
const BANK_TICKS: u32 = config::TICK_HZ * 30;
pub(in crate::ai_core::decision) const ROUTE_PENALTY_SCALE: i32 = 2;
pub(in crate::ai_core::decision) const RETRY_TICKS: u32 = config::TICK_HZ * 20;
/// `siteretry`: how long a ruled-out site stays out.
pub(in crate::ai_core::decision) const SITE_REJECT_TICKS: u32 = config::TICK_HZ * 120;

/// `siteretry`: whether V1.1 counts a site's failures and lets a ruled-out site back in.
pub(in crate::ai_core::decision) fn site_retry() -> bool {
    !super::off("siteretry")
}
/// The escort's posts stand this far in front of the site and this far apart across it.
const ESCORT_POST_TILES: f32 = 5.0;
const ESCORT_SPACING_TILES: f32 = 1.75;
const ESCORT_RANK_WIDTH: usize = 6;
const ESCORT_RANK_TILES: f32 = 2.0;

/// Notes how long V1.1's Steel has stood at `BANK_STEEL` or more, for base 3, and how long with a
/// Tank out, for spending on more production and infantry. Before the first Tank the bank is the
/// spend plan's savings for the natural, the Factory and the Tank: spent on Barracks and Riflemen
/// then, it would put the first Tank back.
pub(in crate::ai_core::decision) fn note_bank(
    observation: &AiObservation,
    memory: &mut AiDecisionMemory,
    profile_id: &str,
) {
    let state = &mut memory.jeff_v1_1;
    let tank_out = observation
        .owned
        .iter()
        .any(|unit| unit.kind == EntityKind::Tank && unit.is_complete && unit.hp > 0);
    let rich = is_jeff_v1_1(profile_id) && observation.economy.steel >= BANK_STEEL;
    if !rich {
        state.base_bank_since = None;
    } else if state.base_bank_since.is_none() {
        state.base_bank_since = Some(observation.tick);
    }
    if !rich || !tank_out {
        state.banked_since = None;
    } else if state.banked_since.is_none() {
        state.banked_since = Some(observation.tick);
    }
}

/// Whether V1.1 has banked `BANK_STEEL` Steel for `BANK_TICKS`, Tank or not: base 3 is due.
pub(in crate::ai_core::decision) fn base_banked(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
) -> bool {
    memory
        .jeff_v1_1
        .base_bank_since
        .is_some_and(|since| observation.tick.saturating_sub(since) >= BANK_TICKS)
}

/// Whether V1.1 has banked `BANK_STEEL` Steel for `BANK_TICKS`.
pub(in crate::ai_core::decision) fn banked(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
) -> bool {
    memory
        .jeff_v1_1
        .banked_since
        .is_some_and(|since| observation.tick.saturating_sub(since) >= BANK_TICKS)
}

/// Banked Steel builds production to spend it: V1.1 mines about 2,000 Steel a minute by 5:00 on
/// Classic and floated 900-1,000 of it with two Barracks and one or two Factories, while Pressure
/// AI grows to four Vehicle Works on its float.
const BANKED_BARRACKS: usize = 4;
const BANKED_FACTORIES: usize = 4;
/// A Factory more needs this much Oil in the bank too, for the Tanks it is to build.
const BANKED_FACTORY_OIL: u32 = 250;

/// The Barracks V1.1 builds toward. Its oldest Barracks trains only guns, so from V1.0's second
/// Barracks on it keeps one more for the Riflemen: with two, it fielded 4-14 Riflemen against
/// Pressure AI's 10-12 Panzerfausts where V1.0 fielded 20-33. While its Steel is banked, at least
/// `BANKED_BARRACKS`.
pub(in crate::ai_core::decision) fn barracks_target(
    profile_id: &str,
    banked: bool,
    target: usize,
) -> usize {
    if !is_jeff_v1_1(profile_id) {
        return target;
    }
    let target = if target >= 2 && !super::off("extrabarracks") {
        target + 1
    } else {
        target
    };
    if banked && !super::off("bankprod") {
        target.max(BANKED_BARRACKS)
    } else {
        target
    }
}

/// Whether V1.1 builds another Factory on banked Steel and Oil, up to `BANKED_FACTORIES`.
pub(in crate::ai_core::decision) fn extra_factory(
    profile_id: &str,
    banked: bool,
    observation: &AiObservation,
    factories: usize,
) -> bool {
    is_jeff_v1_1(profile_id)
        && !super::off("bankprod")
        && banked
        && observation.economy.oil >= BANKED_FACTORY_OIL
        && factories < BANKED_FACTORIES
}

/// `escort2`: the tick until which the Rifleman opening's base escort waits for a second Tank
/// (`e2max` seconds, default 360).
fn escort_two_until() -> u32 {
    (super::param("e2max", 360.0) * config::TICK_HZ as f32) as u32
}

/// `e2route` (testing): notes once whether the natural's Depot stands within `e2rt` tiles (default
/// 16) of the base route, the enemy's way in. `escort2` then holds base 3's escort for a second Tank
/// only there: on The River the natural is Pressure AI's first stop (4:31) and fell without its
/// Tank, while on Doppelganger it stands off the way in, Pressure's first raid came by the main
/// instead (4:40) and the escort that had waited for Tank 2 walked into it.
pub(in crate::ai_core::decision) fn note_natural_route(
    observation: &AiObservation,
    memory: &mut AiDecisionMemory,
    map_analysis: Option<&AiMapAnalysis>,
) {
    if super::off("e2route") || memory.jeff_v1_1.natural_on_route.is_some() {
        return;
    }
    let ts = observation.map.tile_size.max(1) as f32;
    let home = crate::ai_core::decision::geometry::tile_center(
        observation.own_start_tile,
        observation.map.tile_size,
    );
    let Some(natural) = observation
        .owned
        .iter()
        .filter(|unit| unit.kind == EntityKind::ResourceDepot && unit.is_complete && unit.hp > 0)
        .filter(|unit| dist2(unit.x, unit.y, home.0, home.1) > (6.0 * ts) * (6.0 * ts))
        .min_by(|a, b| {
            dist2(a.x, a.y, home.0, home.1)
                .total_cmp(&dist2(b.x, b.y, home.0, home.1))
                .then(a.id.cmp(&b.id))
        })
    else {
        return;
    };
    let Some(route) = map_analysis.and_then(|analysis| analysis.base_route_tiles(observation.player_id))
    else {
        return;
    };
    let reach = super::param("e2rt", 16.0) * ts;
    let nearest = route
        .iter()
        .map(|step| dist2((step.x as f32 + 0.5) * ts, (step.y as f32 + 0.5) * ts, natural.x, natural.y))
        .reduce(f32::min);
    memory.jeff_v1_1.natural_route_tiles = nearest.map(|d2| (d2.sqrt() / ts).min(999.0) as u16);
    memory.jeff_v1_1.natural_on_route = Some(nearest.is_some_and(|d2| d2 <= reach * reach));
}

/// `escnest` (testing): enemy infantry seen within `ennt` tiles (default 14) of the site in the
/// last 30 s, at least `enni` of them (default 6), makes base 3's escort the `ennk` (default 3)
/// free Tanks nearest the site and no Riflemen. A parked Tank reaches 14 tiles, a Machine Gunner 6:
/// on Schone Tage against Rush AI (player 2, opening B) 18 Machine Gunners stood 7 tiles off the
/// north site, and the 12-Rifleman escort lost 10 there at 6:15 while 4 Tanks were free.
pub(in crate::ai_core::decision) fn nest_escort(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    site: (f32, f32),
) -> Option<BTreeSet<u32>> {
    if super::off("escnest") {
        return None;
    }
    let ts = observation.map.tile_size as f32;
    let reach = super::param("ennt", 14.0) * ts;
    let infantry = |kind: EntityKind| {
        matches!(kind, EntityKind::Rifleman | EntityKind::MachineGunner | EntityKind::Panzerfaust)
    };
    let near = |at: (f32, f32)| dist2(at.0, at.1, site.0, site.1) <= reach * reach;
    let seen: BTreeSet<u32> = observation
        .visible_enemies
        .iter()
        .filter(|enemy| enemy.hp > 0 && infantry(enemy.kind) && near((enemy.x, enemy.y)))
        .map(|enemy| enemy.id)
        .collect();
    let tick = observation.tick;
    let remembered = memory
        .jeff_v1_1
        .push
        .remembered()
        .filter(|(id, kind, _, at, when)| {
            !seen.contains(id)
                && infantry(*kind)
                && tick.saturating_sub(*when) <= config::TICK_HZ * 30
                && near(*at)
        })
        .count();
    if seen.len() + remembered < super::param("enni", 6.0) as usize {
        return None;
    }
    let reserved = memory.squad_reserved();
    let mut tanks: Vec<&AiEntitySummary> = observation
        .owned
        .iter()
        .filter(|unit| unit.kind == EntityKind::Tank && unit.is_complete && unit.hp > 0)
        .filter(|unit| {
            Some(unit.id) != memory.home_defensive_tank
                && !memory.containment.active_tanks.contains(&unit.id)
                && !memory.containment.opening_tanks.contains(&unit.id)
                && !memory.rush_reserved(unit.id)
                && !reserved.contains(&unit.id)
                && !memory.jeff_v1_1.home_guard.holds(unit.id)
        })
        .collect();
    let wanted = super::param("ennk", 3.0).max(1.0) as usize;
    if tanks.len() < wanted {
        return None;
    }
    tanks.sort_by(|a, b| {
        dist2(a.x, a.y, site.0, site.1)
            .total_cmp(&dist2(b.x, b.y, site.0, site.1))
            .then(a.id.cmp(&b.id))
    });
    Some(tanks.into_iter().take(wanted).map(|unit| unit.id).collect())
}

/// Trace only: free Tanks and Riflemen for the escort, and what holds the rest of the Riflemen
/// (n natural, c containment, e expansion security, r squads/rush, g home guard).
pub(in crate::ai_core::decision) fn escort_debug(observation: &AiObservation, memory: &AiDecisionMemory) -> String {
    let reserved = memory.squad_reserved();
    let (mut t, mut r, mut n, mut c, mut e, mut q, mut g) = (0, 0, 0, 0, 0, 0, 0);
    for unit in observation.owned.iter().filter(|unit| unit.is_complete && unit.hp > 0) {
        let tank = unit.kind == EntityKind::Tank;
        if !tank && unit.kind != EntityKind::Rifleman {
            continue;
        }
        if Some(unit.id) == memory.home_defensive_tank || memory.containment.active_tanks.contains(&unit.id)
            || memory.containment.opening_tanks.contains(&unit.id) || memory.containment.active_riflemen.contains(&unit.id)
        {
            c += usize::from(!tank);
            continue;
        }
        if memory.expansion_security.riflemen.contains(&unit.id) {
            e += 1;
            continue;
        }
        if memory.rush_reserved(unit.id) || reserved.contains(&unit.id) {
            q += usize::from(!tank);
            continue;
        }
        if memory.jeff_v1_1.home_guard.holds(unit.id) {
            g += 1;
            continue;
        }
        if tank {
            t += 1;
        } else if memory.jeff_v1_1.natural.holds(unit.id) {
            n += 1;
        } else {
            r += 1;
        }
    }
    format!("t{t}r{r}n{n}c{c}e{e}q{q}g{g}")
}

/// The escort that would take a base at `site`: the two Tanks nearest it that no push and not the
/// home Tank holds or, short of them, the nearest free Riflemen and guns.
pub(in crate::ai_core::decision) fn escort(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    site: (f32, f32),
) -> Option<BTreeSet<u32>> {
    let reserved = memory.squad_reserved();
    let free = |unit: &&AiEntitySummary| {
        unit.is_complete
            && unit.hp > 0
            && Some(unit.id) != memory.home_defensive_tank
            && !memory.containment.active_tanks.contains(&unit.id)
            && !memory.containment.opening_tanks.contains(&unit.id)
            && !memory.containment.active_riflemen.contains(&unit.id)
            && !memory.expansion_security.riflemen.contains(&unit.id)
            && !memory.rush_reserved(unit.id)
            && !reserved.contains(&unit.id)
            && !memory.jeff_v1_1.home_guard.holds(unit.id)
    };
    let nearest = |kind: EntityKind, count: usize| {
        let mut units: Vec<&AiEntitySummary> = observation
            .owned
            .iter()
            .filter(|unit| unit.kind == kind)
            .filter(free)
            .collect();
        units.sort_by(|a, b| {
            dist2(a.x, a.y, site.0, site.1)
                .total_cmp(&dist2(b.x, b.y, site.0, site.1))
                .then(a.id.cmp(&b.id))
        });
        (units.len() >= count).then(|| {
            units
                .into_iter()
                .take(count)
                .map(|unit| unit.id)
                .collect::<Vec<_>>()
        })
    };
    // The Rifleman opening (`riflenat`) takes its later bases with a Tank and
    // `third_base_rifles` Riflemen, none of them the natural's holders.
    if memory.profile_id().is_some_and(super::rifle_opening) {
        // `escort2`: until `e2max` seconds (default 360) the escort does not leave before there is a
        // second Tank to hold the natural. Under Meth at 150 Oil / 30 s (main 3b11c9a4a) Pressure
        // AI's first wave reached The River's natural at 4:31 instead of 4:50, while V1.1's only
        // Tank was walking to base 3 and the second was still in production: the natural fell at
        // 4:54-5:00 in 8 of 10 games (none before).
        // It costs base 3's Depot 23 s against Eco AI (4:58 -> 5:22 on Classic). Sending the
        // Riflemen on time and the second Tank after them lost on Schone Tage against Pressure AI.
        // `e2hp` (testing): with `e2route`, a lone Tank below `e2hpmin` (0.9) of full health still
        // waits for the second. On Chokes vs Pressure AI (new beta, 4 of 6 combined-build losses) the
        // first Tank, worn to 55-77% by the opening raid, walked to the third site alone at ~4:40 and
        // died there at 5:10-5:45 to the first Pressure Tank, then the second met the wave alone.
        let tanks: Vec<&AiEntitySummary> = observation
            .owned
            .iter()
            .filter(|unit| unit.kind == EntityKind::Tank && unit.is_complete && unit.hp > 0)
            .collect();
        let tank_hp = rts_rules::defs::unit_def(EntityKind::Tank).map_or(292, |def| def.stats.hp);
        let worn_alone = !super::off("e2hp")
            && tanks.len() == 1
            && (tanks[0].hp as f32) < super::param("e2hpmin", 0.9) * tank_hp as f32;
        if !super::off("escort2")
            && (super::off("e2route")
                || memory.jeff_v1_1.natural_on_route != Some(false)
                || worn_alone)
            && observation.tick < escort_two_until()
            && tanks.len() < 2
        {
            return None;
        }
        // `e2new`: the escort takes the newest free Tank, fresh from the Factory, and the older one
        // stays where it holds. Nearest the site, the Tank holding The River's natural left at
        // 4:23 as the second came out of the main, which reached the natural at 4:45; the wave
        // came at 4:31.
        // `e2rnew` (testing): with `e2route`, the nearest Tank goes where the natural stands off the
        // way in, since no Tank there holds the enemy's first stop. On Crossroads (player 2) and
        // the 3 Player Map the newest Tank left from the main at ~4:40-5:00 instead. Only within
        // `escort2`'s window: past it the later bases' escorts keep `e2new` (swapping Tanks there at
        // 6:56 and 9:00 lost two Chokes games).
        let newest = !super::off("e2new")
            && (super::off("e2rnew")
                || memory.jeff_v1_1.natural_on_route != Some(false)
                || observation.tick >= escort_two_until());
        let tank = if !newest {
            nearest(EntityKind::Tank, 1)?
        } else {
            vec![observation
                .owned
                .iter()
                .filter(|unit| unit.kind == EntityKind::Tank)
                .filter(free)
                .map(|unit| unit.id)
                .max()?]
        };
        let mut riflemen: Vec<&AiEntitySummary> = observation
            .owned
            .iter()
            .filter(|unit| unit.kind == EntityKind::Rifleman)
            .filter(free)
            .filter(|unit| !memory.jeff_v1_1.natural.holds(unit.id))
            .collect();
        let wanted = super::third_base_rifles();
        // `escmin` (testing): past `escort2`'s window the escort leaves with `escmin` (default 8)
        // free Riflemen instead of waiting for all of them. On Schone Tage against Rush AI (player 2,
        // opening B, 5 of 5 games without a win) 10 were free from 7:00 on, the natural's holders,
        // the push and expansion security keeping the rest, and base 3 waited all game while Rush
        // took four bases.
        let need = if !super::off("escmin") && observation.tick >= escort_two_until() {
            (super::param("escmin", 8.0).max(1.0) as usize).min(wanted)
        } else {
            wanted
        };
        if riflemen.len() < need {
            // `lateesc` (testing, off): from `lesct` seconds (default 600) a later base short of
            // free Riflemen leaves with `ESCORT_TANKS` free Tanks and the Riflemen there are. Late on
            // Jeff trains few Riflemen: on Schone Tage against Eco AI (s80 p2) base 3 fell at 6:00 and
            // no base followed, the gate waiting on 2-5 free Riflemen of 12 with 5-6 Tanks free
            // from 10:00 to the cap while the extractors ran down 25 -> 0. The same wait stood 2+
            // minutes after 10:00 in 16 of 49 games not won (10 of 19 draws) and 57 of 671 won.
            // `lsesc` (testing): the same escort once Jeff's fields are shrinking instead of by the
            // clock: three bases down and the fields under `lsfrac` (0.8) of their peak. Late in
            // fresh-seed games a base was due with 5-6 free Tanks and 8-10 free Riflemen of the 12
            // the escort waited for (Schone Tage vs Eco AI, 12:00-14:00).
            let late_clock = !super::off("lateesc")
                && observation.tick
                    >= (super::param("lesct", 600.0) * config::TICK_HZ as f32) as u32;
            let complete_depots = observation
                .owned
                .iter()
                .filter(|unit| {
                    unit.kind == EntityKind::ResourceDepot && unit.is_complete && unit.hp > 0
                })
                .count();
            let late_fields = !super::off("lsesc")
                && complete_depots >= 3
                && memory
                    .jeff_v1_1
                    .field_gate
                    .declining(super::param("lsfrac", 0.8));
            if late_clock || late_fields {
                let tanks = nearest(EntityKind::Tank, ESCORT_TANKS)?;
                return Some(
                    tanks
                        .into_iter()
                        .chain(riflemen.into_iter().map(|unit| unit.id))
                        .collect(),
                );
            }
            return None;
        }
        riflemen.sort_by(|a, b| {
            dist2(a.x, a.y, site.0, site.1)
                .total_cmp(&dist2(b.x, b.y, site.0, site.1))
                .then(a.id.cmp(&b.id))
        });
        return Some(
            tank.into_iter()
                .chain(riflemen.into_iter().take(wanted).map(|unit| unit.id))
                .collect(),
        );
    }
    if let Some(tanks) = nearest(EntityKind::Tank, ESCORT_TANKS) {
        return Some(tanks.into_iter().collect());
    }
    // Under `mghome` the guns stay home and Riflemen take their places.
    if !super::off("mghome") {
        return nearest(EntityKind::Rifleman, ESCORT_RIFLES + ESCORT_GUNS)
            .map(|rifles| rifles.into_iter().collect());
    }
    let rifles = nearest(EntityKind::Rifleman, ESCORT_RIFLES)?;
    let guns = nearest(EntityKind::MachineGunner, ESCORT_GUNS)?;
    Some(rifles.into_iter().chain(guns).collect())
}

/// `esctank`: an escort Riflemen this close to its post has arrived.
const ESCORT_RIFLES_ARRIVED_TILES: f32 = 4.0;
/// `esctank`: the escort Tanks stand this far in front of the site, behind the Riflemen's first rank.
const ESCORT_TANK_POST_TILES: f32 = 2.0;
const ESCORT_TANK_SPACING_TILES: f32 = 2.0;

/// `esctank` (testing): the escort's Tanks walk with its Riflemen and stand behind their line.
///
/// The escort's posts go by unit id, so the Tank (the newest id) took the last post: alone in a third
/// rank 9 tiles in front of the site, 2 tiles ahead of 12 Riflemen. Faster than them, it got there
/// first and stood there alone. Against Pressure AI the base-3 Tank met its Panzerfausts there, unseen
/// until 5 tiles: on Wald des Todes as player 1 (opening B, 5 of 5 games lost in the combined build)
/// five rockets in 1.2 s killed it at 4:41, and on Chokes (new beta) two rockets from four
/// Panzerfausts on its way at 4:27 left it to die alone to Pressure's first Tank. Games against
/// Pressure AI with five or more rocket hits on Tanks before 7:00 scored 0.82 (28 of 240), the rest
/// 0.95-0.97.
///
/// While fewer than half the escort's Riflemen stand at their posts, its Tanks go to the Riflemen's
/// centre; then to `ESCORT_TANK_POST_TILES` in front of the site, `ESCORT_TANK_SPACING_TILES` apart.
/// A standing Tank reaches 14 tiles, so from there it still covers the line.
/// `escarmor` (testing): enemy Tanks are this close to the new base, so its escort Tanks stand
/// in the Rifle line instead of behind it. Eco Chokes s84 p1 and Classic s80 p1: Eco's Tank push
/// reached the third with Jeff's Tanks parked at the Depot; the line died first, then the Tanks.
pub(in crate::ai_core::decision) fn enemy_armor_near(observation: &AiObservation, site: (f32, f32)) -> bool {
    if super::off("escarmor") {
        return false;
    }
    let reach = super::param("eat", 20.0) * observation.map.tile_size as f32;
    observation.visible_enemies.iter().any(|enemy| {
        enemy.kind == EntityKind::Tank && enemy.hp > 0 && dist2(enemy.x, enemy.y, site.0, site.1) <= reach * reach
    })
}

pub(in crate::ai_core::decision) fn tank_behind_rifles(
    observation: &AiObservation,
    map_analysis: Option<&AiMapAnalysis>,
    site: (f32, f32),
    enemy: (f32, f32),
    posts: &mut [(u32, (f32, f32))],
) {
    let ts = observation.map.tile_size as f32;
    let unit = |id: u32| {
        observation
            .owned
            .iter()
            .find(|unit| unit.id == id && unit.hp > 0)
    };
    let is_tank = |id: u32| unit(id).is_some_and(|unit| unit.kind == EntityKind::Tank);
    let rifles: Vec<(&AiEntitySummary, (f32, f32))> = posts
        .iter()
        .filter(|(id, _)| !is_tank(*id))
        .filter_map(|(id, slot)| unit(*id).map(|unit| (unit, *slot)))
        .collect();
    let tanks = posts.iter().filter(|(id, _)| is_tank(*id)).count();
    if rifles.is_empty() || tanks == 0 {
        return;
    }
    let arrived = rifles
        .iter()
        .filter(|(unit, slot)| {
            dist2(unit.x, unit.y, slot.0, slot.1) <= squared(ESCORT_RIFLES_ARRIVED_TILES * ts)
        })
        .count();
    let follow = arrived * 2 < rifles.len();
    let count = rifles.len() as f32;
    let centre = (
        rifles.iter().map(|(unit, _)| unit.x).sum::<f32>() / count,
        rifles.iter().map(|(unit, _)| unit.y).sum::<f32>() / count,
    );
    let direction = normalized_direction(site, enemy).unwrap_or((0.0, 1.0));
    let across = (-direction.1, direction.0);
    let mut index = 0usize;
    for (id, slot) in posts.iter_mut() {
        if !is_tank(*id) {
            continue;
        }
        let side = (index as f32 - (tanks as f32 - 1.0) * 0.5) * ESCORT_TANK_SPACING_TILES;
        index += 1;
        if follow {
            *slot = clamp_to_map(
                (centre.0 + across.0 * side * ts, centre.1 + across.1 * side * ts),
                observation.map,
            );
            continue;
        }
        // `escwalk` (testing): the Tanks only walk with the Riflemen; once half of them are at
        // their posts the Tanks take their own posts in the line instead of standing behind it.
        // Without esctank, 3 Player Map (player 2) and Crossroads (player 2) vs Pressure AI won 8 of
        // the 9 games the default lost there, while Chokes lost 4.
        if !super::off("escwalk") {
            continue;
        }
        let mut ahead = ESCORT_TANK_POST_TILES;
        let mut post = site;
        while ahead >= 0.0 {
            let point = clamp_to_map(
                (
                    site.0 + (direction.0 * ahead + across.0 * side) * ts,
                    site.1 + (direction.1 * ahead + across.1 * side) * ts,
                ),
                observation.map,
            );
            if defense::defensive_position_is_open(observation, map_analysis, point.0, point.1) {
                post = point;
                break;
            }
            ahead -= 1.0;
        }
        *slot = post;
    }
}

/// One post per escort member, in a line in front of the site, pulled back toward the site until
/// the ground is open.
pub(in crate::ai_core::decision) fn escort_posts(
    observation: &AiObservation,
    map_analysis: Option<&AiMapAnalysis>,
    site: (f32, f32),
    enemy: (f32, f32),
    count: usize,
) -> Vec<(f32, f32)> {
    let ts = observation.map.tile_size as f32;
    let direction = normalized_direction(site, enemy).unwrap_or((0.0, 1.0));
    let across = (-direction.1, direction.0);
    // Ranks of `ESCORT_RANK_WIDTH`, later ones further out: the Rifleman opening's escort of 17
    // stood in one line 30 tiles wide.
    (0..count)
        .map(|index| {
            let (rank, slot) = (index / ESCORT_RANK_WIDTH, index % ESCORT_RANK_WIDTH);
            let width = (count - rank * ESCORT_RANK_WIDTH).min(ESCORT_RANK_WIDTH);
            let side = (slot as f32 - (width as f32 - 1.0) * 0.5) * ESCORT_SPACING_TILES;
            let mut ahead = ESCORT_POST_TILES + rank as f32 * ESCORT_RANK_TILES;
            while ahead >= 2.0 {
                let point = clamp_to_map(
                    (
                        site.0 + (direction.0 * ahead + across.0 * side) * ts,
                        site.1 + (direction.1 * ahead + across.1 * side) * ts,
                    ),
                    observation.map,
                );
                if defense::defensive_position_is_open(observation, map_analysis, point.0, point.1)
                {
                    return point;
                }
                ahead -= 1.0;
            }
            site
        })
        .collect()
}
