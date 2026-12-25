//! The current push controller: forming the push at the regroup point, launching it, marching it
//! to the enemy natural and holding there, and falling back.

use super::*;
use crate::ai_core::decision::geometry::squared;

/// The live Jeff launches a push forming this long once three quarters of its Tanks are within
/// `ASSEMBLY_GATHERED_TILES` of its centre.
const ASSEMBLY_GATHERED_TICKS: u32 = config::TICK_HZ * 30;
const ASSEMBLY_GATHERED_TILES: f32 = 10.0;
/// `asmgrow` (Jeff's AI V1.1, testing): the gathered radius grows to this many tiles times the
/// square root of the push's Tank count (from 15 Tanks up). On Open Basin against Eco AI (s89 p1)
/// a 25-31 Tank push re-formed from 13:30 to the tick cap 20 times the enemy's remembered army:
/// three quarters of its Tanks stood within 11-14 tiles of its centre, never within 10, and the
/// enemy main stood. Six of the 720 combined-build games held a 12+ Tank push home 2+ minutes so.
const ASSEMBLY_GATHERED_TILES_PER_ROOT: f32 = 2.6;
/// ...only while the push outweighs every enemy fighter remembered this many times: looser on
/// Afrika against Eco AI (s89 p1, 6 test games), a level push fell back and lost 16 Tanks.
const ASMGROW_LEAD: f32 = 2.0;
/// ...and a marching push moves on from a waypoint once three quarters of its Tanks are this close
/// to it after the waypoint timeout.
const WAYPOINT_GATHERED_TILES: f32 = 5.0;
/// ...and that gathered launch needs this many more Tanks than the most enemy Tanks seen together
/// lately: on Classic it sent 5 of 8 Tanks out against an opponent with 13, whose army then took the
/// base while the push was away.
const GATHERED_LEAD_TANKS: usize = 3;
/// A launched push that has not got this much closer to its objective in `WATCHDOG_TICKS`, out of
/// contact, attack-moves straight at it for `WATCHDOG_ASSAULT_TICKS`.
const WATCHDOG_PROGRESS_TILES: f32 = 3.0;
const WATCHDOG_TICKS: u32 = config::TICK_HZ * 40;
const WATCHDOG_ASSAULT_TICKS: u32 = config::TICK_HZ * 30;
/// A push Tank under a movement order that stays within this many tiles of one spot for this long
/// is stuck (wedged on tree trunks or a building). The push waits for its rearmost Tank, so one
/// such Tank held a push at its own exit for 20,000 ticks while it could have won.
const PUSH_STUCK_TILES: f32 = 1.0;
const PUSH_STUCK_TICKS: u32 = config::TICK_HZ * 20;
/// A Tank let go as stuck joins pushes again once it has moved this far.
const PUSH_STUCK_RELEASE_TILES: f32 = 3.0;
/// A push Tank standing this close to where it was sent has arrived, not stuck. An attack-move
/// that arrived still reads as moving until the next order: on Crossroads the push's own line,
/// standing on its slots, was let go as stuck and the push ended as if half of it had died.
const PUSH_ARRIVED_TILES: f32 = 3.0;

