//! Jeff's bases beyond the natural.
//!
//! Base 3 is taken once the natural is finished and the army can spare it: five Tanks in all,
//! three of them not committed to a push, no enemy inside the base, and the Depot's cost in the
//! bank. After that, each base whose first oil well runs dry unlocks exactly one more base, under
//! the same conditions. A lost base is retaken, after a cooldown, because the target does not
//! shrink.
//!
//! While a base is being taken, two guard Tanks leave the attack pool and hold a post in front
//! of the new site, and new Tanks and Riflemen rally there. The Depot is ordered once the guards
//! arrive, or after a bounded wait if the site is quiet, so a base is never stalled indefinitely.
//! Guards are not replaced: losing one before the foundation is down means the site is
//! contested, so it is abandoned for a while instead of feeding Tanks into it one at a time.
//! The guards keep covering the finished Depot for a while before rejoining the army.

use rts_rules::math::GameplayMath as _;

use super::geometry::{building_center, clamp_to_map, dist2, normalized_direction, squared};
use super::*;

/// Tanks not committed to a push (home Tank included) needed before a base is taken.
const REQUIRED_FREE_TANKS: usize = 3;
/// Tanks owned in total before a base is taken: the home Tank, the two-Tank push and two guards.
/// With fewer, the guards would be the push's Tanks, and a push that never leaves lets the
/// enemy walk into a split army.
const REQUIRED_TOTAL_TANKS: usize = 5;
/// On Crossroads the push waits for six Tanks (see `frontal::CROSSROADS_PUSH_MIN_TANKS`), so a base
/// only needs the home Tank, the two guards and one more Tank to hold the main.
const CROSSROADS_REQUIRED_TOTAL_TANKS: usize = 4;
/// Tanks reserved from the attack pool to cover a new base. The home Tank stays home.
const GUARD_TANKS: usize = 2;
/// How far in front of the new Depot, toward the enemy, the guard post sits. Close enough that the
/// Depot, its builder and the rally stay inside the guards' 14-tile stationary range.
const GUARD_POST_TILES: f32 = 5.0;
/// Guards spread this far apart across the post so one shell lane cannot hit both.
const GUARD_LATERAL_TILES: f32 = 2.0;
const GUARD_ARRIVAL_TILES: f32 = 2.5;
/// Enemy presence within this range of the site delays the Depot order.
const SITE_CONTESTED_TILES: f32 = 11.0;
/// Order the Depot without waiting for the guards once staging has lasted this long.
const STAGING_TIMEOUT_TICKS: u32 = config::TICK_HZ * 30;
/// Abandon a site that has not produced a Depot in this long and look for another one.
const SITE_GIVE_UP_TICKS: u32 = config::TICK_HZ * 120;
/// A Depot order whose builder dropped it this long ago without a foundation has failed.
const BUILD_START_TIMEOUT_TICKS: u32 = config::TICK_HZ * 3;
/// Dropped orders or destroyed Depots tolerated at one site before it is rejected.
const MAX_SITE_FAILURES: u8 = 2;
/// A rejected site rules out every candidate this close to it; the search would otherwise pick
/// the tile next door at the same contested base.
const REJECTED_SITE_RADIUS_TILES: f32 = 6.0;
/// Jeff's AI V1.1 (`baseretry`): failures and rejections belong to the base, every tile within
/// this of the first one tried. Against Pressure AI the search drifted up to 7 tiles around one
/// contested base (Schone Tage's centre: 83,55 / 82,55 / 83,56 / 82,61 / 81,61), so each try was
/// a new site with no failures, and the guards died there four and five times a game. Bases are
/// 25+ tiles apart on the maps played.
const BASE_CLUSTER_TILES: f32 = 10.0;
/// `baseretry`: each further rejection of the same base doubles how long it stays out (from
/// `jeff_v1_1::third_base::SITE_REJECT_TICKS`), at most this many times.
const MAX_REJECT_DOUBLINGS: u32 = 2;
/// `baseretry`: while a base is ruled out, a site is tried only if it lies this much less of the
/// way toward the enemy main (share of the distance between the mains) than that base.
const EXPOSURE_MARGIN: f32 = 0.05;
/// After a site is abandoned or its Depot is destroyed, wait this long before taking a base.
const SITE_RETRY_COOLDOWN_TICKS: u32 = config::TICK_HZ * 60;
/// An en-route guard's move order is refreshed at most this often.
const GUARD_REORDER_TICKS: u32 = config::TICK_HZ * 3;
/// Guards keep covering a finished Depot this long before rejoining the army.
const GUARD_AFTER_COMPLETE_TICKS: u32 = config::TICK_HZ * 45;
/// `bankbase` (testing): the most Depots a banked bank alone makes due.
const BANK_BASE_MAX: usize = 5;
/// `basehold` (testing): how long V1.1's escort stays with a finished base.
const BASE_HOLD_TICKS: u32 = config::TICK_HZ * 150;
/// `sitealt` (testing): a base given up this many times is passed over while another site will do.
const SITEALT_TRIES: u8 = 2;
/// A pumped oil well at or below this is about to run dry (about 27 seconds of pumping left).
const DRY_WELL_WARNING_REMAINING: u32 = 40;
/// A real well loses 2 per 40 ticks. A larger drop between decisions means the reading was not a
/// live one (an out-of-sight well reports a placeholder), so it must not count as running dry.
const MAX_PLAUSIBLE_WELL_DROP: u32 = 12;
/// Pump Jacks and Steel Mines within this range of a Depot belong to that base.
const BASE_MINING_RANGE_TILES: f32 = 12.0;
/// Jeff's AI V1.1 (`guardloss`): its escort has lost the site once this share of it has died, or
/// a guard Tank. The escort is a Tank and a dozen Riflemen, and any one death called the base off:
/// of 76 tries called off so with the guards free to reach their posts (bench vs Pressure AI,
/// 4:00-10:00), 68 had lost under a tenth of the escort, most of it 20-40 tiles short of the site
/// still, and 24 had no enemy fighter near it.
const GUARD_LOSS_SHARE: f32 = 1.0 / 3.0;

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(super) struct LaterBases {
    /// Last live reading of each oil well under one of Jeff's Pump Jacks.
    well_remaining: BTreeMap<u32, u32>,
    /// Depots whose first oil well has run dry. Each unlocks one more base.
    unlocking_depots: BTreeSet<u32>,
    site: Option<(u32, u32)>,
    staging_since: Option<u32>,
    build_attempt_tick: Option<u32>,
    /// Dropped Depot orders per site. A drop usually means the builder was shot on the way,
    /// not that the site is bad, so a site is only rejected after repeated drops.
    site_failures: BTreeMap<(u32, u32), u8>,
    rejected_sites: BTreeSet<(u32, u32)>,
    /// When each site was ruled out. V1.1's `siteretry` lets a site back in after a while.
    rejected_at: BTreeMap<(u32, u32), u32>,
    /// No new site is taken before this tick, after a failed or destroyed base.
    retry_after_tick: u32,
    /// Whether a Depot has stood on the guarded site, so its disappearance is a loss.
    guard_site_built: bool,
    pub(super) guards: BTreeSet<u32>,
    /// Last move order per guard, so an en-route guard is not re-ordered every decision.
    guard_order_tick: BTreeMap<u32, u32>,
    /// Guards already told to hold at their slot. Holding clears a Tank's target, so it is sent
    /// once per arrival rather than every decision.
    guards_holding: BTreeSet<u32>,
    /// The Depot currently being covered (a site being taken or a Depot that just finished).
    guard_site: Option<(u32, u32)>,
    guard_release_tick: Option<u32>,
    /// Jeff's AI V1.1 takes bases by escort and bank (`jeff_v1_1::third_base`).
    v1_1: bool,
    /// V1.1 `baseretry`: failures and rejections counted per base, not per tile.
    base_retry: bool,
    /// `baseretry`: rejections so far per base (keyed by its first rejected tile).
    base_rejections: BTreeMap<(u32, u32), u32>,
    /// `baseretry`: how long each rejected site stays out.
    reject_ticks: BTreeMap<(u32, u32), u32>,
    /// V1.1: each Steel node's fullest reading and where it lies.
    steel_start: BTreeMap<u32, (u32, (i32, i32))>,
    /// V1.1 `guardloss`: the escort's size when picked, its Tanks, and how many of it have died.
    guards_start: usize,
    guard_tanks: BTreeSet<u32>,
    guards_dead: usize,
    /// V1.1 `sitealt`: tries given up per base, keyed by its first given-up tile.
    abandons: BTreeMap<(u32, u32), u8>,
}

