use super::geometry::{building_center, dist2, normalized_direction, squared, tile_center};
use super::*;
use rts_rules::math::GameplayMath as _;

const HOME_RIFLES: usize = 4;
const PARTY_SIZE: usize = 2;
/// The opening guns ordered before the natural is due. The live Jeff holds six defensive guns; the
/// other two come with the Steel the natural's order leaves spare.
pub(super) const OPENING_GUNS: usize = 4;
const SECURE_TICKS: u32 = config::TICK_HZ * 3;
/// A guard that stops just short of its post, pressed against the natural's steel patches, never
/// reaches the arrival tolerance. Guards this close to their posts, with nothing hostile near,
/// secure the site after a longer dwell instead.
const STUCK_GUARD_TILES: f32 = 1.5;
const STUCK_GUARD_SECURE_TICKS: u32 = config::TICK_HZ * 15;
const MIN_PARTY_SEPARATION_TILES: f32 = 2.75;
const TANK_FRONT_OFFSET_TILES: f32 = 2.75;
const BUILD_START_TIMEOUT_TICKS: u32 = config::TICK_HZ * 3;
/// A healthy natural is ordered roughly 35 seconds after the reserve begins. Past this bound the
/// expansion has failed for some other reason, and holding Depot money any longer starves the
/// whole tech and production plan. A failed attempt starts a new bounded reserve.
const EXPANSION_RESERVE_LIMIT_TICKS: u32 = config::TICK_HZ * 60;
/// Dropped orders tolerated at one natural site before it is abandoned for another. A builder
/// that is shot on the way retreats and drops its order; that says little about the site.
const MAX_NATURAL_SITE_FAILURES: u8 = 2;
/// After a dropped order, wait this long before sending the builder again.
const NATURAL_RETRY_COOLDOWN_TICKS: u32 = config::TICK_HZ * 20;
/// The builder only leaves while no enemy is this close to it, the site or the base's way in.
const NATURAL_ROUTE_QUIET_TILES: f32 = 12.0;
/// The live Jeff's guards leave their posts to an enemy Tank this close to the natural site.
const GUARD_TANK_CLEAR_TILES: f32 = 16.0;
/// The live Jeff leaves a guard this close to a raid on the bases or home defense's latest contact,
/// seen within `HOME_FIGHT_TICKS`, to home defense.
const HOME_FIGHT_TILES: f32 = 16.0;
const HOME_FIGHT_TICKS: u32 = config::TICK_HZ * 2;
/// Enemies this close to the natural site hold it: it cannot be secured.
const CONTEST_TILES: f32 = 11.0;
/// Enemy Tanks or anti-tank units this close to the site make clearing it a Tank fight, which the
/// governor and the push handle instead.
const CONTEST_ARMOR_TILES: f32 = 16.0;
/// Tanks the live Jeff sends to clear enemy infantry off its natural. Small arms do a quarter of
/// their damage to armour and a Tank's coaxial gun outranges a Rifleman, so a dug-in opening rush
/// that held a natural for 5,000 ticks against Riflemen sent two at a time cannot hold it.
const NATURAL_CLEAR_TANKS: usize = 2;
/// The live Jeff's fighters this close to the natural site are its defence when enemies come.
const SITE_DEFENSE_TILES: f32 = 16.0;

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(super) struct ExpansionSecurity {
    pub(super) site: Option<(u32, u32)>,
    pub(super) riflemen: Vec<u32>,
    slots: BTreeMap<u32, usize>,
    secure_since: Option<u32>,
    /// When both guards were last found near their posts (within `STUCK_GUARD_TILES`).
    near_since: Option<u32>,
    build_attempt_tick: Option<u32>,
    build_attempt_worker: Option<u32>,
    retry_builder: Option<u32>,
    rejected_sites: BTreeSet<(u32, u32)>,
    reserve_since: Option<u32>,
    /// Dropped orders per natural site.
    site_failures: BTreeMap<(u32, u32), u8>,
    /// No natural order before this tick, after a dropped one.
    next_attempt_tick: u32,
    /// When enemies last stood on the natural site, the centre of the enemy units there, and
    /// whether enemy armour was near.
    pub(super) contested_tick: Option<u32>,
    contest_point: Option<(i32, i32)>,
    contest_armor: bool,
    /// Whether a second Depot has stood (`nmstood`).
    natural_stood: bool,
    /// The live Jeff's Tanks sent to clear the natural.
    pub(super) clearers: Vec<u32>,
    /// `natmove` (testing): since when the natural at this site has been due.
    due_since: Option<u32>,
    /// `natmove`: whether a natural was given up, so the next is searched for.
    moved: bool,
    /// Jeff's AI V1.1 (`ngwalk`): each guard's last attack-move to its post, and when.
    walk_sent: BTreeMap<u32, (u32, (i32, i32))>,
}

/// Jeff's AI V1.1 (`ngwalk`, testing, off): a guard walking to its post is sent there again only
/// after this long or once its post moved a tile. Without it the walk was re-sent every decision:
/// in 10 traced games (2026-12-04) 99% of the guards' attack-moves repeated the last one 9 ticks
/// later.
const WALK_RESEND_TICKS: u32 = config::TICK_HZ * 3;

/// `natmove` (testing): a natural due this long, still without its Depot and held by enemies seen
/// within `NATMOVE_RECENT_TICKS`, is given up for another site (`nmt` seconds in `JEFF_V11_LINE`).
/// Against Rush AI on Schone Tage V1.1 never took its natural in 9 of 10 games: five or six guns and
/// later Panzerfausts dug in on it from 2:06, while the rest of the map stood empty. 30 s, not 90: as
/// player 2 the guns reach the natural at 3:00 and stay to ~7:30; at 90 s the move came too late to
/// matter (fresh seeds s100-111 vs Rush AI: 12-9-3 at 90 s or off, 16-7-1 at 30 s).
const NATMOVE_TICKS: u32 = config::TICK_HZ * 30;
const NATMOVE_RECENT_TICKS: u32 = config::TICK_HZ * 20;
/// `natmove`: a moved natural keeps this far from the site given up.
const NATMOVE_CLEAR_TILES: f32 = 12.0;

fn natmove_ticks() -> u32 {
    crate::ai_core::profiles::jeff_v1_1_param("nmt").map_or(NATMOVE_TICKS, |seconds| {
        (seconds.max(10.0) as u32) * config::TICK_HZ
    })
}

impl ExpansionSecurity {
    pub(super) fn note_build_attempt(&mut self, tick: u32, worker: u32) {
        self.build_attempt_tick = Some(tick);
        self.build_attempt_worker = Some(worker);
        self.retry_builder = None;
    }

    /// Whether an Engineer is on its way to build the natural's Depot.
    pub(super) fn attempting(&self) -> bool {
        self.build_attempt_tick.is_some()
    }

    pub(super) fn retry_builder(&self) -> Option<u32> {
        self.retry_builder
    }

    /// One trace line of the natural's state (local debugging).
    pub(super) fn trace(&self) -> String {
        format!(
            "natural site={:?} guards={:?} secure_since={:?} near_since={:?} attempt={:?} next={} rejected={:?} failures={:?} contested={:?}",
            self.site,
            self.riflemen,
            self.secure_since,
            self.near_since,
            self.build_attempt_tick,
            self.next_attempt_tick,
            self.rejected_sites,
            self.site_failures,
            self.contested_tick
        )
    }
}

/// The first Tank is paid before the natural; subsequent gas is reserved for the Depot.
/// This deliberately does not require Depot affordability, a build intent, or a finished Tank.
/// The live Jeff's natural comes before the Factory instead (`early_natural_due`).
pub(super) fn expansion_is_next(
    observation: &AiObservation,
    facts: &AiFacts,
    profile: &AiProfile,
) -> bool {
    if !uses_current_jeffs_ai_policy(profile.id)
        || observation
            .owned
            .iter()
            .filter(|entity| entity.kind == EntityKind::ResourceDepot && entity.hp > 0)
            .count()
            >= 2
    {
        return false;
    }
    if runs_live_jeff(profile.id) {
        return early_natural_due(observation, facts, profile);
    }
    facts.complete_building_count(EntityKind::Factory) > 0
        && (facts.unit_count(EntityKind::Tank) > 0
            || observation.owned.iter().any(|unit| {
                unit.kind == EntityKind::Factory
                    && unit.production_kind == Some(EntityKind::Tank)
                    && unit.production_queue_len.unwrap_or(0) > 0
            }))
}