#[allow(clippy::too_many_arguments)]
pub(super) fn issue_expansion_containment_wave(
    actions: &mut AiActionContext<'_>,
    observation: &AiObservation,
    plan: &FrontalWavePlan,
    enemy_base: EnemyBaseFact,
    policy: ExpansionContainmentPolicy,
    tight_formation: bool,
    lead_anchor_tank_catchup: bool,
    push_uses_available_armor: bool,
    live_jeff: bool,
    map_analysis: Option<&AiMapAnalysis>,
    memory: &mut AiDecisionMemory,
) -> Option<AiIntent> {
    let natural_objective = enemy_natural_edge(observation, enemy_base)?;
    let own_base = tile_center(observation.own_start_tile, observation.map.tile_size);
    let tile_size = observation.map.tile_size as f32;
    let owned: BTreeSet<u32> = observation.owned.iter().map(|unit| unit.id).collect();
    memory
        .containment
        .active_tanks
        .retain(|tank| owned.contains(tank));
    if memory
        .containment
        .active_scout
        .is_some_and(|scout| !owned.contains(&scout))
    {
        memory.containment.active_scout = None;
    }
    memory
        .containment
        .active_riflemen
        .retain(|rifleman| owned.contains(rifleman));
    // Jeff's AI V1.1 (`pushown`) lets go of units another squad took.
    jeff_v1_1::order_keep::drop_taken_push_units(memory);
    if live_jeff {
        drop_stuck_push_tanks(observation, memory);
    }
    let stuck: Vec<u32> = memory.containment.stuck_tanks.keys().copied().collect();
    // A Tank seen moving or attacking was given another order since the push held it.
    let still_standing: BTreeSet<u32> = observation
        .owned
        .iter()
        .filter(|unit| unit.state == AiEntityState::Idle)
        .map(|unit| unit.id)
        .collect();
    let active_tanks = memory.containment.active_tanks.clone();
    memory
        .containment
        .held_tanks
        .retain(|tank| active_tanks.contains(tank) && still_standing.contains(tank));

    let assembling = !memory.containment.wave_launched || memory.containment.recovery_active;
    // On Crossroads the push walks out along the enemy's own road; small pushes died there to
    // AI 2.1's larger Tank groups, while Tanks held inside the exit traded 1 for 5.
    let crossroads = defense::crossroads_wall_aware_approach_direction(observation).is_some();
    // Jeff's AI V1.1 (`forcepush`) sends a wave every 2 minutes from 4:30 with whatever is ready:
    // one Tank is enough, none stay home, and no gate holds it back.
    let forced = jeff_v1_1::push::forced_due(observation, memory);
    if !assembling {
        jeff_v1_1::push::note_forced_slot(observation, memory, None);
    }
    if assembling {
        let required_tanks = if memory.containment.recovery_active {
            containment_repush_tank_count(policy, memory.containment.repush_count)
        } else {
            policy.minimum_tanks_to_continue
        };
        // The Crossroads push also grows to keep its lead over the enemy Tanks seen recently;
        // with a fixed size it could never show that lead and stayed home at 21 Tanks against 5.
        let required_tanks = if forced {
            1
        } else if crossroads {
            required_tanks
                .max(CROSSROADS_PUSH_MIN_TANKS)
                .max(memory.recent_enemy_tanks() + CROSSROADS_PUSH_TANK_LEAD)
        } else {
            required_tanks
        };
        let rally = containment_regroup_point(own_base, enemy_base, observation.map)?;
        // The live Jeff's raiding party's Tanks count toward the push, which they join on the way;
        // while the party is on its way to meet the push they also count against the enemy.
        let pledged = memory.third_pressure.pledged_tanks();
        let joining = memory.third_pressure.joining_tanks();
        // The current Jeff forms its push once from most of the Tanks ready now, and only forms it
        // again if losses before the launch take it below its minimum. Other profiles keep a push
        // of exactly the required size.
        let reform = if push_uses_available_armor {
            memory.containment.active_tanks.len() + pledged < required_tanks
        } else {
            memory.containment.active_tanks.len() != required_tanks
        };
        if reform || memory.containment.active_scout.is_none() {
            // The live Jeff's raiding party keeps its units: a re-forming push took the Scout Car the
            // raid had out scouting and then waited for it.
            let tank_exclusions: BTreeSet<u32> = memory
                .home_defensive_tank
                .into_iter()
                .chain(memory.later_bases.guards.iter().copied())
                .chain(stuck.iter().copied())
                .chain(memory.third_pressure.reserved())
                .chain(memory.jeff_v1_1.tank_raid.units())
                .chain(memory.jeff_v1_1.counter.units())
                .chain(memory.jeff_v1_1.nest_crush.units())
                .collect();
            let mut tanks = actions::select_ready_combat_units_excluding(
                &observation.owned,
                &[EntityKind::Tank],
                &tank_exclusions,
            );
            let mut scouts =
                actions::select_ready_combat_units(&observation.owned, &[EntityKind::ScoutCar]);
            scouts.retain(|scout| !memory.third_pressure.is_reserved(*scout));
            scouts.retain(|scout| !memory.jeff_v1_1.tank_raid.holds(*scout));
            scouts.retain(|scout| memory.jeff_v1_1.scout.unit != Some(*scout));
            if !memory.containment.wave_launched {
                tanks.retain(|tank| plan.ready_units.contains(tank));
                scouts.retain(|scout| plan.ready_units.contains(scout));
            }
            let push_size = if push_uses_available_armor {
                push_home_tank_count(
                    tanks.len(),
                    pledged,
                    required_tanks,
                    if forced {
                        0
                    } else {
                        push_keep_home(observation, memory)
                    },
                )?
            } else {
                required_tanks
            };
            select_nearest_units(observation, &mut tanks, rally, push_size);
            select_nearest_units(observation, &mut scouts, rally, 1);
            // Jeff's AI V1.1 sends a Rifleman ahead when it has no Scout Car.
            if scouts.is_empty() {
                scouts.extend(jeff_v1_1::push::spotter(observation, memory, rally));
            }
            if tanks.len() != push_size || scouts.is_empty() {
                return None;
            }
            memory.containment.active_tanks = tanks.iter().copied().collect();
            memory.containment.active_scout = scouts.first().copied();
            memory.containment.active_riflemen = select_rifle_escorts(observation, memory, rally)
                .into_iter()
                .filter(|rifleman| Some(*rifleman) != memory.containment.active_scout)
                .collect();
            reset_containment_route(memory);
            memory.containment.last_formation_command_tick = None;
            memory.containment.assembly_started_tick = Some(observation.tick);
        } else if push_uses_available_armor {
            // Until it leaves, the push keeps taking in Tanks that become ready, so it stays most
            // of the army. A push that formed with 3 Tanks otherwise waited all game while 20 more
            // were built behind it.
            let mut exclusions: BTreeSet<u32> = memory
                .home_defensive_tank
                .into_iter()
                .chain(memory.later_bases.guards.iter().copied())
                .chain(stuck.iter().copied())
                .collect();
            exclusions.extend(memory.containment.active_tanks.iter().copied());
            exclusions.extend(memory.third_pressure.reserved());
            exclusions.extend(memory.jeff_v1_1.tank_raid.units());
            exclusions.extend(memory.jeff_v1_1.counter.units());
            exclusions.extend(memory.jeff_v1_1.nest_crush.units());
            let mut newcomers = actions::select_ready_combat_units_excluding(
                &observation.owned,
                &[EntityKind::Tank],
                &exclusions,
            );
            if !memory.containment.wave_launched {
                newcomers.retain(|tank| plan.ready_units.contains(tank));
            }
            let pushing = memory.containment.active_tanks.len();
            let wanted = push_home_tank_count(
                pushing + newcomers.len(),
                pledged,
                required_tanks,
                if forced {
                    0
                } else {
                    push_keep_home(observation, memory)
                },
            )
            .unwrap_or(pushing);
            if wanted > pushing {
                select_nearest_units(observation, &mut newcomers, rally, wanted - pushing);
                memory
                    .containment
                    .active_tanks
                    .extend(newcomers.iter().copied());
            }
        }

        let tanks: Vec<u32> = memory.containment.active_tanks.iter().copied().collect();
        let scout = memory.containment.active_scout?;
        // Jeff's AI V1.1 (`fbhome`, testing, off) regroups after a fall back away from where it fell.
        let formation_center = jeff_v1_1::fb_face::regroup_center(observation, memory, rally)
            .unwrap_or_else(|| group_center(observation, &tanks).unwrap_or(rally));
        let assembly_started = *memory
            .containment
            .assembly_started_tick
            .get_or_insert(observation.tick);
        let assembly_elapsed = observation.tick.saturating_sub(assembly_started);
        let assembly_timed_out = assembly_elapsed >= CONTAINMENT_ASSEMBLY_TIMEOUT_TICKS;
        let assembly_hard_timed_out = assembly_elapsed >= CONTAINMENT_ASSEMBLY_HARD_TIMEOUT_TICKS;
        if assembly_timed_out {
            memory.containment.active_riflemen =
                select_rifle_escorts(observation, memory, formation_center)
                    .into_iter()
                    .filter(|rifleman| *rifleman != scout)
                    .collect();
        }
        let riflemen: Vec<u32> = memory.containment.active_riflemen.iter().copied().collect();
        let assembly_shape = MarchShape {
            rifle_spread: jeff_v1_1::screen::spread(memory),
            column: jeff_v1_1::screen::column(memory),
            ..if push_uses_available_armor {
                MarchShape::TIGHT
            } else {
                MarchShape::LEGACY
            }
        };
        // Jeff's AI V1.1 (`wideline`) forms its fighting ranks wide.
        let assembly_shape = match jeff_v1_1::push::wide_ranks(memory, tanks.len()) {
            Some((rank_width, spacing)) if push_uses_available_armor => MarchShape {
                rank_width,
                tank_spacing_tiles: spacing,
                ..assembly_shape
            },
            _ => assembly_shape,
        };
        // Jeff's AI V1.1 (`asmkeep`) holds the slots' centre while the Tanks' centre walks.
        let slot_center = jeff_v1_1::order_keep::assembly_center(
            observation,
            memory,
            assembly_started,
            formation_center,
        );
        let formation = containment_formation(
            observation,
            &tanks,
            scout,
            &riflemen,
            slot_center,
            own_base,
            (enemy_base.x, enemy_base.y),
            policy,
            assembly_shape,
        )?;
        let exact_assembly_ready = formation_units_in_position(
            observation,
            &formation,
            CONTAINMENT_ASSEMBLY_TOLERANCE_TILES,
        );
        let core_grouped = formation_core_is_grouped(
            observation,
            &formation,
            own_base,
            (enemy_base.x, enemy_base.y),
            assembly_shape,
        );
        let vehicle_core_grouped = formation_vehicle_core_is_grouped(
            observation,
            &formation,
            own_base,
            (enemy_base.x, enemy_base.y),
            assembly_shape,
        );
        let nearby_rifles = nearby_rifle_escort_count(observation, &riflemen, formation_center);
        // Jeff's AI V1.1 weighs whole armies instead of Tank counts, and strikes a gathering wave.
        let v1_1_launch = jeff_v1_1::push::launch_ready(observation, map_analysis, memory, joining);
        // The live Jeff also launches once most of its Tanks have gathered, a while after the hard
        // timeout: one Tank held behind a building, or the Scout Car elsewhere, kept a 24-Tank push
        // waiting at home for the rest of the game.
        let gathered_tiles = if memory.profile_id().is_some_and(is_jeff_v1_1)
            && !jeff_v1_1::off("asmgrow")
            && jeff_v1_1::push::value_lead(observation, memory) >= ASMGROW_LEAD
        {
            ASSEMBLY_GATHERED_TILES
                .max(ASSEMBLY_GATHERED_TILES_PER_ROOT * (tanks.len() as f32).det_sqrt())
        } else {
            ASSEMBLY_GATHERED_TILES
        };
        let most_gathered = live_jeff
            && assembly_elapsed >= ASSEMBLY_GATHERED_TICKS
            && (v1_1_launch.is_some()
                || tanks.len() + joining >= memory.recent_enemy_tanks() + GATHERED_LEAD_TANKS)
            && {
                let gathered = observation
                    .owned
                    .iter()
                    .filter(|unit| tanks.contains(&unit.id))
                    .filter(|unit| {
                        dist2(unit.x, unit.y, formation_center.0, formation_center.1)
                            <= squared(gathered_tiles * tile_size)
                    })
                    .count();
                gathered * 4 >= tanks.len() * 3
            };
        let assembled = exact_assembly_ready
            || (assembly_timed_out
                && core_grouped
                && nearby_rifles >= MIN_CONTAINMENT_RIFLE_ESCORTS)
            || (assembly_hard_timed_out && vehicle_core_grouped)
            || most_gathered
            || (v1_1_launch.is_some() && memory.jeff_v1_1.push.striking());
        let river_opening_guard = !memory.containment.wave_launched
            && expansion::has_jeff_river_expansion_site(observation)
            && river_opening_guard_active(observation, &tanks, assembly_started, memory);
        // Do not send the push out while more enemy Tanks than it has were seen recently: it would
        // only lose them one or two at a time outside the base. It waits at the regroup point.
        // Crossroads needs a clear lead, since Jeff sees only part of AI 2.1's army.
        let lead_needed = if crossroads {
            CROSSROADS_PUSH_TANK_LEAD
        } else {
            0
        };
        let launch_outnumbered = match v1_1_launch {
            Some(ready) => !ready,
            None => memory.recent_enemy_tanks() + lead_needed > tanks.len() + joining,
        };
        // Jeff's AI V1.1 (`pushclock`) sends its first push on the clock whatever it weighs.
        let launch_outnumbered = launch_outnumbered
            && !jeff_v1_1::mass_push::clock_due(observation, memory, tanks.len() + joining);
        // Jeff's AI V1.1 (`masspush`) leaves with most of its army gathered.
        let mass_gathered = {
            let units: Vec<u32> = tanks
                .iter()
                .copied()
                .chain(riflemen.iter().copied())
                .chain(std::iter::once(scout))
                .collect();
            jeff_v1_1::mass_push::gathered(
                observation,
                memory,
                &units,
                formation_center,
                assembly_elapsed,
            )
        };
        // Nor while enemy Tanks shelling a base outnumber the home Tanks near them.
        let home_outgunned = push_uses_available_armor && memory.home_outgunned;
        // The live Jeff's push waits while enemies hold its natural before the Depot is up: its
        // Tanks clear the natural first. A 2-Tank opening push left for the enemy natural while its
        // own was held, and died there.
        let natural_held =
            live_jeff && super::super::expansion_security::natural_held(observation, memory);
        // A forced wave leaves once gathered or after the hard assembly timeout, which gives
        // Riflemen called from across the base time to join, only waiting while enemy Tanks shell a
        // base.
        let assembly_ready = if forced {
            (assembled || assembly_hard_timed_out) && !home_outgunned
        } else {
            assembled
                && !river_opening_guard
                && !launch_outnumbered
                && !home_outgunned
                && !natural_held
                && mass_gathered
        };
        memory.containment.gate_note = format!(
            "r{}e{}a{}o{}h{}n{}m{}g{}",
            u8::from(memory.containment.recovery_active),
            assembly_elapsed / config::TICK_HZ,
            u8::from(assembled),
            u8::from(launch_outnumbered),
            u8::from(home_outgunned),
            u8::from(natural_held),
            u8::from(mass_gathered),
            u8::from(river_opening_guard),
        );
        if !assembly_ready {
            // `fbhold` (Jeff's AI V1.1, testing, off): a push re-forming after it fell back sends
            // no slot move to a Tank with an enemy unit in sight within `fbtiles` (14) of it: 1
            // holds those Tanks where they stand (one command, none for those already holding);
            // 2 leaves them on their last order (the one fall-back move, or the fight micro's).
            // Its other Tanks and its infantry still take their slots. At 33 commands in 10 s the
            // per-Tank slot moves (~12 in the first 10 s after a fall) took the budget while the
            // fight micro waited (p90 6 s), and Tanks died strung out; uncapped Jeff sends 57 Tank
            // orders in those 10 s.
            let fb_level = if memory.profile_id().is_some_and(is_jeff_v1_1)
                && memory.containment.recovery_active
            {
                crate::ai_core::profiles::jeff_v1_1_param("fbhold").unwrap_or(0.0)
            } else {
                0.0
            };
            let in_contact: BTreeSet<u32> = if fb_level > 0.0 {
                let reach = crate::ai_core::profiles::jeff_v1_1_param("fbtiles").unwrap_or(14.0)
                    * tile_size;
                observation
                    .owned
                    .iter()
                    .filter(|unit| tanks.contains(&unit.id))
                    .filter(|unit| {
                        observation.visible_enemies.iter().any(|enemy| {
                            enemy.kind.is_unit()
                                && enemy.kind != EntityKind::Worker
                                && dist2(unit.x, unit.y, enemy.x, enemy.y) <= squared(reach)
                        })
                    })
                    .map(|unit| unit.id)
                    .collect()
            } else {
                BTreeSet::new()
            };
            // `gather` (Jeff's AI V1.1, testing, off): a push re-forming after it fell back, with
            // enemy units in sight within `gtiles` (16) of its Tanks or Riflemen, sends its
            // Riflemen to the fight in one attack-move (to the centre of those enemies) instead of
            // one slot order each; 2: free Riflemen within `greach` (25) of the fight join that
            // order; 3: the push's Tanks too. At 33 commands in 10 s, in the fight after the first
            // fall-back on 3 Player Map and Vintage, uncapped Jeff had 11-15 Riflemen and 4-6 Tanks
            // within 15 tiles of the enemy and won it outright; capped Jeff had 1-5 Riflemen and
            // 1-2 Tanks there, half its push orders waited over 3 s, and it lost 3-6 Tanks.
            let gather_level = if memory.profile_id().is_some_and(is_jeff_v1_1)
                && memory.containment.recovery_active
            {
                crate::ai_core::profiles::jeff_v1_1_param("gather").unwrap_or(0.0)
            } else {
                0.0
            };
            let fight_point = if gather_level > 0.0 {
                gather_fight_point(observation, &formation)
            } else {
                None
            };
            let due = formation_command_due(memory, observation.tick);
            if due && (!in_contact.is_empty() || fight_point.is_some()) {
                if !in_contact.is_empty() && fb_level < 2.0 {
                    hold_containment_tanks(actions, observation, memory, in_contact.iter().copied());
                }
                let mut rest = formation.clone();
                rest.tanks.retain(|(id, _)| !in_contact.contains(id));
                let mut gathered: Vec<u32> = Vec::new();
                if let Some(point) = fight_point {
                    gathered.extend(take_gather_riflemen(observation, &mut rest, point));
                    if gather_level >= 3.0 {
                        gathered.extend(rest.tanks.drain(..).map(|(id, _)| id));
                    }
                    if gather_level >= 2.0 {
                        let reach = crate::ai_core::profiles::jeff_v1_1_param("greach")
                            .unwrap_or(25.0)
                            * tile_size;
                        let reserved = memory.squad_reserved();
                        let free: Vec<u32> = observation
                            .owned
                            .iter()
                            .filter(|unit| {
                                unit.kind == EntityKind::Rifleman && unit.is_complete && unit.hp > 0
                            })
                            .filter(|unit| {
                                dist2(unit.x, unit.y, point.0, point.1) <= squared(reach)
                            })
                            .filter(|unit| {
                                !gathered.contains(&unit.id)
                                    && Some(unit.id) != memory.containment.active_scout
                                    && !memory.expansion_security.riflemen.contains(&unit.id)
                                    && !memory.later_bases.guards.contains(&unit.id)
                                    && !reserved.contains(&unit.id)
                            })
                            .map(|unit| unit.id)
                            .collect();
                        gathered.extend(free);
                    }
                }
                send_formation(actions, observation, memory, &rest, false);
                if let Some(point) = fight_point.filter(|_| !gathered.is_empty()) {
                    actions::attack_move_units(actions, gathered, point.0, point.1);
                }
                note_formation_command(memory, observation.tick);
            } else if due {
                send_formation(actions, observation, memory, &formation, false);
                if river_opening_guard && assembled {
                    hold_containment_tanks(actions, observation, memory, tanks.iter().copied());
                }
                note_formation_command(memory, observation.tick);
            }
            return Some(AiIntent::Assemble {
                units: formation.unit_ids(),
            });
        }

        if !memory.containment.wave_launched {
            memory.containment.opening_tanks = tanks.iter().copied().collect();
            memory.containment.wave_launched = true;
        }
        memory.containment.launch_tanks = tanks.len();
        memory.containment.recovery_active = false;
        jeff_v1_1::push::note_forced_slot(
            observation,
            memory,
            Some(forced && v1_1_launch != Some(true)),
        );
        memory.approach.start_push();
        memory.containment.stationary_since = None;
        reset_containment_route(memory);
        memory.containment.last_formation_command_tick = None;
        memory.containment.assembly_started_tick = None;
        // Jeff's AI V1.1 (`southroute`) picks up Schone Tage's southern way where the push stands.
        let center = group_center(observation, &tanks);
        jeff_v1_1::south_route::start(observation, memory, center);
    }

    let tanks: Vec<u32> = memory.containment.active_tanks.iter().copied().collect();
    let scouts = memory
        .containment
        .active_scout
        .into_iter()
        .collect::<Vec<_>>();
    let riflemen: Vec<u32> = memory.containment.active_riflemen.iter().copied().collect();
    if tanks.is_empty() || scouts.is_empty() {
        return None;
    }

    // Outnumbered in Tanks out in the field: fall back to the regroup point and rebuild one Tank
    // larger, instead of losing the push a Tank at a time.
    let outnumbered = jeff_v1_1::push::outweighed(observation, memory)
        .unwrap_or_else(|| push_outnumbered(observation, &tanks));
    // Jeff's AI V1.1 (`southhold`) on Schone Tage's southern way stays together and walks back to
    // its third base instead.
    let outnumbered = outnumbered
        && !(!memory.enemy_main_destroyed && jeff_v1_1::south_route::hold_way(observation, memory));
    if !memory.enemy_main_destroyed && outnumbered {
        // Jeff's AI V1.1's Scout Car smokes for the falling-back Tanks.
        jeff_v1_1::smoke_cover::note_retreat(
            memory,
            &tanks,
            scouts.first().copied(),
            observation.tick,
        );
        if push_uses_available_armor {
            memory
                .approach
                .note_failed_push(observation.player_id, observation.tick);
        }
        begin_containment_recovery(memory);
        let rally = containment_regroup_point(own_base, enemy_base, observation.map)?;
        // Jeff's AI V1.1 (`southroute`) falls back a waypoint along Schone Tage's southern way: the
        // straight way home runs into the V.
        let rally = group_center(observation, &tanks)
            .and_then(|center| jeff_v1_1::south_route::back_waypoint(observation, memory, center))
            .unwrap_or(rally);
        let mut infantry = scouts;
        infantry.extend(riflemen);
        if !jeff_v1_1::south_route::order_fall_back(actions, memory, &tanks, &infantry, rally) {
            let mut units = tanks.clone();
            units.extend(infantry.iter().copied());
            actions::move_units(actions, units, rally.0, rally.1);
        }
        let mut units = tanks;
        units.extend(infantry);
        return Some(AiIntent::Assemble { units });
    }
    // Jeff's AI V1.1 (`southroute`) marches Schone Tage's southern way waypoint by waypoint before
    // its usual targeting, all its push together.
    let tank_positions: Vec<(f32, f32)> = observation
        .owned
        .iter()
        .filter(|unit| tanks.contains(&unit.id) && unit.hp > 0)
        .map(|unit| (unit.x, unit.y))
        .collect();
    if let Some(waypoint) = group_center(observation, &tanks).and_then(|center| {
        jeff_v1_1::south_route::push_waypoint(observation, memory, center, &tank_positions)
    }) {
        if jeff_v1_1::south_route::order_due(memory, observation.tick) {
            let mut infantry = scouts.clone();
            infantry.extend(riflemen.iter().copied());
            if jeff_v1_1::south_route::returning(memory) {
                actions::move_units(actions, tanks.iter().copied(), waypoint.0, waypoint.1);
                actions::move_units(actions, infantry.iter().copied(), waypoint.0, waypoint.1);
            } else if !jeff_v1_1::south_route::guard_orders(
                actions,
                observation,
                memory,
                &tanks,
                &infantry,
            ) {
                jeff_v1_1::south_route::order_push(actions, &tanks, &infantry, waypoint);
            }
        }
        return Some(AiIntent::Attack { units: tanks });
    }

    // A natural mined out is no objective: the nearest steel left can be far off, or the current
    // Jeff's own expansion. One push held beside Jeff's own depot with 40 Tanks for 13,000 ticks
    // while the enemy main stood. It goes for the main instead.
    if live_jeff && natural_is_gone(observation, natural_objective, enemy_base) {
        memory.enemy_natural_destroyed = true;
        memory.containment.stationary_since = None;
    }
    update_enemy_natural_state(observation, natural_objective, enemy_base, &scouts, memory);
    if memory.enemy_natural_destroyed {
        update_enemy_main_state(observation, enemy_base, &tanks, &scouts, memory);
    }
    let endgame_search_active = memory.enemy_main_destroyed;
    let objective = if endgame_search_active {
        endgame_search_point(
            own_base,
            enemy_base,
            observation.map,
            memory.endgame_search_waypoint,
        )
    } else {
        let fallback = if memory.enemy_natural_destroyed {
            (enemy_base.x, enemy_base.y)
        } else {
            natural_objective
        };
        // Jeff's AI V1.1 raids the enemy's softest base, or rolls its line forward anchor by anchor.
        jeff_v1_1::push::objective(
            observation,
            map_analysis,
            memory,
            own_base,
            (enemy_base.x, enemy_base.y),
            fallback,
            policy.tank_standoff_tiles,
        )
        .unwrap_or(fallback)
    };
    let holding_short = jeff_v1_1::push::holding_short(memory);
    // Jeff's AI V1.1 (`goin`), far ahead, attack-moves into the nearest known enemy base with all of
    // its push instead of holding outside it: against Pressure AI a 34-Tank push stood off its
    // natural to the tick cap with 7 enemy Tanks left.
    if !endgame_search_active && jeff_v1_1::push::going_in(memory) {
        // Its own order clock, as the southern way's: the shared formation clock is reset by others.
        if jeff_v1_1::south_route::order_due(memory, observation.tick) {
            let mut infantry = scouts.clone();
            infantry.extend(riflemen.iter().copied());
            jeff_v1_1::south_route::order_push(actions, &tanks, &infantry, objective);
        }
        return Some(AiIntent::Attack { units: tanks });
    }
    let (tank_point, legacy_scout_point) = if endgame_search_active {
        let scout_point = scout_forward_from_tanks(
            objective,
            own_base,
            objective,
            observation.map,
            policy.scout_forward_tiles,
        )?;
        (objective, scout_point)
    } else {
        containment_points(own_base, objective, observation.map, policy)?
    };
    let contact_target = if push_uses_available_armor {
        march_contact_target(observation, &tanks, policy.contact_stop_tiles)
    } else {
        visible_combat_target_within_tiles(observation, &tanks, policy.contact_stop_tiles)
    };
    if contact_target.is_some() {
        memory.containment.contact_last_tick = Some(observation.tick);
    }
    let contact_active = memory.containment.contact_last_tick.is_some_and(|last| {
        observation.tick.saturating_sub(last) <= CONTAINMENT_CONTACT_MEMORY_TICKS
    });
    // The live Jeff's push that has got no closer to its objective for a while, with nothing in
    // contact, has deadlocked in its own marching: waiting at a staging point its formation never
    // quite reaches, on a waypoint its Scout Car does not, or for a straggler. It attack-moves
    // straight at the objective and is left to that order for a while. The two-Tank opening, which
    // marches as one rank, is left alone: on Schone Tage it waited out the trap line behind its own
    // exit, and sent at the enemy it drove into the traps.
    if live_jeff
        && !endgame_search_active
        && !holding_short
        && tanks.len() >= super::approach::MIN_TANKS_FOR_LEGS
    {
        if let Some(center) = group_center(observation, &tanks) {
            let tick = observation.tick;
            if memory
                .containment
                .watchdog_assault_until
                .is_some_and(|until| tick < until)
            {
                return Some(AiIntent::Attack { units: tanks });
            }
            let distance = dist2(center.0, center.1, objective.0, objective.1).det_sqrt();
            let checked = memory.containment.watchdog_checked.replace(tick);
            let mark = memory
                .containment
                .watchdog
                .get_or_insert((distance.round() as i32, tick));
            // Time in contact pauses the clock rather than restarting it: single raiders at home
            // kept restarting it while the push waited 4,500 ticks on Tanks wedged by a cliff.
            if contact_active {
                let paused = checked.map_or(0, |checked| tick.saturating_sub(checked));
                mark.1 = mark.1.saturating_add(paused).min(tick);
            }
            if distance < mark.0 as f32 - WATCHDOG_PROGRESS_TILES * tile_size {
                *mark = (distance.round() as i32, tick);
            } else if !contact_active && tick.saturating_sub(mark.1) >= WATCHDOG_TICKS {
                *mark = (distance.round() as i32, tick);
                memory.containment.watchdog_assault_until = Some(tick + WATCHDOG_ASSAULT_TICKS);
                memory.containment.march_waypoint = None;
                memory.containment.waypoint_started_tick = None;
                memory.containment.last_formation_command_tick = None;
                memory.containment.stationary_since = None;
                actions::attack_move_units(
                    actions,
                    tanks.iter().copied(),
                    objective.0,
                    objective.1,
                );
                return Some(AiIntent::Attack { units: tanks });
            }
        }
    }
    // The current Jeff travels loosely to a staging point short of the target, reforms there, then
    // closes in tight. After a failed push it may come at the target from a side instead.
    // A small push (the two-Tank opening) marches as before: it is one rank, which never stalled,
    // and its two Tanks decide a duel by where they stand when they meet the enemy's.
    let legs = if push_uses_available_armor
        && !endgame_search_active
        && tanks.len()
            >= jeff_v1_1::push::legs_min_tanks(memory, super::approach::MIN_TANKS_FOR_LEGS)
    {
        containment_regroup_point(own_base, enemy_base, observation.map).map(|rally| {
            let legs = super::approach::push_legs(
                memory,
                map_analysis,
                observation,
                rally,
                own_base,
                (enemy_base.x, enemy_base.y),
                objective,
                tank_point,
                policy.tank_standoff_tiles,
            );
            super::approach::leg_orders(
                memory,
                observation,
                legs,
                group_center(observation, &tanks),
                contact_active,
                own_base,
                objective,
            )
        })
    } else {
        None
    };
    let (tank_point, face_from, face_to) = match legs {
        Some(orders) => (orders.destination, orders.face_from, orders.face_to),
        None => (tank_point, own_base, objective),
    };
    let shape = MarchShape {
        rifle_spread: jeff_v1_1::screen::spread(memory),
        column: jeff_v1_1::screen::column(memory),
        ..match legs.map(|orders| orders.phase) {
            Some(super::approach::PushPhase::Travel) => MarchShape::TRAVEL,
            _ if push_uses_available_armor => {
                match jeff_v1_1::push::wide_ranks(memory, tanks.len()) {
                    // Jeff's AI V1.1 (`wideline`) closes in wide.
                    Some((rank_width, spacing)) => MarchShape {
                        rank_width,
                        tank_spacing_tiles: spacing,
                        ..MarchShape::TIGHT
                    },
                    None => MarchShape::TIGHT,
                }
            }
            _ => MarchShape::LEGACY,
        }
    };
    let toward_objective = normalized_direction(face_from, face_to)?;
    let tank_assignments = if tight_formation {
        ranked_tank_formation_assignments(
            observation,
            &tanks,
            tank_point,
            toward_objective,
            observation.map,
            shape.tank_spacing_tiles,
            shape.rank_width,
        )
    } else {
        tanks.iter().map(|tank_id| (*tank_id, tank_point)).collect()
    };
    let tolerance = tile_size
        * if tight_formation {
            shape.in_position_tiles
        } else {
            2.0
        };
    let tolerance2 = tolerance * tolerance;
    let tanks_by_id: BTreeMap<u32, &AiEntitySummary> = observation
        .owned
        .iter()
        .filter(|unit| tanks.contains(&unit.id))
        .map(|unit| (unit.id, unit))
        .collect();
    let tanks_in_position = tank_assignments.iter().all(|(tank_id, point)| {
        tanks_by_id
            .get(tank_id)
            .is_some_and(|tank| dist2(tank.x, tank.y, point.0, point.1) <= tolerance2)
    });
    let tank_anchor = if tight_formation {
        frontmost_unit_position(observation, &tanks, toward_objective)?
    } else {
        group_center(observation, &tanks)?
    };
    let trailing_point = scout_trailing_point(
        tank_anchor,
        face_from,
        face_to,
        observation.map,
        policy.scout_trailing_tiles,
    )?;
    // Reformed at the staging point: in its slots with most of its Riflemen up. It closes in next.
    if legs.is_some_and(|orders| orders.phase == super::approach::PushPhase::Reform) {
        let reformed = tanks_in_position
            && nearby_rifle_escort_count(observation, &riflemen, tank_point)
                >= riflemen.len().div_ceil(2);
        memory.approach.note_reform(observation.tick, reformed);
    }
    let should_stop = tanks_in_position || contact_active;
    memory.containment.march_note = format!(
        "c{}{}p{}l{}w{}",
        u8::from(contact_active),
        contact_target
            .and_then(|id| observation.visible_enemies.iter().find(|enemy| enemy.id == id))
            .map_or("-", |enemy| match enemy.kind {
                EntityKind::Tank => "T",
                EntityKind::Panzerfaust => "F",
                EntityKind::AntiTankGun => "G",
                EntityKind::MachineGunner => "M",
                EntityKind::Rifleman => "R",
                _ => "o",
            }),
        u8::from(tanks_in_position),
        match legs.map(|orders| orders.phase) {
            Some(super::approach::PushPhase::Travel) => "T",
            Some(super::approach::PushPhase::Reform) => "R",
            Some(super::approach::PushPhase::Final) => "F",
            None => "-",
        },
        memory
            .containment
            .watchdog
            .map_or(0, |(_, since)| observation.tick.saturating_sub(since) / config::TICK_HZ),
    );
    // A Tank Trap across the way is cleared before marching on, while nothing hostile is near.
    if push_uses_available_armor && !contact_active && !tanks_in_position {
        if let Some(trap) = obstacles::trap_across_push(
            observation,
            &tanks,
            tank_point,
            (enemy_base.x, enemy_base.y),
        ) {
            let refresh = memory.containment.trap_order_tick.is_none_or(|last| {
                observation.tick.saturating_sub(last) >= obstacles::TRAP_ORDER_REFRESH_TICKS
            });
            if refresh {
                actions::clear_obstacle_area(actions, tanks.iter().copied(), trap);
                memory.containment.trap_order_tick = Some(observation.tick);
            }
            return Some(AiIntent::Attack { units: tanks });
        }
    }
    let stationary_range_ready = if should_stop {
        let since = memory
            .containment
            .stationary_since
            .get_or_insert(observation.tick);
        observation.tick.saturating_sub(*since) >= config::TICK_HZ * 3
    } else {
        memory.containment.stationary_since = None;
        false
    };

    // Only a Tank under an attack order chases its target out of position. A holding Tank picked
    // its target from where it stands, inside its current range, so it is left to shoot.
    let current_tank_target_outside_leash = stationary_range_ready
        && tanks.iter().any(|tank_id| {
            tanks_by_id
                .get(tank_id)
                .filter(|_| !tank_is_holding(observation, memory, *tank_id))
                .and_then(|tank| tank.target_id)
                .is_some_and(|target_id| {
                    !tank_can_fire_at_visible_target(
                        observation,
                        *tank_id,
                        target_id,
                        policy.tank_standoff_tiles,
                    )
                })
        });
    if current_tank_target_outside_leash {
        hold_containment_tanks(actions, observation, memory, tanks.iter().copied());
        memory.containment.focus_target = None;
        memory.containment.focus_stable_since = None;
    }

    if should_stop {
        let mut smoke_reposition = None;
        let mut smoke_issued = false;
        if tanks_in_position && !contact_active {
            reset_containment_route(memory);
        }
        if formation_command_due(memory, observation.tick) || current_tank_target_outside_leash {
            if stationary_range_ready {
                let locked_focus = active_smoke_focus(observation, memory);
                let current_targets = tanks
                    .iter()
                    .filter_map(|tank_id| tanks_by_id.get(tank_id).and_then(|tank| tank.target_id))
                    .collect::<BTreeSet<_>>();
                let consensus_target = (current_targets.len() == 1)
                    .then(|| current_targets.iter().next().copied())
                    .flatten();
                if current_targets.len() > 1 {
                    memory.containment.focus_stable_since = Some(observation.tick);
                }
                let target = shared_stationary_tank_target(
                    observation,
                    &tanks,
                    policy.tank_standoff_tiles,
                    locked_focus
                        .or(consensus_target)
                        .or(memory.containment.focus_target),
                    memory.containment.smoke_target,
                )
                .or_else(|| {
                    visible_strategic_building_target_within_tiles(
                        observation,
                        &tanks,
                        policy.tank_standoff_tiles,
                    )
                });
                if let Some(mut target) = target {
                    note_containment_focus(memory, observation.tick, target);
                    let target_is_unit = observation
                        .visible_enemies
                        .iter()
                        .find(|enemy| enemy.id == target)
                        .is_some_and(|enemy| enemy.kind.is_unit());
                    if target_is_unit {
                        let smoke_expiry_before = memory.containment.smoke_expires_tick;
                        smoke_reposition = maybe_issue_isolation_smoke(
                            actions,
                            observation,
                            &tanks,
                            scouts[0],
                            &mut target,
                            memory,
                            true,
                        );
                        smoke_issued = smoke_expiry_before.is_none()
                            && memory.containment.smoke_expires_tick.is_some();
                        let holding: Vec<u32> = tanks
                            .iter()
                            .copied()
                            .filter(|tank| tank_is_holding(observation, memory, *tank))
                            .collect();
                        issue_hp_aware_tank_volley(
                            actions,
                            observation,
                            &tanks,
                            &holding,
                            target,
                            policy.tank_standoff_tiles,
                            memory.containment.smoke_target,
                        );
                    } else if target_is_in_shared_tank_range(
                        observation,
                        &tanks,
                        target,
                        policy.tank_standoff_tiles,
                    ) {
                        actions::attack_units(actions, tanks.iter().copied(), target);
                    } else {
                        hold_containment_tanks(actions, observation, memory, tanks.iter().copied());
                    }
                } else if let Some(at) = jeff_v1_1::push::close_in(
                    observation,
                    memory,
                    live_jeff && push_uses_available_armor,
                    contact_target,
                ) {
                    // `pushclose`: see `push::close_in`.
                    memory.containment.stationary_since = None;
                    actions::attack_move_units(actions, tanks.iter().copied(), at.0, at.1);
                } else if endgame_search_active {
                    memory.endgame_search_waypoint =
                        (memory.endgame_search_waypoint + 1) % ENDGAME_SEARCH_OFFSETS.len();
                    memory.containment.stationary_since = None;
                    let next = endgame_search_point(
                        own_base,
                        enemy_base,
                        observation.map,
                        memory.endgame_search_waypoint,
                    );
                    actions::attack_move_units(actions, tanks.iter().copied(), next.0, next.1);
                } else {
                    hold_containment_tanks(actions, observation, memory, tanks.iter().copied());
                    memory.containment.focus_target = None;
                    memory.containment.focus_stable_since = None;
                }
            } else {
                hold_containment_tanks(actions, observation, memory, tanks.iter().copied());
            }

            let scout_point = if let Some(smoke_launch_point) = smoke_reposition {
                smoke_launch_point
            } else if shape.column {
                jeff_v1_1::screen::column_scout(tank_anchor, objective, observation.map)?
            } else if stationary_range_ready && tanks_in_position {
                if tight_formation {
                    scout_forward_from_tanks(
                        tank_anchor,
                        face_from,
                        face_to,
                        observation.map,
                        policy.scout_forward_tiles,
                    )?
                } else {
                    legacy_scout_point
                }
            } else {
                trailing_point
            };
            if !smoke_issued {
                actions::move_units(
                    actions,
                    scouts.iter().copied(),
                    scout_point.0,
                    scout_point.1,
                );
            }
            let screen_points = if shape.column {
                jeff_v1_1::screen::column_points(
                    tank_anchor,
                    objective,
                    observation.map,
                    riflemen.len(),
                )
            } else if shape.rifle_spread {
                jeff_v1_1::screen::points(tank_anchor, objective, observation.map, riflemen.len())
            } else {
                rifle_screen_points(tank_anchor, objective, observation.map, riflemen.len())
            };
            let keep = jeff_v1_1::order_keep::march_on(memory);
            let mut screened = Vec::new();
            for (rifleman, screen_point) in riflemen.iter().zip(screen_points) {
                if let Some(target) = rifle_sector_target(
                    observation,
                    *rifleman,
                    screen_point,
                    tank_anchor,
                    objective,
                ) {
                    actions::attack_units(actions, [*rifleman], target);
                } else if !(keep
                    && jeff_v1_1::order_keep::walking(observation, memory, *rifleman, screen_point))
                {
                    actions::attack_move_units(
                        actions,
                        [*rifleman],
                        screen_point.0,
                        screen_point.1,
                    );
                    screened.push((*rifleman, screen_point));
                }
            }
            if keep {
                jeff_v1_1::order_keep::note_march(observation, memory, screened);
            }
            note_formation_command(memory, observation.tick);
        }
    } else {
        let mut waypoint = stored_waypoint(memory);
        if let Some(current_waypoint) = waypoint {
            let formation = containment_formation(
                observation,
                &tanks,
                scouts[0],
                &riflemen,
                current_waypoint,
                face_from,
                face_to,
                policy,
                shape,
            )?;
            let waypoint_timed_out =
                memory
                    .containment
                    .waypoint_started_tick
                    .is_some_and(|started| {
                        observation.tick.saturating_sub(started)
                            >= CONTAINMENT_WAYPOINT_TIMEOUT_TICKS
                    });
            if waypoint_timed_out {
                let tank_center = group_center(observation, &tanks).unwrap_or(current_waypoint);
                // Jeff's AI V1.1's column (`column`) stands its Riflemen up to 12 tiles ahead of
                // the front Tanks: held to 7 tiles of the Tanks' centre, a push that left with 19
                // Riflemen kept 2 four seconds later.
                let radius = if shape.column {
                    jeff_v1_1::screen::COLUMN_KEEP_TILES
                } else {
                    CONTAINMENT_RIFLE_COHESION_TILES
                };
                retain_nearby_rifle_escorts(
                    observation,
                    &mut memory.containment.active_riflemen,
                    tank_center,
                    radius,
                );
            }
            // The current Jeff's Tanks and Scout Car lead: the next waypoint is ordered once they
            // are in place, and the Riflemen catch up rather than holding every step.
            let vehicles_placed = push_uses_available_armor
                && formation_vehicles_in_position(observation, &formation, shape.arrival_tiles);
            // Travelling, the push moves on once its Tanks' centre reaches the waypoint.
            let center_arrived = shape.advance_on_center
                && group_center(observation, &tanks).is_some_and(|center| {
                    dist2(center.0, center.1, current_waypoint.0, current_waypoint.1)
                        <= (shape.arrival_tiles * tile_size).det_powi(2)
                });
            // The live Jeff moves on once most of its Tanks are at the waypoint, whatever the
            // Scout Car does: three Tanks sat on a reached waypoint for 3,000 ticks while their Scout
            // Car was 12 tiles off.
            let most_tanks_there = live_jeff && waypoint_timed_out && {
                let there = observation
                    .owned
                    .iter()
                    .filter(|unit| tanks.contains(&unit.id))
                    .filter(|unit| {
                        dist2(unit.x, unit.y, current_waypoint.0, current_waypoint.1)
                            <= squared(WAYPOINT_GATHERED_TILES * tile_size)
                    })
                    .count();
                there * 4 >= tanks.len() * 3
            };
            if vehicles_placed
                || center_arrived
                || most_tanks_there
                || formation_units_in_position(observation, &formation, shape.arrival_tiles)
                || (waypoint_timed_out
                    && formation_vehicle_core_is_grouped(
                        observation,
                        &formation,
                        face_from,
                        face_to,
                        shape,
                    ))
            {
                memory.containment.march_waypoint = None;
                memory.containment.last_formation_command_tick = None;
                memory.containment.waypoint_started_tick = None;
                waypoint = None;
            } else {
                let reissued = formation_command_due(memory, observation.tick);
                if reissued {
                    let marching = gpush_split(actions, observation, memory, &formation);
                    send_formation(actions, observation, memory, &marching, true);
                    note_formation_command(memory, observation.tick);
                }
                // Jeff's AI V1.1 (`tankpause`) stops Tanks that reach the back of its Riflemen.
                jeff_v1_1::tank_pause::pace(
                    actions,
                    observation,
                    memory,
                    &formation.tanks,
                    &riflemen,
                    normalized_direction(current_waypoint, face_to).unwrap_or(toward_objective),
                    reissued,
                );
                return Some(AiIntent::Attack {
                    units: formation.unit_ids(),
                });
            }
        }

        if waypoint.is_none() {
            let tanks_are_cohesive =
                tank_group_is_cohesive(observation, &tanks, toward_objective, shape);
            if !tanks_are_cohesive && lead_anchor_tank_catchup {
                let lead_tank = frontmost_unit_id(observation, &tanks, toward_objective)?;
                let rear_tank = rearmost_unit_id(observation, &tanks, toward_objective)?;
                let lead_position = unit_position(observation, lead_tank)?;
                let rear_position = unit_position(observation, rear_tank)?;
                let direct_catch_up_point =
                    tank_catch_up_point(lead_position, face_from, face_to, observation.map)?;
                let route_catch_up_point =
                    defense::crossroads_wall_aware_approach_direction(observation).and_then(|_| {
                        map_analysis.and_then(|analysis| {
                            tank_catch_up_point_on_route(analysis, rear_position, lead_position)
                        })
                    });
                let catch_up_point = route_catch_up_point.unwrap_or(direct_catch_up_point);

                // Freeze the forward Tank at its current progress and give only the rear Tank a
                // fresh point behind it. Centering a whole formation on the rear Tank's current
                // position gives that Tank no forward destination and can make the pair wait
                // forever when pathing is obstructed.
                // On Crossroads, a direct recovery point can cut through a water wall. Use the
                // compact-group route when it is available and preserve the lead Tank's existing
                // attack-move so it does not stall inside the narrow approach corridor.
                if route_catch_up_point.is_none() {
                    hold_containment_tanks(actions, observation, memory, [lead_tank]);
                }
                actions::attack_move_units(
                    actions,
                    [rear_tank],
                    catch_up_point.0,
                    catch_up_point.1,
                );
                note_formation_command(memory, observation.tick);
                return Some(AiIntent::Attack { units: tanks });
            }
            let current_center = if tanks_are_cohesive {
                group_center(observation, &tanks)?
            } else {
                rearmost_unit_position(observation, &tanks, toward_objective)?
            };
            let next = if tanks_are_cohesive {
                next_containment_route_waypoint(
                    memory,
                    map_analysis,
                    current_center,
                    tank_point,
                    observation.map,
                    shape.step_tiles,
                )
            } else {
                current_center
            };
            store_waypoint(memory, next, observation.tick);
            let formation = containment_formation(
                observation,
                &tanks,
                scouts[0],
                &riflemen,
                next,
                face_from,
                face_to,
                policy,
                shape,
            )?;
            let marching = gpush_split(actions, observation, memory, &formation);
            send_formation(actions, observation, memory, &marching, true);
            note_formation_command(memory, observation.tick);
            jeff_v1_1::tank_pause::pace(
                actions,
                observation,
                memory,
                &formation.tanks,
                &riflemen,
                normalized_direction(next, face_to).unwrap_or(toward_objective),
                true,
            );
            return Some(AiIntent::Attack {
                units: formation.unit_ids(),
            });
        }
    }

    let mut units = tanks;
    units.extend(scouts);
    units.extend(riflemen);
    units.sort_unstable();
    units.dedup();
    Some(AiIntent::Attack { units })
}

