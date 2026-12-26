//! Per-tick simulation systems orchestrator. See `docs/design/server-sim.md`.
//!
//! [`run_tick`] delegates to the internal services through explicit derived-state boundaries:
//!   1. refresh pre-command occupancy/spatial indexes
//!   2. drain + apply queued commands
//!   3. movement
//!   4. promote queued orders made ready by movement or previous-tick active-order cleanup
//!   5. refresh post-movement occupancy/spatial indexes
//!   6. combat
//!   7. gather progression
//!   8. production progression + spawning
//!   9. player-global ability cooldown progression
//!   10. construction progression
//!   11. deconstruction progression
//!   12. ability projectile/runtime progression
//!   13. deaths
//!   14. refresh pre-collision occupancy/spatial indexes
//!   15. unit-unit collision resolution (hard non-stacking; runs after spawning so newly
//!       produced units that land on the same spawn point are unstacked in the same tick)
//!   16. trench occupation, slotting, and dig-in progress
//!   17. recompute supply cap
//!   18. rebuild final spatial index for snapshot interest filtering
//!
//! The three occupancy boundaries compare the exact static-building topology and share immutable
//! clearance data when it is unchanged. Spatial indexes still rebuild at every named boundary.

use std::collections::{BTreeSet, HashMap};

use crate::game::ability_runtime::AbilityRuntime;
use crate::game::artillery::ArtilleryShellStore;
use crate::game::building_memory::BuildingMemory;
use crate::game::entity::{EntityKind, EntityStore, WeaponSetup};
use crate::game::firing_reveal::FiringRevealSource;
use crate::game::fog::{Fog, LingeringSightSource};
use crate::game::ground_decal::GroundDecalStore;
use crate::game::map::Map;
use crate::game::mortar::MortarShellStore;
use crate::game::panzerfaust_shot::PanzerfaustShotStore;
use crate::game::services;
use crate::game::services::occupancy::{Occupancy, OccupancyCache};
use crate::game::services::pathing::PathingService;
use crate::game::services::spatial::SpatialIndex;
use crate::game::smoke::SmokeCloudStore;
use crate::game::teams::TeamRelations;
use crate::game::trench::TrenchStore;
use crate::game::upgrade::UpgradeKind;
use crate::game::PlayerState;
use crate::protocol::Event;
use rand::Rng;

/// Derived state valid before commands mutate orders or units move.
///
/// This state is intentionally phase-specific: adding a system after movement should require
/// choosing a post-movement state instead of accidentally reusing this one.
struct PreCommandDerivedState<'a> {
    occupancy: Occupancy<'a>,
    spatial: SpatialIndex,
}

impl<'a> PreCommandDerivedState<'a> {
    fn rebuild(map: &'a Map, entities: &EntityStore, occupancy_cache: &mut OccupancyCache) -> Self {
        PreCommandDerivedState {
            occupancy: occupancy_cache.snapshot(map, entities),
            spatial: SpatialIndex::build(entities, map.width, map.height),
        }
    }
}

/// Derived state valid after movement has updated unit positions.
struct PostMovementDerivedState<'a> {
    occupancy: Occupancy<'a>,
    spatial: SpatialIndex,
}

impl<'a> PostMovementDerivedState<'a> {
    fn rebuild(map: &'a Map, entities: &EntityStore, occupancy_cache: &mut OccupancyCache) -> Self {
        PostMovementDerivedState {
            occupancy: occupancy_cache.snapshot(map, entities),
            spatial: SpatialIndex::build(entities, map.width, map.height),
        }
    }
}

/// Derived state valid after combat/economy/production/construction/death mutations and before
/// collision resolution changes unit positions.
struct PreCollisionDerivedState<'a> {
    occupancy: Occupancy<'a>,
    spatial: SpatialIndex,
}

impl<'a> PreCollisionDerivedState<'a> {
    fn rebuild(map: &'a Map, entities: &EntityStore, occupancy_cache: &mut OccupancyCache) -> Self {
        PreCollisionDerivedState {
            occupancy: occupancy_cache.snapshot(map, entities),
            spatial: SpatialIndex::build(entities, map.width, map.height),
        }
    }
}

/// Derived state valid after every tick mutation. This is the state handed back to `Game` for
/// fog-filtered snapshot interest queries.
struct FinalDerivedState {
    spatial: SpatialIndex,
}

impl FinalDerivedState {
    fn rebuild(map: &Map, entities: &EntityStore) -> Self {
        FinalDerivedState {
            spatial: SpatialIndex::build(entities, map.width, map.height),
        }
    }
}