/// The live Jeff's natural is due once its Engineering Complex is placed and its opening guns are
/// ordered, before the Factory, the way AI 2.1 orders its natural before its tech. It could pay for
/// the Depot at about 1:43 but waited for the Factory and first Tank (2:42); a natural much past
/// 3:00 loses the economy race (on Doppelganger AI 2.1 held three bases from 3:36 against one).
/// The reserve then holds the Factory back until the Depot is ordered. A Factory or Tank already out
/// keeps the natural due. The live Jeff holds six guns; the natural waits only for the first four.
fn early_natural_due(observation: &AiObservation, facts: &AiFacts, profile: &AiProfile) -> bool {
    let guns = profile
        .defensive_machine_gunners
        .map_or(0, |policy| policy.target_count)
        .min(OPENING_GUNS);
    // Jeff's AI V1.1's Rifleman opening (`riflenat`): the natural once Methamphetamines is in and
    // `natural_rifles` Riflemen stand at home to take and hold it (under `methlate` once
    // Entrenchment is in).
    if jeff_v1_1::rifle_opening(profile.id) {
        return jeff_v1_1::opening_research_in(observation)
            && jeff_v1_1::entrenchment_started(observation)
            && jeff_v1_1::home_riflemen(observation)
                + jeff_v1_1::nat_guns::rifle_credit(observation, profile.id)
                >= jeff_v1_1::natural_rifles();
    }
    // Jeff's AI V1.1 (`fastnat`) takes its natural once Methamphetamines is under way and its four
    // opening guns are ordered, without waiting for the Engineering Complex: soupman took his at
    // 1:16-1:27 against Pressure AI, V1.1 at 2:21-2:57. Before the guns, Rush AI's first Riflemen
    // shot the main down at 2:19 with one gun out, while the natural stood.
    if is_jeff_v1_1(profile.id) && !jeff_v1_1::off("fastnat") {
        return meth_started(observation, facts)
            && guns_ordered(observation, facts, profile.id, OPENING_GUNS);
    }
    // Jeff's AI V1.1 (`ecafter`): its Engineering Complex follows the Factory, so it makes nothing
    // due. Dominating the early fights takes the natural with the opening guns; otherwise the
    // natural follows the Factory's first Scout Car.
    match facts.v1_1_opening {
        Some(OpeningOrder::NaturalFirst) => {
            return facts.building_count(EntityKind::Factory) > 0
                || facts.unit_count(EntityKind::Tank) > 0
                || guns_ordered(observation, facts, profile.id, guns);
        }
        Some(OpeningOrder::FactoryFirst) => {
            return facts.unit_count(EntityKind::Tank) > 0
                || facts.v1_1_car_ordered
                || first_scout_car_ordered(observation, facts)
                || factory_up_and_both_banked(observation, facts);
        }
        Some(OpeningOrder::Undecided) => return false,
        None => {}
    }
    if facts.building_count(EntityKind::Factory) > 0 || facts.unit_count(EntityKind::Tank) > 0 {
        return true;
    }
    facts.building_count(EntityKind::EngineeringComplex) > 0
        && guns_ordered(observation, facts, profile.id, guns)
}

/// Whether Methamphetamines is researched or being researched.
fn meth_started(observation: &AiObservation, facts: &AiFacts) -> bool {
    facts
        .completed_upgrades()
        .contains(&UpgradeKind::Methamphetamines)
        || observation.owned.iter().any(|unit| {
            unit.research
                .is_some_and(|(upgrade, _)| upgrade == UpgradeKind::Methamphetamines)
        })
}

/// Whether a Scout Car is out or in training.
pub(super) fn first_scout_car_ordered(observation: &AiObservation, facts: &AiFacts) -> bool {
    facts.unit_count(EntityKind::ScoutCar) > 0
        || observation.owned.iter().any(|unit| {
            unit.kind == EntityKind::Factory
                && unit.production_kind == Some(EntityKind::ScoutCar)
                && unit.production_queue_len.unwrap_or(0) > 0
        })
}

/// A finished Factory with both the natural's Depot and a Scout Car paid for in the bank: the
/// natural no longer waits for a car that is not coming.
fn factory_up_and_both_banked(observation: &AiObservation, facts: &AiFacts) -> bool {
    let (depot_steel, depot_oil) = rts_rules::economy::cost(EntityKind::ResourceDepot);
    let (car_steel, car_oil) = rts_rules::economy::cost(EntityKind::ScoutCar);
    facts.complete_building_count(EntityKind::Factory) > 0
        && observation.economy.steel >= depot_steel + car_steel
        && observation.economy.oil >= depot_oil + car_oil
}

/// The guns out or in training, and how many of them are queued. Under Jeff's AI V1.1's `nomg`
/// two Riflemen past the opening's (`NOMG_RIFLE_BASE`) count as one gun.
pub(super) fn guns_out(
    observation: &AiObservation,
    facts: &AiFacts,
    no_guns: bool,
) -> (usize, usize) {
    let kind = if no_guns {
        EntityKind::Rifleman
    } else {
        EntityKind::MachineGunner
    };
    let queued: usize = observation
        .owned
        .iter()
        .filter(|unit| unit.kind == EntityKind::Barracks && unit.production_kind == Some(kind))
        .map(|unit| unit.production_queue_len.unwrap_or(0))
        .sum();
    let out = facts.unit_count(kind) + queued;
    if no_guns {
        (
            out.saturating_sub(jeff_v1_1::NOMG_RIFLE_BASE) / jeff_v1_1::RIFLES_PER_GUN,
            queued.div_ceil(jeff_v1_1::RIFLES_PER_GUN),
        )
    } else {
        (out, queued)
    }
}

/// `opening_guns_ordered`, counting the Riflemen that stand in for guns under `nomg`.
pub(super) fn guns_ordered(
    observation: &AiObservation,
    facts: &AiFacts,
    profile_id: &str,
    guns: usize,
) -> bool {
    guns_out(observation, facts, jeff_v1_1::no_guns(profile_id)).0 >= guns
}

/// Whether `guns` Machine Gunners are out or in training.
pub(super) fn opening_guns_ordered(
    observation: &AiObservation,
    facts: &AiFacts,
    guns: usize,
) -> bool {
    let queued: usize = observation
        .owned
        .iter()
        .filter(|unit| {
            unit.kind == EntityKind::Barracks
                && unit.production_kind == Some(EntityKind::MachineGunner)
        })
        .map(|unit| unit.production_queue_len.unwrap_or(0))
        .sum();
    facts.unit_count(EntityKind::MachineGunner) + queued >= guns
}

/// Whether Jeff may send the builder to the secured natural now: the site is secured, no order
/// for it is out, the retry cooldown has passed, the Depot's full cost is banked, and nothing
/// hostile is near the builder, the base's way in or, with `watch_site`, the site. Without this
/// the order goes out, the builder walks through a raid or the Oil is spent on a Tank on the way,
/// and it is dropped. The live Jeff leaves the site itself to `site_held`.
pub(super) fn natural_attempt_ready(
    observation: &AiObservation,
    analysis: Option<&AiMapAnalysis>,
    memory: &AiDecisionMemory,
    secured: bool,
    watch_site: bool,
) -> bool {
    let (steel, oil) = rts_rules::economy::cost(EntityKind::ResourceDepot);
    let banked = observation.economy.steel >= steel && observation.economy.oil >= oil;
    natural_attempt_ready_funded(observation, analysis, memory, secured, watch_site, banked)
}