/// Lets go of push Tanks that have been ordered on but stayed put for `PUSH_STUCK_TICKS`, and
/// takes back Tanks let go before once they have moved.
pub(super) fn drop_stuck_push_tanks(observation: &AiObservation, memory: &mut AiDecisionMemory) {
    let tick = observation.tick;
    let ts = observation.map.tile_size as f32;
    let units: BTreeMap<u32, &AiEntitySummary> = observation
        .owned
        .iter()
        .map(|unit| (unit.id, unit))
        .collect();
    let push = &mut memory.containment;
    push.stuck_tanks.retain(|id, at| {
        units.get(id).is_some_and(|unit| {
            dist2(unit.x, unit.y, at.0 as f32, at.1 as f32) < squared(PUSH_STUCK_RELEASE_TILES * ts)
        })
    });
    let active = push.active_tanks.clone();
    push.progress_marks.retain(|id, _| active.contains(id));
    push.move_targets.retain(|id, _| active.contains(id));
    let mut stuck = Vec::new();
    for id in &active {
        let Some(unit) = units.get(id) else {
            continue;
        };
        let here = (unit.x.round() as i32, unit.y.round() as i32);
        let stayed = push.progress_marks.get(id).is_some_and(|(at, _)| {
            dist2(unit.x, unit.y, at.0 as f32, at.1 as f32) < squared(PUSH_STUCK_TILES * ts)
        });
        let arrived = push.move_targets.get(id).is_some_and(|at| {
            dist2(unit.x, unit.y, at.0 as f32, at.1 as f32) < squared(PUSH_ARRIVED_TILES * ts)
        });
        if unit.state == AiEntityState::Move && stayed && !arrived {
            let since = push
                .progress_marks
                .get(id)
                .map_or(tick, |(_, since)| *since);
            if tick.saturating_sub(since) >= PUSH_STUCK_TICKS {
                stuck.push((*id, here));
            }
        } else {
            push.progress_marks.insert(*id, (here, tick));
        }
    }
    for (id, here) in stuck {
        push.active_tanks.remove(&id);
        push.held_tanks.remove(&id);
        push.progress_marks.remove(&id);
        push.stuck_tanks.insert(id, here);
    }
}