/// What the rest of the decision needs from this cycle.
#[derive(Clone, Debug, Default, PartialEq)]
pub(super) struct LaterBaseStatus {
    /// Guard Tanks and their post slots, to be staged after local defense has claimed its units.
    pub(super) guard_posts: Vec<(u32, (f32, f32))>,
    /// Rally point for new Tanks and Riflemen while a base is being taken.
    pub(super) rally: Option<(f32, f32)>,
    pub(super) intents: Vec<AiIntent>,
}

impl LaterBases {
    /// `basehold` (testing): whether a later base is being taken or its escort still covers it.
    pub(super) fn covering(&self) -> bool {
        self.guard_site.is_some()
    }

    /// The site of the base being taken, if any.
    pub(super) fn site(&self) -> Option<(u32, u32)> {
        self.site
    }

    /// Whether a new base's site is in hand.
    pub(super) fn planning(&self) -> bool {
        self.site.is_some()
    }

    /// Bases Jeff should currently own: the start, the natural, base 3, plus one per base whose
    /// first oil well has run dry.
    pub(super) fn target_bases(&self) -> usize {
        REQUIRED_BASES_BEFORE_DEPLETION + self.unlocking_depots.len()
    }

    /// The site being taken, or the new Depot its guards still cover.
    pub(super) fn covered_site(&self) -> Option<(u32, u32)> {
        self.guard_site
    }
}

const REQUIRED_BASES_BEFORE_DEPLETION: usize = 3;