/// `natural_attempt_ready` with the money question answered by the caller: the live Jeff's spend
/// plan asks whether the Depot is paid for by the time the builder can arrive.
pub(super) fn natural_attempt_ready_funded(
    observation: &AiObservation,
    analysis: Option<&AiMapAnalysis>,
    memory: &AiDecisionMemory,
    secured: bool,
    watch_site: bool,
    funded: bool,
) -> bool {
    let security = &memory.expansion_security;
    let Some(site) = security.site else {
        return false;
    };
    secured
        && !depot_order_pending(observation, site)
        && observation.tick >= security.next_attempt_tick
        && funded
        && (natural_route_quiet(observation, analysis, site, watch_site)
            // `natguns`: the gun line on its posts covers the natural's way in.
            || memory
                .profile_id()
                .is_some_and(|profile| jeff_v1_1::nat_guns::covering(memory, observation, profile)))
        && !natural_watched(observation, memory, site)
}

/// `natwait` (testing): enemy fighters worth this much, seen this close to the natural within the
/// last `NATWAIT_TICKS`, hold its Depot order back. With `pairbuy` the natural went down at 2:13-2:27
/// against Rush AI and its guns killed it within a minute on Schone Tage and The River (Depots lost
/// 0.30 -> 1.70 a game there), after which Rush expanded unopposed.
const NATWAIT_VALUE: u32 = 300;
const NATWAIT_TILES: f32 = 25.0;
const NATWAIT_TICKS: u32 = config::TICK_HZ * 45;

fn natural_watched(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    site: (u32, u32),
) -> bool {
    if !memory.profile_id().is_some_and(is_jeff_v1_1) || jeff_v1_1::off("natwait") {
        return false;
    }
    let Some(center) = building_center(site, EntityKind::ResourceDepot, observation.map.tile_size)
    else {
        return false;
    };
    jeff_v1_1::push::value_seen_near(
        memory,
        center,
        NATWAIT_TILES * observation.map.tile_size as f32,
        observation.tick.saturating_sub(NATWAIT_TICKS),
    ) >= NATWAIT_VALUE
}

/// Ticks until the guards could have secured the natural: the slowest one's walk to its post plus
/// the dwell. None without a full party.
pub(super) fn secure_wait_ticks(
    observation: &AiObservation,
    analysis: Option<&AiMapAnalysis>,
    memory: &AiDecisionMemory,
) -> Option<u32> {
    let guards = &memory.expansion_security.riflemen;
    let posts = positions(
        observation,
        analysis,
        &memory.expansion_security,
        jeff_v1_1::natural::forward(memory),
    );
    if guards.len() < PARTY_SIZE || posts.len() < guards.len() {
        return None;
    }
    let speed = config::unit_stats(EntityKind::Rifleman).map_or(1.6, |stats| stats.speed);
    guards
        .iter()
        .zip(&posts)
        .map(|(id, post)| {
            observation
                .owned
                .iter()
                .find(|unit| unit.id == *id)
                .map(|unit| {
                    (dist2(unit.x, unit.y, post.0, post.1).det_sqrt() / speed).ceil() as u32
                })
        })
        .collect::<Option<Vec<_>>>()
        .map(|walks| walks.into_iter().max().unwrap_or(0) + SECURE_TICKS)
}

/// Whether a natural Depot order is out and not yet placed. Its cost must stay banked until the
/// foundation goes down, because the simulation only charges it then.
pub(super) fn natural_order_pending(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
) -> bool {
    memory
        .expansion_security
        .site
        .is_some_and(|site| depot_order_pending(observation, site))
}

fn natural_route_quiet(
    observation: &AiObservation,
    analysis: Option<&AiMapAnalysis>,
    site: (u32, u32),
    watch_site: bool,
) -> bool {
    if defense::local_defense_contact(observation).is_some() {
        return false;
    }
    let ts = observation.map.tile_size as f32;
    let mut watch: Vec<(f32, f32)> = observation
        .owned
        .iter()
        .filter(|unit| unit.kind == EntityKind::Worker && unit.hp > 0)
        .map(|unit| (unit.x, unit.y))
        .collect();
    if watch_site {
        watch.extend(building_center(
            site,
            EntityKind::ResourceDepot,
            observation.map.tile_size,
        ));
    }
    watch.extend(analysis.and_then(|analysis| analysis.base_route_entry(observation.player_id)));
    let radius2 = squared(NATURAL_ROUTE_QUIET_TILES * ts);
    !observation
        .visible_enemies
        .iter()
        .filter(|enemy| enemy.hp > 0 && enemy.kind.is_unit() && enemy.kind != EntityKind::Worker)
        .any(|enemy| {
            watch
                .iter()
                .any(|point| dist2(enemy.x, enemy.y, point.0, point.1) <= radius2)
        })
}

/// Whether Jeff should still bank Depot resources and defer tech for the natural. The reserve is
/// bounded per expansion cycle; it restarts only after a second Depot exists and is later lost.
pub(super) fn reserve_expansion(
    observation: &AiObservation,
    facts: &AiFacts,
    profile: &AiProfile,
    memory: &mut AiDecisionMemory,
) -> bool {
    if !expansion_is_next(observation, facts, profile) {
        memory.expansion_security.reserve_since = None;
        return false;
    }
    if memory.expansion_security.site.is_none() {
        return false;
    }
    // The live Jeff banks no Depot money while enemies stand on the site: the Depot cannot go up
    // then, and the Oil buys the Tanks that clear it. A fresh bounded reserve starts once it is
    // clear; a 5,000-tick hold used up the old one, and Tanks then took the Depot's Oil three times.
    if runs_live_jeff(profile.id)
        && memory.expansion_security.contested_tick == Some(observation.tick)
    {
        memory.expansion_security.reserve_since = None;
        return false;
    }
    let since = *memory
        .expansion_security
        .reserve_since
        .get_or_insert(observation.tick);
    observation.tick.saturating_sub(since) < EXPANSION_RESERVE_LIMIT_TICKS
        || jeff_v1_1::rebuild_reserve(profile.id, observation.tick)
}

pub(super) fn predicts_natural_from_opening(observation: &AiObservation) -> bool {
    observation.map.width == 166
        && observation.map.height == 166
        && matches!(observation.own_start_tile, (157, 47) | (8, 47))
}