/// Run all per-tick systems in order. `events` is the per-player event accumulator (already
/// keyed for every player). `tick` is the new tick number (post-increment).
///
/// Returns the [`SpatialIndex`] built from the post-tick entity positions so the snapshot layer
/// can use it for interest filtering without rebuilding.
#[allow(clippy::too_many_arguments)]
pub(crate) fn run_tick(
    map: &Map,
    entities: &mut EntityStore,
    players: &mut [PlayerState],
    active_vision_players: &BTreeSet<u32>,
    fog: &Fog,
    building_memory: &BuildingMemory,
    pathing: &mut PathingService,
    occupancy_cache: &mut OccupancyCache,
    rng: &mut impl Rng,
    lingering_sight: &mut Vec<LingeringSightSource>,
    firing_reveals: &mut Vec<FiringRevealSource>,
    smokes: &mut SmokeCloudStore,
    trenches: &mut TrenchStore,
    ground_decals: &mut GroundDecalStore,
    ability_runtime: &mut AbilityRuntime,
    mortar_shells: &mut MortarShellStore,
    artillery_shells: &mut ArtilleryShellStore,
    panzerfaust_shots: &mut PanzerfaustShotStore,
    direct_shots: &mut crate::game::direct_shot::DirectShotStore,
    active_construction_sites: &mut BTreeSet<u32>,
    pending: Vec<crate::game::commands::PendingCommand>,
    events: &mut HashMap<u32, Vec<Event>>,
    tick: u32,
    mut perf: Option<&mut crate::perf::TickPerf>,
) -> SpatialIndex {
    sync_unit_research(entities, |owner, upgrade| {
        players
            .iter()
            .any(|p| p.id == owner && p.has_upgrade(upgrade))
    });
    let pre_command = crate::perf::timed(perf.as_deref_mut(), "pre_command_derived", || {
        PreCommandDerivedState::rebuild(map, entities, occupancy_cache)
    });
    let teams = TeamRelations::from_player_teams(players.iter().map(|p| (p.id, p.team_id)));
    let mut coordinator = crate::perf::timed(perf.as_deref_mut(), "move_coordinator_new", || {
        services::move_coordinator::MoveCoordinator::new_with_teams(
            pathing,
            map,
            &pre_command.occupancy,
            tick,
            teams.clone(),
        )
    });
    coordinator.enable_trench_formation_preference(
        entities,
        trenches,
        fog,
        smokes,
        players.iter().map(|player| player.id),
        active_vision_players,
    );
    if perf.is_some() {
        coordinator.enable_diagnostics();
    }

    crate::perf::timed(perf.as_deref_mut(), "apply_commands", || {
        services::commands::apply_commands(
            map,
            entities,
            players,
            &pre_command.spatial,
            &mut coordinator,
            fog,
            building_memory,
            smokes,
            ability_runtime,
            mortar_shells,
            artillery_shells,
            firing_reveals,
            pending,
            events,
            tick,
        );
    });
    crate::perf::timed(
        perf.as_deref_mut(),
        "spawn_due_smokes_after_commands",
        || {
            smokes.spawn_due(tick);
        },
    );
    coordinator.begin_pathing_diagnostics("awaiting_paths", entities);
    crate::perf::timed(perf.as_deref_mut(), "awaiting_paths", || {
        coordinator.process_awaiting_paths(entities);
    });
    if let Some(record) = coordinator.finish_pathing_diagnostics(entities) {
        if let Some(perf) = perf.as_deref_mut() {
            perf.record_pathing(record);
        }
    }
    crate::perf::timed(perf.as_deref_mut(), "artillery_attack_move", || {
        services::artillery_attack_move::run(
            map,
            entities,
            players,
            &pre_command.spatial,
            &mut coordinator,
            artillery_shells,
            firing_reveals,
            events,
            fog,
            smokes,
            tick,
        );
    });
    crate::perf::timed(perf.as_deref_mut(), "stationary_attack_move", || {
        services::combat::hold_attack_move_engagements(map, entities, &teams, fog, smokes);
    });

    services::shop_items::refresh_breakthrough_auras(entities, &teams);
    crate::game::mortar::advance(
        entities,
        &|owner| {
            players
                .iter()
                .any(|p| p.id == owner && p.has_upgrade(UpgradeKind::MortarAutocast))
        },
        &teams,
        map,
        fog,
        smokes,
        mortar_shells,
        events,
        tick,
    );
    crate::perf::timed(perf.as_deref_mut(), "movement", || {
        services::movement::movement_system_with_context(
            map,
            entities,
            players,
            &pre_command.occupancy,
            &pre_command.spatial,
            tick,
            smokes,
            ability_runtime,
            Some(fog),
        );
    });
    coordinator.begin_pathing_diagnostics("promote_queued_orders", entities);
    crate::perf::timed(perf.as_deref_mut(), "promote_queued_orders", || {
        services::order_queue::promote_ready_orders(
            map,
            entities,
            players,
            fog,
            &mut coordinator,
            smokes,
            ability_runtime,
            mortar_shells,
            events,
            tick,
        );
    });
    if let Some(record) = coordinator.finish_pathing_diagnostics(entities) {
        if let Some(perf) = perf.as_deref_mut() {
            perf.record_pathing(record);
        }
    }
    crate::perf::timed(
        perf.as_deref_mut(),
        "spawn_due_smokes_after_promotions",
        || {
            smokes.spawn_due(tick);
        },
    );
    coordinator.begin_pathing_diagnostics("promoted_awaiting_paths", entities);
    crate::perf::timed(perf.as_deref_mut(), "promoted_awaiting_paths", || {
        coordinator.process_awaiting_paths(entities);
    });
    if let Some(record) = coordinator.finish_pathing_diagnostics(entities) {
        if let Some(perf) = perf.as_deref_mut() {
            perf.record_pathing(record);
        }
    }

    let post_movement = crate::perf::timed(perf.as_deref_mut(), "post_movement_derived", || {
        PostMovementDerivedState::rebuild(map, entities, occupancy_cache)
    });

    if tick.is_multiple_of(10) {
        services::repair::acquire_repairs(entities, &post_movement.spatial, &mut coordinator);
    }
    crate::perf::timed(perf.as_deref_mut(), "combat", || {
        let methamphetamines_researched = |owner| {
            players
                .iter()
                .any(|p| p.id == owner && p.has_upgrade(UpgradeKind::Methamphetamines))
        };
        services::combat::combat_system(
            map,
            entities,
            &teams,
            &methamphetamines_researched,
            &|owner| {
                players
                    .iter()
                    .any(|p| p.id == owner && p.has_upgrade(UpgradeKind::TechniqueCharge))
            },
            &post_movement.spatial,
            &mut coordinator,
            fog,
            smokes,
            panzerfaust_shots,
            direct_shots,
            rng,
            events,
            firing_reveals,
            tick,
        );
    });
    crate::perf::timed(perf.as_deref_mut(), "artillery_point_fire", || {
        services::commands::artillery_point_fire_system(
            map,
            entities,
            players,
            artillery_shells,
            firing_reveals,
            events,
            fog,
            tick,
        );
    });
    crate::perf::timed(perf.as_deref_mut(), "economy", || {
        services::economy::gather_system(
            map,
            entities,
            players,
            &post_movement.occupancy,
            &mut coordinator,
            &teams,
            tick,
        );
    });
    crate::perf::timed(perf.as_deref_mut(), "production", || {
        let pending_spending = services::construction::pending_spending(map, entities, players);
        services::production::production_system(
            map,
            entities,
            players,
            &mut coordinator,
            fog,
            smokes,
            events,
            tick,
            pending_spending,
        );
    });
    crate::perf::timed(perf.as_deref_mut(), "player_ability_cooldowns", || {
        for player in players.iter_mut() {
            player.ability_cooldowns.retain(|_, ticks| {
                *ticks = ticks.saturating_sub(1);
                *ticks > 0
            });
        }
    });
    crate::perf::timed(perf.as_deref_mut(), "construction", || {
        services::construction::construction_system(
            map,
            entities,
            players,
            events,
            fog,
            active_construction_sites,
        );
    });
    crate::perf::timed(perf.as_deref_mut(), "repair", || {
        services::repair::repair_system(entities, players);
    });
    crate::perf::timed(perf.as_deref_mut(), "deconstruction", || {
        services::construction::deconstruction_system(entities, players);
    });
    crate::perf::timed(perf.as_deref_mut(), "mortar_impacts", || {
        let teams = TeamRelations::from_player_teams(players.iter().map(|p| (p.id, p.team_id)));
        mortar_shells.resolve_due(
            entities,
            &teams,
            fog,
            map,
            events,
            firing_reveals,
            tick,
            |owner, x, y| {
                ground_decals.create_mortar_impact(map, owner, x, y);
            },
        );
    });
    crate::perf::timed(perf.as_deref_mut(), "artillery_impacts", || {
        let teams = TeamRelations::from_player_teams(players.iter().map(|p| (p.id, p.team_id)));
        artillery_shells.resolve_due(map, entities, &teams, fog, events, tick, |owner, x, y| {
            ground_decals.create_artillery_impact(map, owner, x, y);
        });
    });
    crate::perf::timed(perf.as_deref_mut(), "ability_runtime", || {
        let teams = TeamRelations::from_player_teams(players.iter().map(|p| (p.id, p.team_id)));
        ability_runtime.tick_projectiles(map, entities, &teams, &post_movement.spatial, tick);
        ability_runtime.tick(entities, tick);
        services::shop_items::heal_seals(entities, &teams, tick);
        services::shop_items::heal_regen(entities, tick);
    });
    crate::perf::timed(perf.as_deref_mut(), "death", || {
        let teams = TeamRelations::from_player_teams(players.iter().map(|p| (p.id, p.team_id)));
        services::death::death_system(
            map,
            ability_runtime,
            entities,
            fog,
            smokes,
            &teams,
            players,
            lingering_sight,
            ground_decals,
            events,
            tick,
        );
    });

    for player in players
        .iter_mut()
        .filter(|p| p.faction_id == crate::rules::faction::CULTIVATORS_FACTION_ID)
    {
        if let Some(unit) = services::adepts::plan_spawn(
            map,
            entities,
            player.id,
            player.cosmic_energy,
            player.adept_respawn.as_ref(),
            tick,
            rng,
        ) {
            let kind = unit.kind;
            entities.insert(unit);
            player.record_entity_created(kind);
            player.adept_respawn = None;
        }
    }
    let pre_collision = crate::perf::timed(perf.as_deref_mut(), "pre_collision_derived", || {
        PreCollisionDerivedState::rebuild(map, entities, occupancy_cache)
    });

    let pre_collision_positions =
        crate::perf::timed(perf.as_deref_mut(), "pre_collision_positions", || {
            entities
                .iter()
                .filter(|entity| entity.is_unit())
                .map(|entity| (entity.id, (entity.pos_x(), entity.pos_y())))
                .collect::<HashMap<_, _>>()
        });
    let wire_deaths = crate::perf::timed(perf.as_deref_mut(), "collision", || {
        services::movement::resolve_collisions_with_teams(
            entities,
            &pre_collision.spatial,
            map,
            &pre_collision.occupancy,
            &teams,
        )
    });
    if wire_deaths {
        services::death::death_system(
            map,
            ability_runtime,
            entities,
            fog,
            smokes,
            &teams,
            players,
            lingering_sight,
            ground_decals,
            events,
            tick,
        );
    }

    crate::perf::timed(perf.as_deref_mut(), "entrenchment", || {
        let entrenchment_researched = |owner| {
            players
                .iter()
                .any(|p| p.id == owner && p.has_upgrade(UpgradeKind::Entrenchment))
        };
        let pre_collision_position = |entity_id| pre_collision_positions.get(&entity_id).copied();
        services::entrenchment::entrenchment_system(
            map,
            entities,
            &entrenchment_researched,
            &pre_collision_position,
            &pre_collision.occupancy,
            trenches,
        );
    });

    crate::perf::timed(perf.as_deref_mut(), "supply", || {
        services::supply::recompute_supply(players, entities);
    });

    sync_unit_research(entities, |owner, upgrade| {
        players
            .iter()
            .any(|p| p.id == owner && p.has_upgrade(upgrade))
    });
    crate::perf::timed(perf, "final_derived", || {
        FinalDerivedState::rebuild(map, entities).spatial
    })
}