#[allow(clippy::too_many_arguments)]
pub(super) fn plan<F>(
    observation: &AiObservation,
    facts: &AiFacts,
    profile: &AiProfile,
    memory: &mut AiDecisionMemory,
    map_analysis: Option<&AiMapAnalysis>,
    actions: &mut AiActionContext<'_>,
    builder_pools: &[&[u32]],
    factory_due: bool,
    placeable: &mut F,
) -> LaterBaseStatus
where
    F: FnMut(EntityKind, u32, u32) -> bool,
{
    let mut status = LaterBaseStatus::default();
    if !uses_current_jeffs_ai_policy(profile.id) {
        return status;
    }
    note_dry_wells(observation, &mut memory.later_bases);
    // `siteintel` (testing): Jeff's losses and the site scout, every decision.
    jeff_v1_1::later_intel::note(observation, memory, map_analysis);
    let v1_1 = is_jeff_v1_1(profile.id) && !jeff_v1_1::off("base3");
    memory.later_bases.v1_1 = v1_1;
    memory.later_bases.base_retry = v1_1 && !jeff_v1_1::off("baseretry");
    if v1_1 && !jeff_v1_1::off("steelunlock") {
        note_low_steel(observation, &mut memory.later_bases);
    }
    jeff_v1_1::third_base::note_bank(observation, memory, profile.id);
    if v1_1 {
        jeff_v1_1::third_base::note_natural_route(observation, memory, map_analysis);
    }
    let Some(expansion) = profile.expansion else {
        return status;
    };
    let Some(enemy_base) = facts.nearest_public_enemy_base else {
        return status;
    };
    let enemy = (enemy_base.x, enemy_base.y);
    let tick = observation.tick;
    if v1_1 && jeff_v1_1::third_base::site_retry() {
        let state = &mut memory.later_bases;
        let rejected_at = &state.rejected_at;
        let reject_ticks = &state.reject_ticks;
        state.rejected_sites.retain(|site| {
            rejected_at.get(site).is_none_or(|at| {
                let out = reject_ticks
                    .get(site)
                    .copied()
                    .unwrap_or(jeff_v1_1::third_base::SITE_REJECT_TICKS);
                tick.saturating_sub(*at) < out
            })
        });
    }

    refresh_guard_site(observation, memory, tick);

    let depots = facts.building_count(EntityKind::ResourceDepot);
    let natural_done = facts.complete_building_count(EntityKind::ResourceDepot) >= 2;
    // Jeff's AI V1.1 takes another base whenever its army and bank allow (`nowellgate`), rather
    // than base 4 and later only as a well of an older base runs dry, which kept a fixed count of
    // bases rather than as many as it could hold. Gated, ahead on the trade (`tradeexpand`) still
    // takes base 4 without waiting for a dry well.
    let ungated = memory.profile_id().is_some_and(is_jeff_v1_1) && !jeff_v1_1::off("nowellgate");
    let extra_base = usize::from(jeff_v1_1::trading_ahead(memory));
    // `fieldgate`: one base more when the fields are about to run short and the army can spare it.
    let field_due = jeff_v1_1::field_gate::base_due(observation, memory, BASE_MINING_RANGE_TILES);
    // `bankbase` (testing): Steel banked at `BANK_STEEL` for `BANK_TICKS` makes one more base due,
    // up to `BANK_BASE_MAX` Depots. Against Pressure AI V1.1 floated 650-750 Steel from 4:00 to 7:00
    // and held 3 Depots at 8:00 to Pressure's 4-5.
    let bank_due = v1_1
        && !jeff_v1_1::off("bankbase")
        && depots < BANK_BASE_MAX
        && jeff_v1_1::third_base::base_banked(observation, memory);
    let base_due = natural_done
        && (ungated
            || field_due
            || bank_due
            || depots < memory.later_bases.target_bases() + extra_base);
    if v1_1 {
        let counted = depots < memory.later_bases.target_bases() + extra_base;
        memory.jeff_v1_1.field_gate.wait = if !base_due {
            format!("nodue{depots}")
        } else if memory.later_bases.site.is_some() {
            format!("taking{depots}")
        } else if tick < memory.later_bases.retry_after_tick {
            format!("retry{depots}")
        } else {
            format!("{}{depots}", if counted { "count" } else { "field" })
        };
    }

    if base_due && memory.later_bases.site.is_none() && tick >= memory.later_bases.retry_after_tick
    {
        let free_tanks = free_tank_ids(observation, memory);
        let total_tanks = observation
            .owned
            .iter()
            .filter(|unit| unit.kind == EntityKind::Tank && unit.is_complete && unit.hp > 0)
            .count();
        let (steel, oil) = rts_rules::economy::cost(EntityKind::ResourceDepot);
        // The Crossroads push waits for six Tanks, so no push Tanks need covering first.
        let required_total_tanks =
            if defense::crossroads_wall_aware_approach_direction(observation).is_some() {
                CROSSROADS_REQUIRED_TOTAL_TANKS
            } else {
                REQUIRED_TOTAL_TANKS
            };
        // Jeff's AI V1.1 ahead on the trade needs fewer Tanks (`tradeexpand`).
        let required_total_tanks = jeff_v1_1::expansion_tanks(memory, required_total_tanks);
        let home = geometry::tile_center(observation.own_start_tile, observation.map.tile_size);
        let escort_ready =
            v1_1 && jeff_v1_1::third_base::escort(observation, memory, home).is_some();
        // The Rifleman opening (`riflenat`): a Tank and its Riflemen escort are all a later base
        // waits for, its Depot kept from the Riflemen like `depotsave`'s.
        let rifle_opening = jeff_v1_1::rifle_opening(profile.id);
        let save = !jeff_v1_1::off("depotsave") || rifle_opening;
        let army_ready = if v1_1 && save {
            // V1.1 saves the Depot's cost below (`depotsave`): an escort is all base 3 waits for.
            escort_ready
        } else if v1_1 {
            (total_tanks >= required_total_tanks
                || if jeff_v1_1::off("base3bank") {
                    jeff_v1_1::third_base::banked(observation, memory)
                } else {
                    jeff_v1_1::third_base::base_banked(observation, memory)
                })
                && escort_ready
        } else {
            total_tanks >= required_total_tanks
                // The two guards leave, so the home reserve must still be there after they go.
                && free_tanks.len()
                    >= REQUIRED_FREE_TANKS.max(GUARD_TANKS + memory.home_tank_reserve())
                && main_tank_ids(observation, memory).len() >= memory.home_tank_reserve()
        };
        // Jeff's AI V1.1 (`fastnat`) takes its third base without Tanks once the natural's gun line
        // holds, as soupman did against Pressure AI (3:50-4:16, guns going over as it went up);
        // V1.1 waited for five Tanks and placed it at 5:21-6:36.
        let army_ready = army_ready
            || (v1_1
                && depots == 2
                && escort_ready
                && jeff_v1_1::fast_third_ready(observation, profile.id));
        // `thirdnow` (testing): base 3 waits for neither the Tank line's cover nor the next Factory.
        let third_now = v1_1 && depots == 2 && !jeff_v1_1::off("thirdnow");
        let ready = army_ready
            && (third_now || jeff_v1_1::front_line::covers_next_base(memory, depots))
            && defense::local_defense_contact(observation).is_none()
            && observation.economy.steel >= steel
            && observation.economy.oil >= oil
            && (third_now || !factory_due);
        if v1_1 {
            let note = format!(
                "/n{}d{}e{}a{}f{}c{}m{}x{}",
                memory.jeff_v1_1.natural_on_route.map_or(9, u8::from),
                memory.jeff_v1_1.natural_route_tiles.unwrap_or(999),
                u8::from(escort_ready),
                u8::from(army_ready),
                u8::from(jeff_v1_1::front_line::covers_next_base(memory, depots)),
                u8::from(defense::local_defense_contact(observation).is_none()),
                u8::from(observation.economy.steel >= steel && observation.economy.oil >= oil),
                u8::from(!factory_due)
            );
            memory.jeff_v1_1.field_gate.wait.push_str(&note);
            if !escort_ready {
                let debug = jeff_v1_1::third_base::escort_debug(observation, memory);
                memory.jeff_v1_1.field_gate.wait.push_str(&format!("/E{debug}"));
            }
        }
        // V1.1 keeps the Depot's cost aside once an escort is free and the bases are quiet, so
        // Tanks and Barracks do not spend it first: on The River V1.1 held two bases all game with
        // under 250 Steel in the bank while Pressure AI took five.
        // Ungated, a next base is always due: its Oil is kept back only once the army is ready
        // for it, or it would sit out of the Tanks' reach all game.
        if escort_ready && !ready && (!ungated || army_ready) {
            let quiet = defense::local_defense_contact(observation).is_none() && !factory_due;
            let steel_kept = if save && quiet { steel } else { 0 };
            actions.holdback_resources(steel_kept, oil);
        }
        // `latesave` (testing): with three bases down and Jeff's fields under `lsfrac` (0.8) of their
        // peak, a due base keeps its Depot's cost aside before an escort is free. Late on the Depot's
        // cost was short in 99% of the samples with a base due and none taken (games past 14:00,
        // fresh seeds and the 720-game baseline): the cost was only kept once an escort was free, so
        // the Riflemen and Tanks the escort waited on spent it first, and Jeff's extractors ran from
        // ~29 at 10:00 to 0 by 18:00 while the AIs still mined 14-16.
        if v1_1
            && !jeff_v1_1::off("latesave")
            && !escort_ready
            && !ready
            && depots >= 3
            && memory
                .jeff_v1_1
                .field_gate
                .declining(jeff_v1_1::param("lsfrac", 0.8))
            && defense::local_defense_contact(observation).is_none()
        {
            actions.holdback_resources(steel, oil);
            memory.jeff_v1_1.field_gate.wait.push_str("/LS");
        }
        if ready {
            let resources = expansion::expansion_candidate_resources(observation);
            let rejected = memory.later_bases.rejected_sites.clone();
            let radius = rejected_radius(&memory.later_bases);
            // `baseretry`: while a base is ruled out, no site at least as far toward the enemy is
            // tried either. Counting per base alone sent the next try to the other contested base
            // or the enemy's own (Schone Tage vs Pressure AI: enemy-side picks 1 -> 8, guards lost
            // 37 -> 45); Jeff waits for the base he could not hold instead.
            let ts = observation.map.tile_size.max(1) as f32;
            let own = observation.own_start_tile;
            let foe = (enemy.0 / ts, enemy.1 / ts);
            let exposure = |tile: (u32, u32)| {
                let to_own = (tile.0 as f32 - own.0 as f32).det_hypot(tile.1 as f32 - own.1 as f32);
                let to_foe = (tile.0 as f32 - foe.0).det_hypot(tile.1 as f32 - foe.1);
                to_own / (to_own + to_foe).max(1.0)
            };
            let ceiling = if memory.later_bases.base_retry {
                rejected.iter().map(|site| exposure(*site)).reduce(f32::min)
            } else {
                None
            };
            let route =
                map_analysis.and_then(|analysis| analysis.base_route_tiles(observation.player_id));
            // `sitesafe` (testing): a site within `SAFE_ROUTE_TILES` of the enemy's way in costs
            // `SAFE_ROUTE_SCALE` times the head start.
            let site_safe = v1_1 && !jeff_v1_1::off("sitesafe");
            // `basewait` (testing): no site with enemy fighters seen near it lately.
            let base_wait = v1_1 && !jeff_v1_1::off("basewait");
            let enemy_near = |x: u32, y: u32| {
                base_wait
                    && building_center((x, y), EntityKind::ResourceDepot, observation.map.tile_size)
                        .is_some_and(|center| enemies_near_site(observation, memory, center))
            };
            // `sitealt` (testing): a base given up `SITEALT_TRIES` times is passed over while any
            // other site will do. Wald des Todes vs Pressure AI from the top right as player 2:
            // the third went back to the base on Pressure's way in six times, 4:31-8:54.
            let worn_bases: Vec<(u32, u32)> = if v1_1 && !jeff_v1_1::off("sitealt") {
                memory
                    .later_bases
                    .abandons
                    .iter()
                    .filter(|(_, tries)| **tries >= SITEALT_TRIES)
                    .map(|(base, _)| *base)
                    .collect()
            } else {
                Vec::new()
            };
            // `siteintel` (testing): bases 4 and later pass over held and far-side sites.
            let intel = if depots >= 3 {
                jeff_v1_1::later_intel::view(observation, memory, enemy)
            } else {
                None
            };
            let mut site = None;
            for avoid_worn in [true, false] {
                if !avoid_worn && (site.is_some() || worn_bases.is_empty()) {
                    break;
                }
                site = expansion::defensible_expansion_depot_site_adjusted(
                    observation,
                    map_analysis,
                    expansion,
                    EntityKind::ResourceDepot,
                    &resources,
                    &mut |kind, x, y| {
                        !site_is_rejected(&rejected, (x, y), radius)
                            && ceiling.is_none_or(|c| exposure((x, y)) < c - EXPOSURE_MARGIN)
                            && !enemy_near(x, y)
                            && intel.as_ref().is_none_or(|view| view.allows((x, y)))
                            && !(avoid_worn
                                && worn_bases
                                    .iter()
                                    .any(|base| tiles_within(*base, (x, y), BASE_CLUSTER_TILES)))
                            && placeable(kind, x, y)
                    },
                    |tile| {
                        if site_safe {
                            return route_exposure_penalty_within(
                                observation,
                                route,
                                tile,
                                SAFE_ROUTE_TILES,
                            ) * SAFE_ROUTE_SCALE;
                        }
                        let scale = if v1_1 {
                            jeff_v1_1::third_base::ROUTE_PENALTY_SCALE
                        } else {
                            1
                        };
                        route_exposure_penalty(observation, route, tile) * scale
                    },
                );
            }
            let site_center = site.and_then(|site| {
                building_center(site, EntityKind::ResourceDepot, observation.map.tile_size)
            });
            if site.is_none() && intel.is_some() {
                jeff_v1_1::later_intel::note_skip(memory);
            }
            // `siteintel` (testing): a site no Jeff unit has seen lately gets a scout first.
            let vetted = match (site, site_center) {
                (Some(site), Some(center)) if intel.is_some() => {
                    jeff_v1_1::later_intel::vet(observation, memory, site, center)
                }
                _ => true,
            };
            if !vetted {
                memory.jeff_v1_1.field_gate.wait.push_str("/scout");
            }
            if let (true, Some((site, site_center))) = (vetted, site.zip(site_center)) {
                let state = &mut memory.later_bases;
                state.site = Some(site);
                state.guard_site = Some(site);
                state.guard_site_built = false;
                state.staging_since = Some(tick);
                state.build_attempt_tick = None;
                state.guard_release_tick = None;
                select_guards(observation, memory, site_center);
            } else if v1_1 && vetted {
                memory.jeff_v1_1.field_gate.wait.push_str("/nosite");
            }
            if let (true, Some(site)) = (v1_1, memory.later_bases.site) {
                memory.jeff_v1_1.field_gate.note_abandon("pick", site, tick);
            }
        }
    }

    let Some(guard_site) = memory.later_bases.guard_site else {
        memory.later_bases.guards.clear();
        return status;
    };
    let Some(site_center) = building_center(
        guard_site,
        EntityKind::ResourceDepot,
        observation.map.tile_size,
    ) else {
        return status;
    };
    // `escnest` (testing): an escort still walking with Riflemen swaps them for free Tanks once
    // enemy infantry holds the site (see `third_base::nest_escort`); the Riflemen go back.
    if memory.later_bases.v1_1 && memory.later_bases.site.is_some() {
        let has_rifles = memory.later_bases.guards.iter().any(|id| {
            observation
                .owned
                .iter()
                .any(|unit| unit.id == *id && unit.kind == EntityKind::Rifleman && unit.hp > 0)
        });
        if has_rifles {
            if let Some(tanks) = jeff_v1_1::third_base::nest_escort(observation, memory, site_center) {
                let state = &mut memory.later_bases;
                state.guards_start = tanks.len();
                state.guards_dead = 0;
                state.guard_tanks = tanks.iter().copied().collect();
                state.guards = tanks;
            }
        }
    }
    if drop_lost_guards(observation, memory, site_center) {
        if let Some(site) = memory.later_bases.site {
            // A guard died before the Depot went down, so the site is contested. Replacing it
            // would feed Tanks one at a time into whatever killed it; back off and retry later.
            memory
                .jeff_v1_1
                .field_gate
                .note_abandon("guard", site, tick);
            let state = &mut memory.later_bases;
            let reject = note_site_failure(state, site);
            abandon_site(state, site, tick, reject);
            return status;
        }
    }
    // V1.1's infantry escort stands in a line, one post each.
    let escort = memory.later_bases.guards.len();
    let slots = if escort > GUARD_TANKS {
        jeff_v1_1::third_base::escort_posts(observation, map_analysis, site_center, enemy, escort)
    } else {
        guard_post_slots(observation, map_analysis, site_center, enemy)
    };
    status.guard_posts = memory
        .later_bases
        .guards
        .iter()
        .copied()
        .zip(slots.iter().copied())
        .collect();
    if memory.later_bases.v1_1
        && escort > GUARD_TANKS
        && !jeff_v1_1::off("esctank")
        && !jeff_v1_1::third_base::enemy_armor_near(observation, site_center)
    {
        jeff_v1_1::third_base::tank_behind_rifles(
            observation,
            map_analysis,
            site_center,
            enemy,
            &mut status.guard_posts,
        );
    }

    let Some(site) = memory.later_bases.site else {
        // The Depot exists; the guards only cover it until release.
        return status;
    };
    // New Tanks and Riflemen gather on the guards rather than at home while the site is taken.
    status.rally = slots.first().copied();
    let ts = observation.map.tile_size as f32;
    let staging_since = memory.later_bases.staging_since.unwrap_or(tick);
    let staged_for = tick.saturating_sub(staging_since);

    if staged_for >= SITE_GIVE_UP_TICKS {
        memory
            .jeff_v1_1
            .field_gate
            .note_abandon("stale", site, tick);
        abandon_site(&mut memory.later_bases, site, tick, true);
        return status;
    }
    if let Some(attempt) = memory.later_bases.build_attempt_tick {
        let order_pending = observation.pending_builds.iter().any(|intent| {
            intent.kind == EntityKind::ResourceDepot && (intent.tile_x, intent.tile_y) == site
        });
        if !order_pending && tick.saturating_sub(attempt) >= BUILD_START_TIMEOUT_TICKS {
            memory.jeff_v1_1.field_gate.note_abandon("drop", site, tick);
            let state = &mut memory.later_bases;
            if note_site_failure(state, site) {
                abandon_site(state, site, tick, true);
            } else {
                // Most drops are a builder retreating after taking fire. Keep the site, let the
                // guards settle again, and send the next order under their cover.
                state.build_attempt_tick = None;
                state.staging_since = Some(tick);
            }
            return status;
        }
        if order_pending {
            // The simulation charges the Depot when its foundation goes down, not when it is
            // ordered: keep the cost banked while the builder walks, or it is spent on the way.
            let (steel, oil) = rts_rules::economy::cost(EntityKind::ResourceDepot);
            actions.holdback_resources(steel, oil);
            return status;
        }
    }

    let guards_arrived = status.guard_posts.iter().all(|(guard, slot)| {
        observation.owned.iter().any(|unit| {
            unit.id == *guard
                && dist2(unit.x, unit.y, slot.0, slot.1) <= squared(GUARD_ARRIVAL_TILES * ts)
        })
    });
    let contested = observation.visible_enemies.iter().any(|enemy| {
        enemy.hp > 0
            && (enemy.kind.is_unit() || enemy.kind.is_building())
            && dist2(enemy.x, enemy.y, site_center.0, site_center.1)
                < squared(SITE_CONTESTED_TILES * ts)
    });
    // The builder crosses the base to reach the site, and a worker hit on the way retreats and
    // drops its order, so an enemy inside the base also holds the order back.
    let base_quiet = defense::local_defense_contact(observation).is_none();
    // `basewait` (testing): the order also waits while enemy fighters were seen near the site
    // lately; the stale timeout still gives the site up.
    let waiting = memory.later_bases.v1_1
        && !jeff_v1_1::off("basewait")
        && enemies_near_site(observation, memory, site_center);
    let may_build = !contested
        && !waiting
        && base_quiet
        && (guards_arrived || staged_for >= STAGING_TIMEOUT_TICKS);
    if may_build
        && actions::try_build_at(
            actions,
            builder_pools,
            EntityKind::ResourceDepot,
            site.0,
            site.1,
        )
        .is_some()
    {
        memory.later_bases.build_attempt_tick = Some(tick);
        status.intents.push(AiIntent::Build {
            kind: EntityKind::ResourceDepot,
        });
        return status;
    }
    // Keep the Depot's cost banked while the guards move up, so Riflemen and other spending do
    // not keep pushing the order back.
    let (steel, oil) = rts_rules::economy::cost(EntityKind::ResourceDepot);
    actions.holdback_resources(steel, oil);
    status
}