pub(super) fn prepare<F: FnMut(EntityKind, u32, u32) -> bool>(
    observation: &AiObservation,
    facts: &AiFacts,
    profile: &AiProfile,
    memory: &mut AiDecisionMemory,
    analysis: Option<&AiMapAnalysis>,
    placeable: &mut F,
) {
    if !uses_current_jeffs_ai_policy(profile.id) {
        return;
    }
    let active_depot_count = observation
        .owned
        .iter()
        .filter(|entity| entity.kind == EntityKind::ResourceDepot && entity.hp > 0)
        .count();
    // Once the attempted Depot appears in the authoritative observation, the build order
    // succeeded. Do not retain its timeout: if that Depot is destroyed later, stale attempt
    // state must not reject the proven site or retry the old builder immediately.
    if active_depot_count >= 2 {
        memory.expansion_security.natural_stood = true;
        memory.expansion_security.build_attempt_tick = None;
        memory.expansion_security.build_attempt_worker = None;
        memory.expansion_security.retry_builder = None;
    }
    // A builder still walking to a distant site keeps its pending intent; only an order the
    // simulation dropped (rejected footprint, stuck or killed builder) abandons the site.
    let timed_out_site = memory
        .expansion_security
        .build_attempt_tick
        .is_some_and(|tick| {
            active_depot_count < 2
                && observation.tick.saturating_sub(tick) >= BUILD_START_TIMEOUT_TICKS
                && !memory
                    .expansion_security
                    .site
                    .is_some_and(|site| depot_order_pending(observation, site))
        });
    if timed_out_site {
        let security = &mut memory.expansion_security;
        // A dropped order usually means the builder was shot on the way or the Oil went
        // elsewhere, not that the site is bad: keep the site for a second try after a pause, and
        // start a fresh bounded reserve so the next attempt has its cost banked.
        let failures = security.site.map_or(MAX_NATURAL_SITE_FAILURES, |site| {
            let failures = security.site_failures.entry(site).or_insert(0);
            *failures = failures.saturating_add(1);
            *failures
        });
        security.next_attempt_tick = observation
            .tick
            .saturating_add(NATURAL_RETRY_COOLDOWN_TICKS);
        security.reserve_since = None;
        security.build_attempt_tick = None;
        security.secure_since = None;
        security.near_since = None;
        security.retry_builder = security.build_attempt_worker.take();
        if failures >= MAX_NATURAL_SITE_FAILURES {
            if let Some(site) = security.site {
                security.rejected_sites.insert(site);
            }
            security.site = None;
            security.riflemen.clear();
            security.slots.clear();
        }
    }
    let security_wait_complete = memory
        .expansion_security
        .secure_since
        .is_some_and(|since| observation.tick.saturating_sub(since) >= SECURE_TICKS);
    // While the natural's own order is out, the builder on the footprint can make the site read as
    // unplaceable; resetting then would forget the attempt, so a dropped order was never retried.
    let site_became_blocked = memory.expansion_security.site.is_some_and(|site| {
        facts.building_count(EntityKind::ResourceDepot) < 2
            && !depot_order_pending(observation, site)
            && (site_blocked_by_owned_building(observation, site)
                || (security_wait_complete
                    && !placeable(EntityKind::ResourceDepot, site.0, site.1)
                    && !jeff_v1_1::natural::own_units_on_site(profile.id, observation, site)))
    });
    if site_became_blocked {
        let security = &mut memory.expansion_security;
        security.site = None;
        security.riflemen.clear();
        security.slots.clear();
        security.secure_since = None;
        security.near_since = None;
        security.build_attempt_tick = None;
        security.build_attempt_worker = None;
        security.retry_builder = None;
    }
    // `nmschone` (testing): `natmove` only on Schone Tage, where the side-2 natural is camped by Rush
    // AI's guns from 3:00 and a south base stands free; on The River vs Rush moving the natural at
    // 2:14 lost 4 of 18 games it had won (natguns and ngfall defend the natural there).
    // `nmstood` (testing): only a natural that never stood moves. On Schone Tage as player 1 vs Rush
    // AI (s80, s81, s89) the natural stood at 2:36 and fell at 3:46-4:06 to the guns camped on it; the
    // move sent the builder to the far south and middle bases, none of which stood, and the natural
    // Tank clear, which follows only the current site, never went back: Jeff stayed on one base to
    // 8:00 in 2 of the 3 games, where without `natmove` the old site stood again by 8:00.
    if is_jeff_v1_1(profile.id)
        && !jeff_v1_1::off("natmove")
        && (jeff_v1_1::off("nmstood") || !memory.expansion_security.natural_stood)
        && (jeff_v1_1::off("nmschone") || jeff_v1_1::south_route::way(profile.id, observation).is_some())
    {
        let due = expansion_is_next(observation, facts, profile)
            && facts.building_count(EntityKind::ResourceDepot) < 2;
        let security = &mut memory.expansion_security;
        if !due {
            security.due_since = None;
        } else if let Some(site) = security.site {
            let since = *security.due_since.get_or_insert(observation.tick);
            let held_lately = security
                .contested_tick
                .is_some_and(|tick| observation.tick.saturating_sub(tick) <= NATMOVE_RECENT_TICKS);
            if observation.tick.saturating_sub(since) >= natmove_ticks()
                && held_lately
                && !depot_order_pending(observation, site)
                && security.build_attempt_tick.is_none()
            {
                security.rejected_sites.insert(site);
                security.site = None;
                security.riflemen.clear();
                security.slots.clear();
                security.secure_since = None;
                security.near_since = None;
                security.contested_tick = None;
                security.contest_point = None;
                security.contest_armor = false;
                security.reserve_since = None;
                security.due_since = None;
                security.moved = true;
            }
        }
    }
    if memory.expansion_security.site.is_none()
        && ((uses_current_jeffs_ai_policy(profile.id)
            && predicts_natural_from_opening(observation))
            || expansion_is_next(observation, facts, profile))
        && facts.building_count(EntityKind::ResourceDepot) < 2
    {
        if let Some(policy) = profile.expansion {
            let rejected_sites = &memory.expansion_security.rejected_sites;
            memory.expansion_security.site = if memory.expansion_security.moved {
                // `natmove`: the hand-placed naturals (The River, Schone Tage, `depot4`) never fall
                // back to a search, so a moved natural searches the map, clear of the old site.
                let resources = expansion::expansion_candidate_resources(observation);
                expansion::defensible_expansion_depot_site_adjusted(
                    observation,
                    analysis,
                    policy,
                    EntityKind::ResourceDepot,
                    &resources,
                    &mut |kind, x, y| {
                        !rejected_sites.iter().any(|site| {
                            (site.0 as f32 - x as f32).det_hypot(site.1 as f32 - y as f32)
                                <= NATMOVE_CLEAR_TILES
                        }) && placeable(kind, x, y)
                    },
                    |_| 0,
                )
            } else {
                expansion::expansion_resource_depot_site(
                    observation,
                    policy,
                    EntityKind::ResourceDepot,
                    profile.id,
                    analysis,
                    &mut |kind, x, y| !rejected_sites.contains(&(x, y)) && placeable(kind, x, y),
                )
            };
        }
    }
    if memory.expansion_security.site.is_none() {
        return;
    }
    // Predict and reserve the footprint from the opening, but do not pull the security party
    // off the opening army until the expansion is actually the next strategic milestone. The live
    // Jeff keeps the party at the natural once its Depot stands, replacing guards it loses: the
    // natural's raids came while the army stood 17-36 tiles away.
    let natural_standing = runs_live_jeff(profile.id)
        && memory
            .expansion_security
            .site
            .is_some_and(|site| natural_depot_standing(observation, site));
    if !expansion_is_next(observation, facts, profile) && !natural_standing {
        return;
    }
    let mut rifles: Vec<_> = observation
        .owned
        .iter()
        .filter(|unit| unit.kind == EntityKind::Rifleman && unit.is_complete && unit.hp > 0)
        .map(|unit| unit.id)
        .collect();
    rifles.sort_unstable();
    // The four oldest Riflemen hold the home pocket. After an opening rush took them, the party
    // comes from the Riflemen trained since, whatever became of the starters, so losing them out
    // on the map does not hold the natural back.
    let home_rifles = if memory.opening_rush.started() {
        rifles.retain(|id| !memory.opening_rush.is_starter(*id));
        0
    } else {
        HOME_RIFLES
    };
    let mut candidates = rifles.get(home_rifles..).unwrap_or(&[]).to_vec();
    // The route picket and raid sealers are held by the home line.
    candidates.retain(|id| !memory.route_line.reserved().any(|reserved| reserved == *id));
    candidates.retain(|id| !memory.rush_reserved(*id));
    candidates.retain(|id| {
        !memory.third_pressure.is_reserved(*id) && !memory.jeff_v1_1.tank_raid.holds(*id)
    });
    candidates.retain(|id| !memory.raid_defense.is_sentry(*id));
    if let Some(center) = building_center(
        memory.expansion_security.site.unwrap(),
        EntityKind::ResourceDepot,
        observation.map.tile_size,
    ) {
        candidates.sort_by(|left, right| {
            let distance = |id| {
                observation
                    .owned
                    .iter()
                    .find(|unit| unit.id == id)
                    .map_or(f32::MAX, |unit| dist2(unit.x, unit.y, center.0, center.1))
            };
            distance(*left)
                .total_cmp(&distance(*right))
                .then_with(|| left.cmp(right))
        });
    }
    // The live Jeff keeps a guard on its post while it stays eligible. Re-picking the nearest two
    // every decision replaced a guard that had walked out to the far post with a Rifleman passing
    // the site, which then stuck in a dead raider's trench on the way and never secured it.
    let eligible = candidates.clone();
    candidates.truncate(PARTY_SIZE);
    // Nor does the live Jeff pick a Rifleman raid defense holds: picked in the middle of a home
    // fight, it was given its post and the fight every decision. A guard raid defense takes keeps
    // its place and goes back out once it is let go.
    if runs_live_jeff(profile.id) {
        candidates = eligible
            .iter()
            .copied()
            .filter(|id| !left_to_home_defense(observation, memory, *id))
            .take(PARTY_SIZE)
            .collect();
    }
    let previous = memory.expansion_security.riflemen.clone();
    let keep = |id: &u32| {
        if runs_live_jeff(profile.id) {
            eligible.contains(id)
        } else {
            candidates.contains(id)
        }
    };
    memory.expansion_security.riflemen.retain(keep);
    for id in &candidates {
        if memory.expansion_security.riflemen.len() >= PARTY_SIZE {
            break;
        }
        if !memory.expansion_security.riflemen.contains(id) {
            memory.expansion_security.riflemen.push(*id);
        }
    }
    let security = &mut memory.expansion_security;
    if security.riflemen != previous {
        security.secure_since = None;
        security.near_since = None;
    }
    security
        .slots
        .retain(|id, _| security.riflemen.contains(id));
    for id in &security.riflemen {
        if !security.slots.contains_key(id) {
            if let Some(slot) =
                (0..PARTY_SIZE).find(|slot| !security.slots.values().any(|used| used == slot))
            {
                security.slots.insert(*id, slot);
            }
        }
    }
    memory
        .containment
        .active_riflemen
        .retain(|id| !memory.expansion_security.riflemen.contains(id));
}