/// A natural this far from the enemy main is not its natural: its own ran dry.
const NATURAL_MAX_TILES: f32 = 45.0;
/// Steel this close to one of our depots is ours.
const OWN_DEPOT_TILES: f32 = 10.0;

/// Whether the steel the push would contain is no enemy natural any more: too far from the enemy
/// main, or beside one of our own depots.
pub(super) fn natural_is_gone(
    observation: &AiObservation,
    natural: (f32, f32),
    enemy_base: EnemyBaseFact,
) -> bool {
    let tile_size = observation.map.tile_size as f32;
    dist2(natural.0, natural.1, enemy_base.x, enemy_base.y) > squared(NATURAL_MAX_TILES * tile_size)
        || observation.owned.iter().any(|unit| {
            unit.kind == EntityKind::ResourceDepot
                && dist2(unit.x, unit.y, natural.0, natural.1)
                    <= squared(OWN_DEPOT_TILES * tile_size)
        })
}

/// `gather`/`gpush` (Jeff's AI V1.1, testing): the centre of the enemy units (not Workers) in sight
/// within `gtiles` (16) of the formation's Tanks or Riflemen, if there are any.
fn gather_fight_point(
    observation: &AiObservation,
    formation: &ContainmentFormation,
) -> Option<(f32, f32)> {
    let tile_size = observation.map.tile_size as f32;
    let reach = crate::ai_core::profiles::jeff_v1_1_param("gtiles").unwrap_or(16.0) * tile_size;
    let ours: Vec<(f32, f32)> = observation
        .owned
        .iter()
        .filter(|unit| {
            formation.tanks.iter().any(|t| t.0 == unit.id)
                || formation.riflemen.iter().any(|r| r.0 == unit.id)
        })
        .map(|unit| (unit.x, unit.y))
        .collect();
    let foes: Vec<(f32, f32)> = observation
        .visible_enemies
        .iter()
        .filter(|enemy| enemy.kind.is_unit() && enemy.kind != EntityKind::Worker)
        .filter(|enemy| {
            ours.iter()
                .any(|at| dist2(at.0, at.1, enemy.x, enemy.y) <= squared(reach))
        })
        .map(|enemy| (enemy.x, enemy.y))
        .collect();
    if foes.is_empty() {
        return None;
    }
    let centre = |points: &[(f32, f32)]| {
        let n = points.len() as f32;
        (
            points.iter().map(|p| p.0).sum::<f32>() / n,
            points.iter().map(|p| p.1).sum::<f32>() / n,
        )
    };
    let enemy = centre(&foes);
    // `gpoint` 1: a screen point `gscreen` (4) tiles in front of the formation's Tanks toward the
    // enemies; 2: the enemy nearest those Tanks. 0 (default): the centre of the enemies.
    let mode = crate::ai_core::profiles::jeff_v1_1_param("gpoint").unwrap_or(0.0);
    let tanks: Vec<(f32, f32)> = observation
        .owned
        .iter()
        .filter(|unit| formation.tanks.iter().any(|t| t.0 == unit.id))
        .map(|unit| (unit.x, unit.y))
        .collect();
    if mode <= 0.0 || tanks.is_empty() {
        return Some(enemy);
    }
    let own = centre(&tanks);
    if mode >= 2.0 {
        return foes
            .iter()
            .copied()
            .min_by(|a, b| {
                dist2(own.0, own.1, a.0, a.1).total_cmp(&dist2(own.0, own.1, b.0, b.1))
            });
    }
    let (dx, dy) = (enemy.0 - own.0, enemy.1 - own.1);
    let len = (dx * dx + dy * dy).sqrt();
    if len < 1.0 {
        return Some(own);
    }
    let ahead = (crate::ai_core::profiles::jeff_v1_1_param("gscreen").unwrap_or(4.0) * tile_size)
        .min(len);
    Some((own.0 + dx / len * ahead, own.1 + dy / len * ahead))
}