pub(super) fn sync_unit_research(
    entities: &mut EntityStore,
    researched: impl Fn(u32, UpgradeKind) -> bool,
) {
    for id in entities.ids() {
        let Some(entity) = entities.get_mut(id) else {
            continue;
        };
        match entity.kind {
            EntityKind::Tank => {
                if let Some(combat) = entity.combat.as_mut() {
                    combat.tank_plus = researched(entity.owner, UpgradeKind::TankPlus);
                }
            }
            EntityKind::Rifleman => {
                if let Some(combat) = entity.combat.as_mut() {
                    let unlocked = researched(entity.owner, UpgradeKind::Binoculars);
                    if combat.binoculars_researched && !unlocked {
                        // Lab can revoke research or transfer a focusing Rifleman.
                        combat.setup = WeaponSetup::Packed;
                        combat.emplacement_facing = None;
                        combat.pending_redeploy_facing = None;
                    }
                    combat.binoculars_researched = unlocked;
                }
            }
            _ => {}
        }
    }
}

pub(crate) use services::supply::recompute_supply;

#[cfg(test)]
mod tests {
    use std::collections::HashMap;

    use super::*;
    use crate::game::entity::{EntityKind, Order};
    use crate::game::fog::Fog;
    use crate::game::map::Map;
    use crate::protocol::terrain;