/// The live Jeff leaves a Rifleman to home defense while raid defense holds it, or while it stands
/// near a raid on the bases or a fight home defense is answering: when raid defense handed a raid
/// to the dug-in line it let its members go, and natural security sent them to their posts through
/// the raid.
fn left_to_home_defense(observation: &AiObservation, memory: &AiDecisionMemory, id: u32) -> bool {
    if memory.raid_defense.holds(id) {
        return true;
    }
    let Some(unit) = observation.owned.iter().find(|unit| unit.id == id) else {
        return false;
    };
    let tick = observation.tick;
    let radius = HOME_FIGHT_TILES * observation.map.tile_size as f32;
    memory
        .raid_defense
        .raid_near(tick, HOME_FIGHT_TICKS, (unit.x, unit.y), radius)
        || memory
            .recent_defensive_contact(tick, HOME_FIGHT_TICKS)
            .is_some_and(|contact| dist2(unit.x, unit.y, contact.0, contact.1) <= squared(radius))
}

/// Whether one of Jeff's Resource Depots stands on the natural site.
fn natural_depot_standing(observation: &AiObservation, site: (u32, u32)) -> bool {
    let Some(center) = building_center(site, EntityKind::ResourceDepot, observation.map.tile_size)
    else {
        return false;
    };
    let ts = observation.map.tile_size as f32;
    observation.owned.iter().any(|entity| {
        entity.kind == EntityKind::ResourceDepot
            && entity.hp > 0
            && dist2(entity.x, entity.y, center.0, center.1) <= squared(2.0 * ts)
    })
}

/// Move friendly combat units out of the predicted Depot footprint before they can settle there.
/// Workers are excluded because the eventual builder must be allowed to enter the reserved area.
pub(super) fn clear_reserved_footprint(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    actions: &mut AiActionContext<'_>,
) -> Vec<u32> {
    let Some(site) = memory.expansion_security.site else {
        return Vec::new();
    };
    if observation
        .owned
        .iter()
        .filter(|entity| entity.kind == EntityKind::ResourceDepot && entity.hp > 0)
        .count()
        >= 2
    {
        return Vec::new();
    }
    let Some(stats) = config::building_stats(EntityKind::ResourceDepot) else {
        return Vec::new();
    };
    let ts = observation.map.tile_size as f32;
    let rect = (
        site.0 as f32 * ts,
        site.1 as f32 * ts,
        site.0.saturating_add(stats.foot_w) as f32 * ts,
        site.1.saturating_add(stats.foot_h) as f32 * ts,
    );
    let Some(center) = building_center(site, EntityKind::ResourceDepot, observation.map.tile_size)
    else {
        return Vec::new();
    };
    let blockers = observation
        .owned
        .iter()
        .filter(|unit| unit.kind.is_unit() && unit.kind != EntityKind::Worker && unit.hp > 0)
        .filter(|unit| {
            crate::sdk::unit_circle_touches_rect(
                (unit.x, unit.y),
                rts_rules::balance::unit_placement_radius(unit.kind) + 0.25 * ts,
                rect,
            )
        })
        .map(|unit| unit.id)
        .collect::<Vec<_>>();
    for id in &blockers {
        let Some(unit) = observation.owned.iter().find(|unit| unit.id == *id) else {
            continue;
        };
        // Use a short radial exit. A destination toward home can lie across Schone Tage's cliff
        // and leave the blocker parked inside the footprint indefinitely.
        let direction = normalized_direction(center, (unit.x, unit.y)).unwrap_or((0.0, 1.0));
        let half_diagonal =
            ((stats.foot_w * stats.foot_w + stats.foot_h * stats.foot_h) as f32).det_sqrt() * 0.5;
        let clearance =
            half_diagonal * ts + rts_rules::balance::unit_placement_radius(unit.kind) + 0.5 * ts;
        actions::move_units(
            actions,
            [*id],
            center.0 + direction.0 * clearance,
            center.1 + direction.1 * clearance,
        );
    }
    blockers
}

fn depot_order_pending(observation: &AiObservation, site: (u32, u32)) -> bool {
    observation.pending_builds.iter().any(|intent| {
        intent.kind == EntityKind::ResourceDepot && (intent.tile_x, intent.tile_y) == site
    })
}

fn site_blocked_by_owned_building(observation: &AiObservation, site: (u32, u32)) -> bool {
    observation
        .owned
        .iter()
        .filter(|entity| entity.hp > 0 && entity.kind.is_building())
        .any(|entity| {
            let Some(stats) = config::building_stats(entity.kind) else {
                return false;
            };
            let center_tile = (
                (entity.x / observation.map.tile_size as f32)
                    .floor()
                    .max(0.0) as u32,
                (entity.y / observation.map.tile_size as f32)
                    .floor()
                    .max(0.0) as u32,
            );
            let existing = (
                center_tile.0.saturating_sub(stats.foot_w / 2),
                center_tile.1.saturating_sub(stats.foot_h / 2),
            );
            !ai_shared::footprints_respect_clearance(
                EntityKind::ResourceDepot,
                site.0,
                site.1,
                entity.kind,
                existing.0,
                existing.1,
            )
        })
}