/// Tanks this close to the HQ count toward the main's reserve.
const MAIN_GARRISON_RADIUS_TILES: f32 = 16.0;

/// A later base this close to the enemy's route to the main stands on its way in, and every attack
/// passes it. On Classic the third base went 3 tiles from that route and cost 7 Tanks and the Depot
/// within 1,700 ticks; every other map's third base lies 21-62 tiles off it.
const ROUTE_EXPOSURE_TILES: f32 = 8.0;
/// Taken off such a site's score (tiles of walking head start), so a site off the route is preferred
/// unless it gives up more head start than that.
const ROUTE_EXPOSURE_PENALTY: i32 = 60;

/// `sitesafe` (testing): the wider reach of the enemy's way in, and the heavier penalty. Bases on
/// the enemy's way died fast against Pressure AI: Wald des Todes (49,86) 7-28 s after finishing,
/// Open Basin (77,116) 5 of 5 within about 1:40.
const SAFE_ROUTE_TILES: f32 = 16.0;
const SAFE_ROUTE_SCALE: i32 = 4;

/// `basewait` (testing): enemy fighters worth this much, seen this close to a site within the last
/// `BASE_WAIT_TICKS`, keep a later base off it.
const BASE_WAIT_VALUE: u32 = 300;
const BASE_WAIT_TILES: f32 = 20.0;
const BASE_WAIT_TICKS: u32 = config::TICK_HZ * 45;