/// `gather`/`gpush`: takes out of `formation` the Riflemen that join the gather order: all of
/// them, or with `gnear` > 0 only those within `gnear` tiles of `point` (the rest keep their
/// slots, so far Riflemen do not walk into the fight one by one).
fn take_gather_riflemen(
    observation: &AiObservation,
    formation: &mut ContainmentFormation,
    point: (f32, f32),
) -> Vec<u32> {
    let near = crate::ai_core::profiles::jeff_v1_1_param("gnear").unwrap_or(0.0);
    if near <= 0.0 {
        return formation.riflemen.drain(..).map(|(id, _)| id).collect();
    }
    let reach = near * observation.map.tile_size as f32;
    let close: BTreeSet<u32> = observation
        .owned
        .iter()
        .filter(|unit| {
            formation.riflemen.iter().any(|r| r.0 == unit.id)
                && dist2(unit.x, unit.y, point.0, point.1) <= squared(reach)
        })
        .map(|unit| unit.id)
        .collect();
    formation.riflemen.retain(|(id, _)| !close.contains(id));
    close.into_iter().collect()
}

/// `gpush` (Jeff's AI V1.1, testing, off): a marching push with enemy units in sight within
/// `gtiles` of its Tanks or Riflemen sends those Riflemen (`gnear` applies) one attack-move to the
/// centre of the enemies instead of one slot order each; its Tanks keep their slots. Returns the
/// formation left to send. On the fair Eco sample at 33 commands in 10 s, capped Jeff had 9.4
/// Riflemen within 15 tiles of the enemy when a push fell back against uncapped's 12.0, and a
/// marching push Rifleman got an order every 8.3 s against 1.3 s.
fn gpush_split(
    actions: &mut AiActionContext<'_>,
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    formation: &ContainmentFormation,
) -> ContainmentFormation {
    let mut rest = formation.clone();
    if !memory.profile_id().is_some_and(is_jeff_v1_1)
        || crate::ai_core::profiles::jeff_v1_1_param("gpush").unwrap_or(0.0) <= 0.0
    {
        return rest;
    }
    let Some(point) = gather_fight_point(observation, formation) else {
        return rest;
    };
    let gathered = take_gather_riflemen(observation, &mut rest, point);
    if !gathered.is_empty() {
        actions::attack_move_units(actions, gathered, point.0, point.1);
    }
    rest
}