pub(super) fn positions(
    observation: &AiObservation,
    analysis: Option<&AiMapAnalysis>,
    security: &ExpansionSecurity,
    forward: bool,
) -> Vec<(f32, f32)> {
    let Some(site) = security.site else {
        return Vec::new();
    };
    let Some(center) = building_center(site, EntityKind::ResourceDepot, observation.map.tile_size)
    else {
        return Vec::new();
    };
    let home = tile_center(observation.own_start_tile, observation.map.tile_size);
    let target = observation
        .players
        .iter()
        .filter(|p| p.is_alive && observation.is_enemy_player(p.id))
        .min_by_key(|p| p.id)
        .map(|p| tile_center(p.start_tile, observation.map.tile_size))
        .unwrap_or(center);
    let crossroads_direction = defense::crossroads_wall_aware_approach_direction(observation);
    let direction = crossroads_direction
        .or_else(|| normalized_direction(center, target))
        .or_else(|| normalized_direction(home, center))
        .unwrap_or((1.0, 0.0));
    // Jeff's AI V1.1's guards stand past the natural's extractors.
    let forward_tiles = if forward {
        jeff_v1_1::natural::GUARD_FORWARD_TILES
    } else {
        4.5
    };
    let ts = observation.map.tile_size as f32;
    let Some(depot) = config::building_stats(EntityKind::ResourceDepot) else {
        return Vec::new();
    };
    let sight =
        config::unit_stats(EntityKind::Rifleman).map_or(5.0, |stats| stats.sight_tiles as f32);
    let coverage_tiles = (sight - 1.0).min(10.0);
    // A guard may stop within the arrival tolerance. Keep its entire placement circle clear
    // even at the inward edge of that tolerance, otherwise our own screen blocks construction.
    let guard_clearance = rts_rules::balance::unit_placement_radius(EntityKind::Rifleman)
        + (defense::EXPANSION_DEFENSIVE_LINE_REISSUE_EPS_TILES + 0.25) * ts;
    let depot_rect = (
        site.0 as f32 * ts,
        site.1 as f32 * ts,
        site.0.saturating_add(depot.foot_w) as f32 * ts,
        site.1.saturating_add(depot.foot_h) as f32 * ts,
    );
    let mut points = Vec::new();
    for lateral in [-2.0, 2.0] {
        let desired = (
            center.0 + (direction.0 * forward_tiles - direction.1 * lateral) * ts,
            center.1 + (direction.1 * forward_tiles + direction.0 * lateral) * ts,
        );
        if let Some(point) = defense::separated_rifle_position_where(
            observation,
            analysis,
            desired,
            direction,
            &points,
            |point| {
                !crate::sdk::unit_circle_touches_rect(point, guard_clearance, depot_rect)
                    && dist2(point.0, point.1, center.0, center.1) <= squared(coverage_tiles * ts)
            },
        ) {
            points.push(point);
        }
    }
    points
}

/// Once the second Depot has an actual foundation, stage armor between it and the Rifle screen.
/// Deriving this from the observed building keeps the anchor stable while build intents retry.
pub(super) fn tank_staging_center(
    observation: &AiObservation,
    analysis: Option<&AiMapAnalysis>,
) -> Option<(f32, f32)> {
    let home = tile_center(observation.own_start_tile, observation.map.tile_size);
    let mut depots = observation
        .owned
        .iter()
        .filter(|entity| {
            entity.kind == EntityKind::ResourceDepot && entity.is_complete && entity.hp > 0
        })
        .collect::<Vec<_>>();
    depots.sort_by(|left, right| {
        dist2(left.x, left.y, home.0, home.1)
            .total_cmp(&dist2(right.x, right.y, home.0, home.1))
            .then_with(|| left.id.cmp(&right.id))
    });
    if depots.len() < 2 {
        return None;
    }
    depots.remove(0);
    let target = observation
        .players
        .iter()
        .filter(|player| player.is_alive && observation.is_enemy_player(player.id))
        .min_by_key(|player| player.id)
        .map(|player| tile_center(player.start_tile, observation.map.tile_size))?;
    let forward = normalized_direction(home, target)?;
    let expansion = *depots.iter().max_by(|left, right| {
        let progress = |depot: &&AiEntitySummary| {
            (depot.x - home.0) * forward.0 + (depot.y - home.1) * forward.1
        };
        progress(left)
            .total_cmp(&progress(right))
            .then_with(|| right.id.cmp(&left.id))
    })?;
    let direction = defense::crossroads_wall_aware_approach_direction(observation)
        .or_else(|| normalized_direction((expansion.x, expansion.y), target))?;
    let perpendicular = (-direction.1, direction.0);
    let ts = observation.map.tile_size as f32;
    let desired = (
        expansion.x + direction.0 * TANK_FRONT_OFFSET_TILES * ts,
        expansion.y + direction.1 * TANK_FRONT_OFFSET_TILES * ts,
    );
    let stats = config::building_stats(EntityKind::ResourceDepot)?;
    let depot_rect = (
        expansion.x - stats.foot_w as f32 * ts * 0.5,
        expansion.y - stats.foot_h as f32 * ts * 0.5,
        expansion.x + stats.foot_w as f32 * ts * 0.5,
        expansion.y + stats.foot_h as f32 * ts * 0.5,
    );
    let tank_clearance = rts_rules::balance::unit_placement_radius(EntityKind::Tank) + 0.25 * ts;
    defense::separated_rifle_position_where(
        observation,
        analysis,
        desired,
        direction,
        &[],
        |point| {
            let offset = (point.0 - expansion.x, point.1 - expansion.y);
            let forward = offset.0 * direction.0 + offset.1 * direction.1;
            let lateral = (offset.0 * perpendicular.0 + offset.1 * perpendicular.1).abs();
            forward >= 2.5 * ts
                && forward <= 4.0 * ts
                && lateral <= 2.0 * ts
                && !crate::sdk::unit_circle_touches_rect(point, tank_clearance, depot_rect)
        },
    )
}

pub(super) fn surplus_tank_for_forward_base(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
) -> Option<u32> {
    if memory.containment.recovery_active {
        return None;
    }
    observation
        .owned
        .iter()
        .filter(|unit| {
            unit.kind == EntityKind::Tank
                && unit.is_complete
                && unit.hp > 0
                && unit.free_for_combat
                && Some(unit.id) != memory.home_defensive_tank
                && !memory.containment.active_tanks.contains(&unit.id)
                && !memory.containment.opening_tanks.contains(&unit.id)
                && !memory.later_bases.guards.contains(&unit.id)
                && !memory.third_pressure.is_reserved(unit.id)
                && !memory.jeff_v1_1.tank_raid.holds(unit.id)
        })
        .min_by_key(|unit| unit.id)
        .map(|unit| unit.id)
}