fn enemies_near_site(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    center: (f32, f32),
) -> bool {
    let ts = observation.map.tile_size as f32;
    jeff_v1_1::push::value_seen_near(
        memory,
        center,
        BASE_WAIT_TILES * ts,
        observation.tick.saturating_sub(BASE_WAIT_TICKS),
    ) >= BASE_WAIT_VALUE
}

fn route_exposure_penalty(
    observation: &AiObservation,
    route: Option<&[crate::ai_core::map_analysis::AiTile]>,
    tile: (u32, u32),
) -> i32 {
    route_exposure_penalty_within(observation, route, tile, ROUTE_EXPOSURE_TILES)
}

fn route_exposure_penalty_within(
    observation: &AiObservation,
    route: Option<&[crate::ai_core::map_analysis::AiTile]>,
    tile: (u32, u32),
    tiles: f32,
) -> i32 {
    let Some(center) = building_center(tile, EntityKind::ResourceDepot, observation.map.tile_size)
    else {
        return 0;
    };
    let ts = observation.map.tile_size.max(1) as f32;
    let exposed = route.is_some_and(|route| {
        route.iter().any(|step| {
            dist2(
                (step.x as f32 + 0.5) * ts,
                (step.y as f32 + 0.5) * ts,
                center.0,
                center.1,
            ) <= squared(tiles * ts)
        })
    });
    if exposed {
        -ROUTE_EXPOSURE_PENALTY
    } else {
        0
    }
}

/// Tanks at the main: near the HQ or at the home post, and neither pushing nor guarding a new base.
/// The home Tank counts. Tanks left at other bases do not: in one lost game nine Tanks were "home"
/// by count, two of them at the main, and four AI 2.1 Tanks walked in to the HQ.
pub(super) fn main_tank_ids(observation: &AiObservation, memory: &AiDecisionMemory) -> Vec<u32> {
    let ts = observation.map.tile_size as f32;
    let hq = geometry::tile_center(observation.own_start_tile, observation.map.tile_size);
    let radius2 = squared(MAIN_GARRISON_RADIUS_TILES * ts);
    free_tank_ids(observation, memory)
        .into_iter()
        .filter(|id| !memory.later_bases.guards.contains(id))
        .filter(|id| {
            observation.owned.iter().any(|unit| {
                unit.id == *id
                    && (dist2(unit.x, unit.y, hq.0, hq.1) <= radius2
                        || memory
                            .home_post
                            .is_some_and(|post| post.contains(observation, (unit.x, unit.y))))
            })
        })
        .collect()
}