    use crate::rng::PortableRng;
    use rand::SeedableRng;

    fn flat_map(size: u32) -> Map {
        Map {
            width: size,
            height: size,
            terrain: vec![terrain::GRASS; (size * size) as usize],
            starts: vec![(4, 4)],
            ..Default::default()
        }
    }

    fn player_state(id: u32) -> PlayerState {
        PlayerState {
            cosmic_energy: 0,
            adept_respawn: None,
            id,
            team_id: id,
            faction_id: "kriegsia".to_string(),
            name: format!("Player {id}"),
            color: "#fff".to_string(),
            start_tile: (4, 4),
            steel: 1_000,
            oil: 1_000,
            supply_used: 0,
            is_ai: false,
            score: crate::game::ScoreState::default(),
            upgrades: Default::default(),
            ability_cooldowns: Default::default(),
            auto_build: Default::default(),
        }
    }

    #[test]
    fn construction_waits_on_unit_body_before_collision_cleanup() {
        let map = flat_map(24);
        let mut entities = EntityStore::new();
        let mut players = vec![player_state(1)];
        let fog = Fog::new(map.width, map.height);
        let mut pathing = PathingService::new(1024, 16);
        let mut events: HashMap<u32, Vec<Event>> = HashMap::new();
        let mut lingering_sight = Vec::new();
        let mut firing_reveals = Vec::new();
        let mut smokes = SmokeCloudStore::new();
        let mut trenches = TrenchStore::new();
        let mut ground_decals = GroundDecalStore::new();
        let mut ability_runtime = AbilityRuntime::new();
        let mut mortar_shells = MortarShellStore::default();
        let mut artillery_shells = ArtilleryShellStore::default();
        let mut panzerfaust_shots = PanzerfaustShotStore::default();
        let mut active_construction_sites = BTreeSet::new();
        let active_vision_players = BTreeSet::new();

        let worker = entities
            .spawn_unit(1, EntityKind::Worker, 400.0, 390.0)
            .expect("worker kind should be valid");
        entities
            .get_mut(worker)
            .expect("worker should exist")
            .set_order(Order::build(EntityKind::Depot, 10, 10));

        let blocker = entities
            .spawn_unit(1, EntityKind::Rifleman, 386.0, 336.0)
            .expect("rifleman kind should be valid");
        entities
            .spawn_unit(1, EntityKind::Rifleman, 387.0, 336.0)
            .expect("rifleman kind should be valid");
        assert_eq!(map.tile_of(386.0, 336.0), (12, 10));

        run_tick(
            &map,
            &mut entities,
            &mut players,
            &active_vision_players,
            &fog,
            &BuildingMemory::default(),
            &mut pathing,
            &mut OccupancyCache::default(),
            &mut PortableRng::seed_from_u64(0),
            &mut lingering_sight,
            &mut firing_reveals,
            &mut smokes,
            &mut trenches,
            &mut ground_decals,
            &mut ability_runtime,
            &mut mortar_shells,
            &mut artillery_shells,
            &mut panzerfaust_shots,
            &mut crate::game::direct_shot::DirectShotStore::default(),
            &mut active_construction_sites,
            Vec::new(),
            &mut events,
            1,
            None,
        );

        assert!(
            entities.iter().all(|e| e.kind != EntityKind::Depot),
            "construction should not spawn the scaffold before collision cleanup while a unit body intersects the footprint"
        );
        assert!(
            matches!(
                entities
                    .get(worker)
                    .expect("worker should survive")
                    .build_phase(),
                Some(crate::game::entity::BuildPhase::WaitingAtSite)
            ),
            "blocked construction should keep the worker order during the grace window"
        );
        assert!(
            entities.get(blocker).is_some(),
            "blocking unit should survive the delayed construction"
        );
        assert!(
            events.get(&1).is_none_or(Vec::is_empty),
            "unit-blocked construction should not notify the owner before timeout"
        );
    }
}