/// The live Jeff and its freeze (`runs_live_jeff`) keep the guards off their posts while a parked
/// enemy Tank covers them. The live Jeff alone leaves a guard raid defense holds to raid defense.
pub(super) fn update_and_stage(
    observation: &AiObservation,
    analysis: Option<&AiMapAnalysis>,
    memory: &mut AiDecisionMemory,
    actions: &mut AiActionContext<'_>,
    profile_id: &str,
) -> bool {
    let live_jeff = runs_live_jeff(profile_id);
    let forward = jeff_v1_1::natural::forward(memory);
    // `natguns`: the gun line standing on its posts guards the site in the guards' place.
    let guns_cover = jeff_v1_1::nat_guns::covering(memory, observation, profile_id);
    // On Doppelganger raid defense pulled the first guards back from a six-Rifleman wave, and the
    // next decision this sent them to their posts again, into it. Both died without a kill.
    // Jeff's AI V1.1's clearing group (`natclear`) keeps the guards it took: sent to their posts
    // alone past Rush AI's guns on the way to Classic's natural, 14 died one at a time.
    let held: Vec<u32> = memory
        .expansion_security
        .riflemen
        .iter()
        .copied()
        .filter(|id| {
            (live_jeff && left_to_home_defense(observation, memory, *id))
                || memory.jeff_v1_1.natclear.holds(*id)
        })
        .collect();
    // `roll` (testing): a mined-out natural lets its guards go forward, and with them its support.
    if live_jeff {
        if let Some(center) = memory.expansion_security.site.and_then(|site| {
            building_center(site, EntityKind::ResourceDepot, observation.map.tile_size)
        }) {
            if jeff_v1_1::roll::rolled(observation, memory, center) {
                memory.expansion_security.riflemen.clear();
                return true;
            }
        }
    }
    let security = &mut memory.expansion_security;
    let Some(site) = security.site else {
        return false;
    };
    let Some(center) = building_center(site, EntityKind::ResourceDepot, observation.map.tile_size)
    else {
        return false;
    };
    let points = positions(observation, analysis, security, forward);
    let ts = observation.map.tile_size as f32;
    let contested = observation.visible_enemies.iter().any(|enemy| {
        enemy.hp > 0
            && (enemy.kind.is_unit() || enemy.kind.is_building())
            && dist2(enemy.x, enemy.y, center.0, center.1) < squared(CONTEST_TILES * ts)
    }) && (!runs_live_jeff(profile_id)
        || site_held(observation, center, jeff_v1_1::nat_guns::active(profile_id)));
    if contested {
        let intruders: Vec<(f32, f32)> = observation
            .visible_enemies
            .iter()
            .filter(|enemy| {
                enemy.hp > 0 && enemy.kind.is_unit() && enemy.kind != EntityKind::Worker
            })
            .filter(|enemy| {
                dist2(enemy.x, enemy.y, center.0, center.1) < squared(CONTEST_TILES * ts)
            })
            .map(|enemy| (enemy.x, enemy.y))
            .collect();
        // Fighters on the site are what the Tanks are sent at; a Worker or a building alone is not.
        let n = intruders.len() as f32;
        security.contested_tick = Some(observation.tick);
        security.contest_point = (!intruders.is_empty()).then(|| {
            (
                (intruders.iter().map(|p| p.0).sum::<f32>() / n).round() as i32,
                (intruders.iter().map(|p| p.1).sum::<f32>() / n).round() as i32,
            )
        });
        security.contest_armor = observation.visible_enemies.iter().any(|enemy| {
            enemy.hp > 0
                && matches!(
                    enemy.kind,
                    EntityKind::Tank | EntityKind::AntiTankGun | EntityKind::Panzerfaust
                )
                && dist2(enemy.x, enemy.y, center.0, center.1) < squared(CONTEST_ARMOR_TILES * ts)
        });
    }
    let Some(depot) = config::building_stats(EntityKind::ResourceDepot) else {
        return false;
    };
    let depot_rect = (
        site.0 as f32 * ts,
        site.1 as f32 * ts,
        site.0.saturating_add(depot.foot_w) as f32 * ts,
        site.1.saturating_add(depot.foot_h) as f32 * ts,
    );
    let mut party_positions = Vec::new();
    let mut assignments = Vec::new();
    let mut arrived = security.riflemen.len() == PARTY_SIZE && points.len() == PARTY_SIZE;
    let mut near = arrived;
    for id in &security.riflemen {
        if held.contains(id) {
            arrived = false;
            near = false;
            continue;
        }
        let Some(point) = security.slots.get(id).and_then(|slot| points.get(*slot)) else {
            arrived = false;
            near = false;
            continue;
        };
        let Some(unit) = observation.owned.iter().find(|unit| unit.id == *id) else {
            arrived = false;
            near = false;
            continue;
        };
        party_positions.push((unit.x, unit.y));
        let distance2 = dist2(unit.x, unit.y, point.0, point.1);
        let close = distance2 <= squared(defense::EXPANSION_DEFENSIVE_LINE_REISSUE_EPS_TILES * ts);
        let footprint_clear = !crate::sdk::unit_circle_touches_rect(
            (unit.x, unit.y),
            rts_rules::balance::unit_placement_radius(unit.kind),
            depot_rect,
        );
        assignments.push((*id, *point, close, footprint_clear, unit.state));
        let in_place = footprint_clear && unit.state != AiEntityState::Attack;
        arrived &= close && in_place;
        near &= distance2 <= squared(STUCK_GUARD_TILES * ts) && in_place;
    }
    let separated = party_positions.len() == PARTY_SIZE
        && dist2(
            party_positions[0].0,
            party_positions[0].1,
            party_positions[1].0,
            party_positions[1].1,
        ) >= squared(MIN_PARTY_SEPARATION_TILES * ts);
    arrived = (arrived && separated) || guns_cover;
    near = near && separated;
    // On contact, leave the guards unclaimed so local incident handling can use them. Once the
    // area clears, their normal staging orders bring them back to their assigned posts. The live
    // Jeff's guards also leave their posts to a Tank standing in reach of them: Riflemen cannot
    // hurt it and it outranges them by nine tiles, so unclaimed they step out of its reach.
    let shelled = live_jeff
        && observation.visible_enemies.iter().any(|enemy| {
            enemy.kind == EntityKind::Tank
                && enemy.hp > 0
                && dist2(enemy.x, enemy.y, center.0, center.1)
                    < squared(GUARD_TANK_CLEAR_TILES * ts)
        });
    if !contested && !shelled {
        let walk = is_jeff_v1_1(profile_id) && !jeff_v1_1::off("ngwalk");
        let tick = observation.tick;
        for (id, point, close, footprint_clear, state) in assignments {
            if arrived || (close && footprint_clear) {
                actions::hold_position_units(actions, [id]);
                security.walk_sent.remove(&id);
            } else if state != AiEntityState::Attack {
                let at = (point.0.round() as i32, point.1.round() as i32);
                let walking = walk
                    && state == AiEntityState::Move
                    && security.walk_sent.get(&id).is_some_and(|(when, to)| {
                        tick.saturating_sub(*when) < WALK_RESEND_TICKS
                            && dist2(to.0 as f32, to.1 as f32, point.0, point.1) <= squared(ts)
                    });
                if walking {
                    continue;
                }
                actions::attack_move_units(actions, [id], point.0, point.1);
                if walk {
                    security.walk_sent.insert(id, (tick, at));
                }
            }
        }
        security
            .walk_sent
            .retain(|id, _| security.riflemen.contains(id));
    }
    // `natquiet`: fighters seen holding the site keep it unsecured for `nqs` seconds
    // (default 60) after they were last seen there. On The River vs Rush AI as player 2 the gun line
    // drove Rush AI's first guns out of sight at 2:21, the Depot went down at 2:25 and the guns
    // came back and took it at 3:30 in every game (7 of 7, 4 lost).
    let quiet = is_jeff_v1_1(profile_id)
        && !jeff_v1_1::off("natquiet")
        && security.contested_tick.is_some_and(|tick| {
            (observation.tick.saturating_sub(tick) as f32)
                < jeff_v1_1::param("nqs", 60.0) * config::TICK_HZ as f32
        });
    let contested = contested || quiet;
    let near_since = if near && !contested {
        Some(*security.near_since.get_or_insert(observation.tick))
    } else {
        security.near_since = None;
        None
    };
    if arrived && !contested {
        let since = *security.secure_since.get_or_insert(observation.tick);
        observation.tick.saturating_sub(since) >= SECURE_TICKS
    } else if let Some(since) = near_since
        .filter(|since| observation.tick.saturating_sub(*since) >= STUCK_GUARD_SECURE_TICKS)
    {
        security.secure_since = Some(since);
        true
    } else {
        security.secure_since = None;
        false
    }
}