/// While the main is short of its Tank reserve, idle Tanks elsewhere that are not pushing,
/// guarding a new base, covering the natural (`keep_out`) or answering a raid (`claimed`) head
/// back to it, nearest first. Released guards and Tanks rallied to a new base otherwise stay there.
pub(super) fn recall_tanks_to_main(
    actions: &mut AiActionContext<'_>,
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    claimed: &BTreeSet<u32>,
    keep_out: Option<u32>,
) -> Vec<u32> {
    // Jeff's AI V1.1's base lines split its resting Tanks over its bases.
    if memory.later_bases.v1_1 && !jeff_v1_1::off("linetanks") {
        return Vec::new();
    }
    // Its stations hold the bases' Tanks, the main's among them (`stations`).
    if jeff_v1_1::stations::on(memory) {
        return Vec::new();
    }
    let at_main = main_tank_ids(observation, memory);
    let short = memory.home_tank_reserve().saturating_sub(at_main.len());
    if short == 0 {
        return Vec::new();
    }
    let hq = geometry::tile_center(observation.own_start_tile, observation.map.tile_size);
    // They go to the home post, where the home Tanks stand, rather than to the HQ.
    let home = memory.home_post.map_or(hq, |post| post.center());
    // Jeff's AI V1.1's line and home guard Tanks hold their posts (`tug`): called home, they
    // drove between the two every decision.
    let tug = memory.profile_id().is_some_and(is_jeff_v1_1) && !jeff_v1_1::off("tug");
    let mut away: Vec<&AiEntitySummary> = free_tank_ids(observation, memory)
        .into_iter()
        .filter(|id| {
            !at_main.contains(id)
                && !memory.later_bases.guards.contains(id)
                && Some(*id) != keep_out
                && !claimed.contains(id)
                && !(tug
                    && (memory.jeff_v1_1.front_line.holds(*id)
                        || memory.jeff_v1_1.home_guard.holds(*id)))
        })
        .filter_map(|id| observation.owned.iter().find(|unit| unit.id == id))
        .filter(|unit| unit.is_complete && unit.hp > 0 && unit.state == AiEntityState::Idle)
        .collect();
    away.sort_by(|left, right| {
        dist2(left.x, left.y, hq.0, hq.1)
            .total_cmp(&dist2(right.x, right.y, hq.0, hq.1))
            .then_with(|| left.id.cmp(&right.id))
    });
    actions::move_units(
        actions,
        away.iter().take(short).map(|unit| unit.id),
        home.0,
        home.1,
    )
    .unwrap_or_default()
}

/// Tanks that are not part of a push. The home Tank counts: it is at home, not pushing.
fn free_tank_ids(observation: &AiObservation, memory: &AiDecisionMemory) -> Vec<u32> {
    observation
        .owned
        .iter()
        .filter(|unit| unit.kind == EntityKind::Tank && unit.is_complete && unit.hp > 0)
        .filter(|unit| {
            !memory.containment.active_tanks.contains(&unit.id)
                && !memory.containment.opening_tanks.contains(&unit.id)
                // The trap breach's Tanks hold their concave; they are not called home.
                && !memory.trap_breach.is_reserved(unit.id)
                && !memory.third_pressure.is_reserved(unit.id)
                && !memory.jeff_v1_1.tank_raid.holds(unit.id)
        })
        .map(|unit| unit.id)
        .collect()
}

/// Once a Depot stands on the guarded site, stop taking it and start the release countdown.
fn refresh_guard_site(observation: &AiObservation, memory: &mut AiDecisionMemory, tick: u32) {
    let mut lost = false;
    let state = &mut memory.later_bases;
    let Some(guard_site) = state.guard_site else {
        return;
    };
    let depot = observation.owned.iter().find(|entity| {
        entity.kind == EntityKind::ResourceDepot
            && entity.hp > 0
            && building_center(
                guard_site,
                EntityKind::ResourceDepot,
                observation.map.tile_size,
            )
            .is_some_and(|center| {
                dist2(entity.x, entity.y, center.0, center.1)
                    <= squared(observation.map.tile_size as f32)
            })
    });
    if let Some(depot) = depot {
        // The foundation exists: the order worked, so stop staging this site.
        state.site = None;
        state.staging_since = None;
        state.build_attempt_tick = None;
        state.guard_site_built = true;
        if depot.is_complete && state.guard_release_tick.is_none() {
            // `basehold` (testing): the escort stays `BASE_HOLD_TICKS` with the new base.
            let hold = if state.v1_1 && !jeff_v1_1::off("basehold") {
                BASE_HOLD_TICKS
            } else {
                GUARD_AFTER_COMPLETE_TICKS
            };
            state.guard_release_tick = Some(tick.saturating_add(hold));
        }
    } else if state.guard_site_built {
        lost = true;
        // The Depot was destroyed while still covered. The base is due again, but not at once:
        // whatever killed it is probably still there, and a second loss rules the site out.
        if note_site_failure(state, guard_site) || rejects_first_failure(state) {
            reject_site(state, guard_site, tick);
        }
        state.retry_after_tick = tick.saturating_add(retry_ticks(state));
        state.guard_site_built = false;
    }
    if state.site.is_none()
        && (depot.is_none()
            || state
                .guard_release_tick
                .is_some_and(|release| tick >= release))
    {
        // Released after cover time, or the Depot was lost; a lost base is simply due again.
        state.guard_site = None;
        state.guard_release_tick = None;
        state.guard_site_built = false;
        state.guards.clear();
    }
    if lost {
        memory
            .jeff_v1_1
            .field_gate
            .note_abandon("lost", guard_site, tick);
    }
}

/// Count a dropped order or destroyed Depot at a site; true once the site should be rejected.
/// With `baseretry` the count is the base's: any earlier site within `BASE_CLUSTER_TILES`.
fn note_site_failure(state: &mut LaterBases, site: (u32, u32)) -> bool {
    let key = if state.base_retry {
        base_key(state.site_failures.keys().copied(), site)
    } else {
        site
    };
    let failures = state.site_failures.entry(key).or_insert(0);
    *failures = failures.saturating_add(1);
    *failures >= MAX_SITE_FAILURES
}

/// The first of `keys` within `BASE_CLUSTER_TILES` of `site`, or `site` itself.
fn base_key(keys: impl Iterator<Item = (u32, u32)>, site: (u32, u32)) -> (u32, u32) {
    keys.into_iter()
        .find(|key| tiles_within(*key, site, BASE_CLUSTER_TILES))
        .unwrap_or(site)
}

fn tiles_within(a: (u32, u32), b: (u32, u32), radius: f32) -> bool {
    let dx = a.0 as f32 - b.0 as f32;
    let dy = a.1 as f32 - b.1 as f32;
    dx * dx + dy * dy <= squared(radius)
}

/// How far a rejected site rules out its neighbours: the whole base with `baseretry`.
fn rejected_radius(state: &LaterBases) -> f32 {
    if state.base_retry {
        BASE_CLUSTER_TILES
    } else {
        REJECTED_SITE_RADIUS_TILES
    }
}

fn site_is_rejected(rejected: &BTreeSet<(u32, u32)>, tile: (u32, u32), radius: f32) -> bool {
    rejected
        .iter()
        .any(|site| tiles_within(*site, tile, radius))
}