/// Sends `formation`. Jeff's AI V1.1 (`marchkeep`, `jeff_v1_1::order_keep`) leaves out units still
/// walking to the slot they were last sent.
fn send_formation(
    actions: &mut AiActionContext<'_>,
    observation: &AiObservation,
    memory: &mut AiDecisionMemory,
    formation: &ContainmentFormation,
    tanks_attack_move: bool,
) {
    let keep = jeff_v1_1::order_keep::march_on(memory);
    let yielded = jeff_v1_1::order_keep::home_held(memory);
    // `tpkeep`: Tanks the pace keeps stopped this decision are left standing.
    let paused = jeff_v1_1::tank_pause::holding(memory, observation.tick);
    if !keep && yielded.is_empty() && paused.is_empty() {
        issue_containment_formation(actions, observation, formation, tanks_attack_move);
        return;
    }
    let mut send = formation.clone();
    // `asmyield`: units home defense holds this decision are left to it.
    send.tanks.retain(|(id, _)| !yielded.contains(id) && !paused.contains(id));
    send.riflemen.retain(|(id, _)| !yielded.contains(id));
    if !keep {
        issue_containment_formation(actions, observation, &send, tanks_attack_move);
        return;
    }
    let walking = |(id, point): &(u32, (f32, f32))| {
        jeff_v1_1::order_keep::walking(observation, memory, *id, *point)
    };
    send.tanks.retain(|slot| !walking(slot));
    send.riflemen.retain(|slot| !walking(slot));
    issue_containment_formation(actions, observation, &send, tanks_attack_move);
    let sent: Vec<(u32, (f32, f32))> = send.tanks.iter().chain(&send.riflemen).copied().collect();
    jeff_v1_1::order_keep::note_march(observation, memory, sent);
}