/// Whether the enemy holds the live Jeff's natural site: an enemy building stands on it, or Jeff's
/// fighters near it would not clearly beat the enemy fighters on it, killing them all and losing
/// less than they kill (enemy Riflemen counted with Meth, enemies standing still once Entrenchment is
/// possible counted dug in). Enemies that Jeff's guards and Tanks there can beat do not hold it:
/// on Doppelganger AI 2.1's units crossed the natural every 30-60 s, and counting each pass as an
/// occupation kept the site from ever being secured.
fn site_held(observation: &AiObservation, center: (f32, f32), guns_dig_in: bool) -> bool {
    let ts = observation.map.tile_size as f32;
    let own_entrenchment = observation.upgrades.contains(&UpgradeKind::Entrenchment);
    let near = |x: f32, y: f32, tiles: f32| dist2(x, y, center.0, center.1) < squared(tiles * ts);
    if observation.visible_enemies.iter().any(|enemy| {
        enemy.hp > 0 && enemy.kind.is_building() && near(enemy.x, enemy.y, CONTEST_TILES)
    }) {
        return true;
    }
    let entrenchment = observation.tick >= opening_rush::EARLIEST_ENTRENCHMENT_TICK;
    let meth = observation
        .upgrades
        .contains(&UpgradeKind::Methamphetamines);
    // The volley estimate has no ranges, and a parked Tank outranges infantry by nine tiles: enemy
    // Tanks are weighed against Jeff's Tanks and anti-tank infantry alone.
    let side = |armor: bool| -> (Vec<opening_rush::Fighter>, Vec<opening_rush::Fighter>) {
        let theirs = observation
            .visible_enemies
            .iter()
            .filter(|enemy| enemy.hp > 0 && enemy.kind != EntityKind::Worker)
            .filter(|enemy| (enemy.kind == EntityKind::Tank) == armor)
            .filter(|enemy| near(enemy.x, enemy.y, CONTEST_TILES))
            .filter_map(|enemy| {
                opening_rush::fighter(
                    enemy,
                    true,
                    entrenchment && enemy.state != AiEntityState::Move,
                )
            })
            .collect();
        let ours = observation
            .owned
            .iter()
            .filter(|unit| unit.hp > 0 && unit.is_complete && unit.kind != EntityKind::Worker)
            .filter(|unit| {
                !armor
                    || matches!(
                        unit.kind,
                        EntityKind::Tank | EntityKind::Panzerfaust | EntityKind::AntiTankGun
                    )
            })
            .filter(|unit| near(unit.x, unit.y, SITE_DEFENSE_TILES))
            .filter_map(|unit| {
                // `natguns`: Jeff's own guns standing on their posts count dug in, as the enemy's do.
                let dug_in = guns_dig_in
                    && own_entrenchment
                    && unit.kind == EntityKind::MachineGunner
                    && unit.state != AiEntityState::Move;
                opening_rush::fighter(unit, meth, dug_in)
            })
            .collect();
        (ours, theirs)
    };
    [true, false].into_iter().any(|armor| {
        let (ours, theirs) = side(armor);
        if theirs.is_empty() {
            return false;
        }
        let estimate = opening_rush::estimate_trade(&ours, &theirs, 0);
        estimate.units_killed < theirs.len() || estimate.value_lost >= estimate.value_killed
    })
}

/// The live Jeff's natural, not yet built, held by enemy infantry: up to `NATURAL_CLEAR_TANKS` of
/// its nearest free Tanks go and clear it, keeping the same Tanks until it is clear. Tanks of a
/// launched push, the trap breach, the route line and new-base guards stay on their jobs. Returns
/// the Tanks and where the enemy stands.
pub(super) fn natural_clearers(
    observation: &AiObservation,
    memory: &mut AiDecisionMemory,
) -> Option<(Vec<u32>, (f32, f32))> {
    let depots = observation
        .owned
        .iter()
        .filter(|unit| unit.kind == EntityKind::ResourceDepot && unit.hp > 0)
        .count();
    let security = &memory.expansion_security;
    // Jeff's AI V1.1 (`natsiege`) keeps clearing for a while after the enemies drop out of sight.
    let held = security.site.is_some()
        && depots < 2
        && jeff_v1_1::natsiege::contest_current(
            memory.profile_id(),
            security.contested_tick,
            observation.tick,
        )
        && !security.contest_armor;
    let point = security
        .contest_point
        .filter(|_| held)
        .map(|point| (point.0 as f32, point.1 as f32));
    let nest = point.is_none() && depots >= 2;
    let point = point.or_else(|| nest.then(|| nest_point(observation, memory)).flatten());
    let Some(point) = point else {
        memory.expansion_security.clearers.clear();
        return None;
    };
    let push = &memory.containment;
    let launched_push = push.wave_launched && !push.recovery_active;
    let route_line: BTreeSet<u32> = memory.route_line.reserved().collect();
    let free: Vec<&AiEntitySummary> = observation
        .owned
        .iter()
        .filter(|unit| unit.kind == EntityKind::Tank && unit.is_complete && unit.hp > 0)
        .filter(|unit| !memory.trap_breach.is_reserved(unit.id))
        .filter(|unit| !memory.rush_reserved(unit.id))
        .filter(|unit| {
            !memory.third_pressure.is_reserved(unit.id)
                && !memory.jeff_v1_1.tank_raid.holds(unit.id)
        })
        .filter(|unit| !route_line.contains(&unit.id))
        .filter(|unit| !memory.later_bases.guards.contains(&unit.id))
        .filter(|unit| !(launched_push && push.active_tanks.contains(&unit.id)))
        .collect();
    let mut clearers: Vec<u32> = memory
        .expansion_security
        .clearers
        .iter()
        .copied()
        .filter(|id| free.iter().any(|unit| unit.id == *id))
        .collect();
    let mut others: Vec<&&AiEntitySummary> = free
        .iter()
        .filter(|unit| !clearers.contains(&unit.id))
        .collect();
    others.sort_by(|left, right| {
        dist2(left.x, left.y, point.0, point.1)
            .total_cmp(&dist2(right.x, right.y, point.0, point.1))
            .then_with(|| left.id.cmp(&right.id))
    });
    if nest
        && memory.expansion_security.clearers.is_empty()
        && (free.len() as f32) < jeff_v1_1::param("ncmin", 4.0)
    {
        return None;
    }
    let most = if nest {
        jeff_v1_1::param("ncn", 4.0).max(1.0) as usize
    } else {
        jeff_v1_1::natsiege::first_clear_tanks(memory).unwrap_or(NATURAL_CLEAR_TANKS)
    };
    for unit in others {
        if clearers.len() >= most {
            break;
        }
        clearers.push(unit.id);
    }
    memory.expansion_security.clearers = clearers.clone();
    (!clearers.is_empty()).then_some((clearers, point))
}

/// `nestclear` (testing): enemy infantry camped on a natural site Jeff gave up, with no enemy armor
/// seen near it lately, is cleared by the natural's Tank siege once Jeff stands on two Depots, with
/// `ncn` (4) Tanks once `ncmin` (4) are free. On Schone Tage as player 2 against Rush AI 11-15
/// Machine Gunners sat on the near natural from 3:12 to the tick cap; `natmove` moved the natural
/// south, the third's Rifleman escorts were driven off the old site at 5:00, and 7-16 Jeff Tanks
/// stood at the south base while Rush took four bases: 6 of 20 games drawn or lost. A Machine
/// Gunner barely scratches a Tank, and the siege stands out of every infantry reach. Returns the
/// camped unit nearest Jeff's main.
fn nest_point(observation: &AiObservation, memory: &AiDecisionMemory) -> Option<(f32, f32)> {
    if !memory.profile_id().is_some_and(is_jeff_v1_1) || jeff_v1_1::off("nestclear") {
        return None;
    }
    let ts = observation.map.tile_size as f32;
    let since = observation.tick.saturating_sub(NEST_SEEN_TICKS);
    let main = tile_center(observation.own_start_tile, observation.map.tile_size);
    memory
        .expansion_security
        .rejected_sites
        .iter()
        .filter_map(|site| building_center(*site, EntityKind::ResourceDepot, observation.map.tile_size))
        .filter(|center| {
            !jeff_v1_1::push::armor_seen_near(memory, *center, NEST_ARMOR_TILES * ts, since)
        })
        .flat_map(|center| {
            jeff_v1_1::push::infantry_seen_near(memory, center, NEST_SITE_TILES * ts, since)
        })
        .min_by(|a, b| {
            dist2(a.0, a.1, main.0, main.1).total_cmp(&dist2(b.0, b.1, main.0, main.1))
        })
}

/// `nestclear`: enemy infantry seen this close to a given-up natural lately is camped on it...
const NEST_SITE_TILES: f32 = 15.0;
const NEST_SEEN_TICKS: u32 = config::TICK_HZ * 45;
/// ... unless an enemy Tank, anti-Tank Gun, artillery or rocket launcher was seen this close.
const NEST_ARMOR_TILES: f32 = 18.0;

/// Whether enemies stand on the live Jeff's natural site before its Depot is up.
pub(super) fn natural_held(observation: &AiObservation, memory: &AiDecisionMemory) -> bool {
    memory.expansion_security.site.is_some()
        && memory.expansion_security.contested_tick == Some(observation.tick)
        && observation
            .owned
            .iter()
            .filter(|unit| unit.kind == EntityKind::ResourceDepot && unit.hp > 0)
            .count()
            < 2
}