/// Move each guard to its slot and hold it there. These go out as ordinary moves, not staging:
/// the live adapter sends a unit only its first staging order, which would strand a Tank that
/// was staged elsewhere earlier. Guards local defense claimed this decision are left to it.
pub(super) fn issue_guard_orders(
    actions: &mut AiActionContext<'_>,
    observation: &AiObservation,
    memory: &mut AiDecisionMemory,
    guard_posts: &[(u32, (f32, f32))],
    claimed_by_defense: &BTreeSet<u32>,
) -> Vec<u32> {
    let ts = observation.map.tile_size as f32;
    let tick = observation.tick;
    let state = &mut memory.later_bases;
    let posted: BTreeSet<u32> = guard_posts.iter().map(|(guard, _)| *guard).collect();
    state.guards_holding.retain(|guard| posted.contains(guard));
    state
        .guard_order_tick
        .retain(|guard, _| posted.contains(guard));
    let mut ordered = Vec::new();
    for &(guard, slot) in guard_posts {
        let Some(unit) = observation.owned.iter().find(|unit| unit.id == guard) else {
            continue;
        };
        if claimed_by_defense.contains(&guard) {
            // Whatever defense ordered replaces the hold; re-hold after it lets go.
            state.guards_holding.remove(&guard);
            continue;
        }
        let at_slot = dist2(unit.x, unit.y, slot.0, slot.1) <= squared(GUARD_ARRIVAL_TILES * ts);
        if at_slot {
            if !state.guards_holding.contains(&guard) || unit.state == AiEntityState::Move {
                if let Some(units) = actions::hold_position_units(actions, [guard]) {
                    ordered.extend(units);
                }
                state.guards_holding.insert(guard);
            }
            continue;
        }
        state.guards_holding.remove(&guard);
        let refresh_due = state
            .guard_order_tick
            .get(&guard)
            .is_none_or(|last| tick.saturating_sub(*last) >= GUARD_REORDER_TICKS);
        if unit.state != AiEntityState::Move || refresh_due {
            if let Some(units) = actions::move_units(actions, [guard], slot.0, slot.1) {
                ordered.extend(units);
            }
            state.guard_order_tick.insert(guard, tick);
        }
    }
    ordered
}

/// How long after a failed or lost base the next is taken: V1.1 tries the next site sooner.
fn retry_ticks(state: &LaterBases) -> u32 {
    if state.v1_1 {
        jeff_v1_1::third_base::RETRY_TICKS
    } else {
        SITE_RETRY_COOLDOWN_TICKS
    }
}

/// V1.1 rules a site out on its first failure, unless `siteretry` counts failures as V1.0 does.
fn rejects_first_failure(state: &LaterBases) -> bool {
    state.v1_1 && !jeff_v1_1::third_base::site_retry()
}

fn reject_site(state: &mut LaterBases, site: (u32, u32), tick: u32) {
    state.rejected_sites.insert(site);
    state.rejected_at.insert(site, tick);
    if state.base_retry {
        // A base ruled out again stays out twice as long each time.
        let key = base_key(state.base_rejections.keys().copied(), site);
        let count = state.base_rejections.entry(key).or_insert(0);
        let most = crate::ai_core::profiles::jeff_v1_1_param("brdbl")
            .map_or(MAX_REJECT_DOUBLINGS, |v| v.max(0.0) as u32);
        let doublings = (*count).min(most);
        *count = count.saturating_add(1);
        let out = jeff_v1_1::third_base::SITE_REJECT_TICKS.saturating_mul(1 << doublings);
        state.reject_ticks.insert(site, out);
    }
}

/// Give up on a site for now: release the guards and wait out the cooldown. A rejected site is
/// never chosen again (V1.1 with `siteretry`: not for `SITE_REJECT_TICKS`); V1.1 without it
/// rejects every site it gives up, and tries the next.
fn abandon_site(state: &mut LaterBases, site: (u32, u32), tick: u32, reject: bool) {
    if state.v1_1 {
        // `sitealt`: tries given up per base (keyed by its first given-up tile).
        let key = base_key(state.abandons.keys().copied(), site);
        let tries = state.abandons.entry(key).or_insert(0);
        *tries = tries.saturating_add(1);
    }
    if reject || rejects_first_failure(state) {
        reject_site(state, site, tick);
    }
    state.retry_after_tick = tick.saturating_add(retry_ticks(state));
    state.site = None;
    state.guard_site = None;
    state.guard_site_built = false;
    state.staging_since = None;
    state.build_attempt_tick = None;
    state.guard_release_tick = None;
    state.guards.clear();
}

/// Drop guards that died or became the home Tank; true when the losses mean the site is contested:
/// one dead guard, or under V1.1's `guardloss` a dead guard Tank or `GUARD_LOSS_SHARE` of the
/// escort.
fn drop_lost_guards(
    observation: &AiObservation,
    memory: &mut AiDecisionMemory,
    site_center: (f32, f32),
) -> bool {
    // V1.1's escort may be infantry.
    let any_kind = memory.later_bases.v1_1;
    let alive: BTreeSet<u32> = observation
        .owned
        .iter()
        .filter(|unit| (unit.kind == EntityKind::Tank || any_kind) && unit.hp > 0)
        .map(|unit| unit.id)
        .collect();
    let home_tank = memory.home_defensive_tank;
    // `guardnear` (testing): remember where each guard was last seen, so a guard that died away
    // from the site (63% of the 720-game baseline's guard give-ups: 78 at Jeff's own main, 121 in
    // his half) does not give the site up.
    let near_rule = memory.later_bases.v1_1 && !jeff_v1_1::off("guardnear");
    if near_rule {
        let seen = &mut memory.jeff_v1_1.field_gate.guard_seen;
        for unit in observation.owned.iter().filter(|unit| unit.hp > 0) {
            if memory.later_bases.guards.contains(&unit.id) {
                seen.insert(unit.id, (unit.x.round() as i32, unit.y.round() as i32));
            }
        }
    }
    let state = &mut memory.later_bases;
    let dead: Vec<u32> = state
        .guards
        .iter()
        .copied()
        .filter(|id| !alive.contains(id))
        .collect();
    state.guards.retain(|id| alive.contains(id));
    state.guards.retain(|id| Some(*id) != home_tank);
    if dead.is_empty() {
        return false;
    }
    if near_rule {
        let ts = observation.map.tile_size as f32;
        let radius = jeff_v1_1::param("gnr", 20.0) * ts;
        let seen = &mut memory.jeff_v1_1.field_gate.guard_seen;
        // A guard never seen alive counts as near.
        let near = dead.iter().any(|id| {
            seen.get(id).is_none_or(|at| {
                dist2(at.0 as f32, at.1 as f32, site_center.0, site_center.1) <= radius * radius
            })
        });
        for id in &dead {
            seen.remove(id);
        }
        if !near {
            return false;
        }
    }
    let state = &mut memory.later_bases;
    // `guardodds` (testing): a dead guard gives the site up only while the enemy fighters in sight
    // near it outweigh the escort left (`push::unit_value`), or once half the escort is dead. On
    // Wald des Todes as player 2 against Pressure AI the third's escort killed three of Pressure's
    // first five there and lost one Rifleman to a Panzerfaust, and the site was given up, twice a
    // game, in all ten games; Jeff stayed on two bases while Pressure took four by 6:30.
    if state.v1_1 && !jeff_v1_1::off("guardodds") {
        state.guards_dead += dead.len();
        if state.guards_dead * 2 >= state.guards_start.max(1) {
            return true;
        }
        let ts = observation.map.tile_size as f32;
        let radius = jeff_v1_1::param("gor", 16.0) * ts;
        let ours: u32 = observation
            .owned
            .iter()
            .filter(|unit| state.guards.contains(&unit.id) && unit.hp > 0)
            .map(|unit| jeff_v1_1::push::unit_value(unit.kind))
            .sum();
        let theirs: u32 = observation
            .visible_enemies
            .iter()
            .filter(|enemy| {
                enemy.hp > 0
                    && enemy.kind.is_unit()
                    && !matches!(enemy.kind, EntityKind::Worker | EntityKind::Golem)
                    && dist2(enemy.x, enemy.y, site_center.0, site_center.1) <= radius * radius
            })
            .map(|enemy| jeff_v1_1::push::unit_value(enemy.kind))
            .sum();
        return theirs as f32 >= ours as f32 * jeff_v1_1::param("goq", 1.0);
    }
    if !(state.v1_1 && !jeff_v1_1::off("guardloss")) {
        return true;
    }
    state.guards_dead += dead.len();
    dead.iter().any(|id| state.guard_tanks.contains(id))
        || state.guards_dead as f32 >= GUARD_LOSS_SHARE * state.guards_start as f32
}

/// Pick the two Tanks nearest the site that neither the push nor home defense is using. Guards are
/// chosen once per site: losses are not replaced, because that would send Tanks in one at a time.
fn select_guards(observation: &AiObservation, memory: &mut AiDecisionMemory, site: (f32, f32)) {
    if memory.later_bases.v1_1 {
        let escort = jeff_v1_1::third_base::nest_escort(observation, memory, site)
            .or_else(|| jeff_v1_1::third_base::escort(observation, memory, site))
            .unwrap_or_default();
        let state = &mut memory.later_bases;
        state.guards_start = escort.len();
        state.guards_dead = 0;
        state.guard_tanks = observation
            .owned
            .iter()
            .filter(|unit| unit.kind == EntityKind::Tank && escort.contains(&unit.id))
            .map(|unit| unit.id)
            .collect();
        state.guards = escort;
        return;
    }
    let home_tank = memory.home_defensive_tank;
    let mut candidates: Vec<&AiEntitySummary> = observation
        .owned
        .iter()
        .filter(|unit| unit.kind == EntityKind::Tank && unit.is_complete && unit.hp > 0)
        .filter(|unit| {
            Some(unit.id) != home_tank
                && !memory.containment.active_tanks.contains(&unit.id)
                && !memory.containment.opening_tanks.contains(&unit.id)
        })
        .collect();
    candidates.sort_by(|left, right| {
        dist2(left.x, left.y, site.0, site.1)
            .total_cmp(&dist2(right.x, right.y, site.0, site.1))
            .then_with(|| left.id.cmp(&right.id))
    });
    memory.later_bases.guards = candidates
        .iter()
        .take(GUARD_TANKS)
        .map(|unit| unit.id)
        .collect();
}

/// Guard slots in front of the site, pulled back toward the site until the ground is open.
fn guard_post_slots(
    observation: &AiObservation,
    map_analysis: Option<&AiMapAnalysis>,
    site: (f32, f32),
    enemy: (f32, f32),
) -> Vec<(f32, f32)> {
    let ts = observation.map.tile_size as f32;
    let direction = normalized_direction(site, enemy).unwrap_or((0.0, 1.0));
    let lateral = (-direction.1, direction.0);
    let mut slots = Vec::new();
    for side in [1.0, -1.0] {
        let mut chosen = None;
        let mut distance = GUARD_POST_TILES;
        while distance >= 2.0 {
            let point = clamp_to_map(
                (
                    site.0 + (direction.0 * distance + lateral.0 * side * GUARD_LATERAL_TILES) * ts,
                    site.1 + (direction.1 * distance + lateral.1 * side * GUARD_LATERAL_TILES) * ts,
                ),
                observation.map,
            );
            if defense::defensive_position_is_open(observation, map_analysis, point.0, point.1) {
                chosen = Some(point);
                break;
            }
            distance -= 1.0;
        }
        slots.push(chosen.unwrap_or(site));
    }
    slots
}

/// Jeff's AI V1.1: a base with half its Steel mined unlocks one more base, as a dry oil well does.
/// The main's first Steel Mine ran dry at 6:57 in every one of eight games against Pressure AI,
/// with no base yet taken to replace it; Pressure stood on five by then.
fn note_low_steel(observation: &AiObservation, state: &mut LaterBases) {
    let ts = observation.map.tile_size as f32;
    for node in observation
        .resources
        .iter()
        .filter(|node| node.kind == EntityKind::Steel)
    {
        let at = (node.x.round() as i32, node.y.round() as i32);
        let entry = state
            .steel_start
            .entry(node.id)
            .or_insert((node.remaining, at));
        entry.0 = entry.0.max(node.remaining);
    }
    for depot in observation
        .owned
        .iter()
        .filter(|unit| unit.kind == EntityKind::ResourceDepot && unit.is_complete && unit.hp > 0)
    {
        let (mut start, mut left) = (0_u64, 0_u64);
        for (id, (full, at)) in &state.steel_start {
            if dist2(at.0 as f32, at.1 as f32, depot.x, depot.y)
                > squared(BASE_MINING_RANGE_TILES * ts)
            {
                continue;
            }
            start += u64::from(*full);
            left += observation
                .resources
                .iter()
                .find(|node| node.id == *id)
                .map_or(0, |node| u64::from(node.remaining));
        }
        if start > 0 && left * 2 < start {
            state.unlocking_depots.insert(depot.id);
        }
    }
}

/// Record live readings of the wells under Jeff's Pump Jacks, and mark a base the first time one
/// of its wells is about to run dry.
fn note_dry_wells(observation: &AiObservation, state: &mut LaterBases) {
    let ts = observation.map.tile_size as f32;
    let depots: Vec<&AiEntitySummary> = observation
        .owned
        .iter()
        .filter(|entity| entity.kind == EntityKind::ResourceDepot && entity.is_complete)
        .filter(|entity| entity.hp > 0)
        .collect();
    for pump in observation
        .owned
        .iter()
        .filter(|entity| entity.kind == EntityKind::PumpJack && entity.is_complete && entity.hp > 0)
    {
        let Some(well) = observation.resources.iter().find(|resource| {
            resource.kind == EntityKind::Oil
                && dist2(resource.x, resource.y, pump.x, pump.y) <= squared(ts)
        }) else {
            continue;
        };
        // Only trust a reading that continues the well's own steady decline. A well that drops out
        // of sight reports a placeholder (1), which must neither count as nearly dry nor replace
        // the last live reading; a first reading is trusted only while the well is still healthy.
        let trusted = match state.well_remaining.get(&well.id) {
            Some(&previous) => {
                previous >= well.remaining && previous - well.remaining <= MAX_PLAUSIBLE_WELL_DROP
            }
            None => well.remaining > DRY_WELL_WARNING_REMAINING,
        };
        if !trusted {
            continue;
        }
        state.well_remaining.insert(well.id, well.remaining);
        if well.remaining > DRY_WELL_WARNING_REMAINING {
            continue;
        }
        let owner = depots
            .iter()
            .filter(|depot| {
                dist2(depot.x, depot.y, pump.x, pump.y) <= squared(BASE_MINING_RANGE_TILES * ts)
            })
            .min_by(|left, right| {
                dist2(left.x, left.y, pump.x, pump.y)
                    .total_cmp(&dist2(right.x, right.y, pump.x, pump.y))
                    .then_with(|| left.id.cmp(&right.id))
            });
        if let Some(depot) = owner {
            state.unlocking_depots.insert(depot.id);
        }
    }
}

#[cfg(test)]
mod tests;
