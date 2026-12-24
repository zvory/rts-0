use rts_rules::math::GameplayMath as _;
use std::collections::{BTreeMap, BTreeSet};

use crate::ai_core::facts::{AiFacts, ProductionBuildingFact};
use crate::ai_core::observation::{AiEntityState, AiEntitySummary, AiResourceSummary};
use crate::ai_shared;
use crate::sdk::actions::{ActionBudget, ActionReservations, AiActionRequest};
use rts_rules;
use rts_rules::faction::AbilityKind;
use rts_sim::game::command::SimCommand as Command;
use rts_sim::game::entity::{EntityKind, RallyKind};
use rts_sim::game::upgrade::{self, UpgradeKind};

pub(crate) type SpendBudget = ActionBudget;
pub(crate) type AiReservations = ActionReservations;

pub(crate) struct AiActionContext<'a> {
    _facts: &'a AiFacts,
    budget: SpendBudget,
    reservations: AiReservations,
    emitted: Vec<AiActionRequest>,
    command_trace: Vec<String>,
    /// Whether `mark` tags the command trace (Jeff's AI V1.1), and the trace lines tagged so far.
    marking: bool,
    marked: usize,
}

impl<'a> AiActionContext<'a> {
    pub(crate) fn new(facts: &'a AiFacts, budget: SpendBudget) -> Self {
        Self {
            _facts: facts,
            budget,
            reservations: AiReservations::default(),
            emitted: Vec::new(),
            command_trace: Vec::new(),
            marking: false,
            marked: 0,
        }
    }

    /// Lets `mark` tag the command trace.
    pub(crate) fn set_marking(&mut self, on: bool) {
        self.marking = on;
    }

    /// Tags every command traced since the last mark with the system that issued it, for the
    /// decision trace only.
    pub(crate) fn mark(&mut self, source: &str) {
        if !self.marking {
            return;
        }
        for line in &mut self.command_trace[self.marked..] {
            line.push_str(" src=");
            line.push_str(source);
        }
        self.marked = self.command_trace.len();
    }

    pub(crate) fn budget(&self) -> &SpendBudget {
        &self.budget
    }

    pub(crate) fn holdback_resources(&mut self, steel: u32, oil: u32) {
        self.budget.holdback_resources(steel, oil);
    }

    pub(crate) fn reservations(&self) -> &AiReservations {
        &self.reservations
    }

    pub(crate) fn command_trace(&self) -> &[String] {
        &self.command_trace
    }

    pub(crate) fn emitted_len(&self) -> usize {
        self.emitted.len()
    }

    /// Units given an order since `start`, in emission order, each flagged when the order was a
    /// Hold Position.
    pub(crate) fn unit_orders_since(&self, start: usize) -> Vec<(u32, bool)> {
        self.emitted
            .iter()
            .skip(start)
            .flat_map(|action| {
                let (units, hold): (&[u32], bool) = match action {
                    AiActionRequest::HoldPosition { units, .. } => (units, true),
                    AiActionRequest::FormationMove { units, .. }
                    | AiActionRequest::Move { units, .. }
                    | AiActionRequest::AttackMove { units, .. }
                    | AiActionRequest::Attack { units, .. }
                    | AiActionRequest::ClearObstacleArea { units, .. }
                    | AiActionRequest::Gather { units, .. }
                    | AiActionRequest::Build { units, .. }
                    | AiActionRequest::SetupAntiTankGuns { units, .. }
                    | AiActionRequest::PointTanks { units, .. }
                    | AiActionRequest::UseAbility { units, .. }
                    | AiActionRequest::VectorField { units, .. } => (units, false),
                    AiActionRequest::Train { .. }
                    | AiActionRequest::SetRally { .. }
                    | AiActionRequest::AdjustProductionRepeat { .. }
                    | AiActionRequest::Research { .. } => (&[], false),
                };
                units.iter().map(move |unit| (*unit, hold))
            })
            .collect()
    }

    pub(crate) fn emit_action(&mut self, action: AiActionRequest) {
        let command = crate::action_emitter::emit_request(action.clone());
        self.command_trace.push(command_trace_label(&command));
        self.emitted.push(action);
    }

    pub(crate) fn into_commands(self) -> Vec<Command> {
        self.emitted
            .into_iter()
            .map(crate::action_emitter::emit_request)
            .collect()
    }

    pub(crate) fn reserve_worker_from_pools(&mut self, worker_pools: &[&[u32]]) -> Option<u32> {
        for pool in worker_pools {
            for worker in *pool {
                if self.reservations.reserve_worker(*worker) {
                    return Some(*worker);
                }
            }
        }
        None
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct ReservationCounts {
    pub(crate) workers: usize,
    pub(crate) resource_nodes: usize,
    pub(crate) production_buildings: usize,
}

impl AiReservations {
    pub(crate) fn counts(&self) -> ReservationCounts {
        let counts = ActionReservations::snapshot_counts(self);
        ReservationCounts {
            workers: counts.actors,
            resource_nodes: counts.resource_nodes,
            production_buildings: counts.producers,
        }
    }
}

pub(crate) fn command_trace_label(command: &Command) -> String {
    match command {
        Command::Move {
            units,
            x,
            y,
            queued,
        } => format!(
            "move units={} x={:.1} y={:.1} queued={}",
            id_list(units),
            x,
            y,
            queued
        ),
        Command::FormationMove {
            units,
            points,
            attack_move,
            queued,
        } => format!(
            "formationMove units={} points={} attack_move={} queued={}",
            id_list(units),
            points.len(),
            attack_move,
            queued
        ),
        Command::Attack {
            units,
            target,
            queued,
        } => format!(
            "attack units={} target={} queued={}",
            id_list(units),
            target,
            queued
        ),
        Command::AttackTankTrapCluster {
            units,
            target,
            queued,
        } => format!(
            "attack_tank_trap_cluster units={} target={} queued={}",
            id_list(units),
            target,
            queued
        ),
        Command::ClearObstacleArea {
            units,
            target,
            queued,
        } => format!(
            "clear_obstacle_area units={} target={} queued={}",
            id_list(units),
            target,
            queued
        ),
        Command::AttackMove {
            units,
            x,
            y,
            queued,
        } => format!(
            "attack_move units={} x={:.1} y={:.1} queued={}",
            id_list(units),
            x,
            y,
            queued
        ),
        Command::Gather {
            units,
            node,
            queued,
        } => format!(
            "gather units={} node={} queued={}",
            id_list(units),
            node,
            queued
        ),
        Command::Build {
            units,
            building,
            tile_x,
            tile_y,
            queued,
        } => format!(
            "build units={} building={:?} tile={},{} queued={}",
            id_list(units),
            building,
            tile_x,
            tile_y,
            queued
        ),
        Command::Repair {
            units,
            target,
            queued,
        } => format!(
            "repair units={} target={} queued={}",
            id_list(units),
            target,
            queued
        ),
        Command::Deconstruct {
            units,
            target,
            queued,
        } => format!(
            "deconstruct units={} target={} queued={}",
            id_list(units),
            target,
            queued
        ),
        Command::Train { building, unit } => {
            format!("train building={} unit={:?}", building, unit)
        }
        Command::AdjustProductionRepeat {
            buildings,
            unit,
            delta,
        } => format!(
            "adjust_production_repeat buildings={} unit={:?} delta={}",
            id_list(buildings),
            unit,
            delta
        ),
        Command::SetAutoBuildSettings {
            paused,
            reserve_steel,
            reserve_oil,
        } => format!(
            "set_auto_build_settings paused={} reserve_steel={} reserve_oil={}",
            paused, reserve_steel, reserve_oil
        ),
        Command::Research { building, upgrade } => {
            format!("research building={} upgrade={:?}", building, upgrade)
        }
        Command::Cancel { building, .. } => format!("cancel building={}", building),
        Command::PointTanks { units, x, y, .. } => {
            format!("pointTanks units={} x={x} y={y}", id_list(units))
        }
        Command::Stop { units } => format!("stop units={}", id_list(units)),
        Command::HoldPosition { units, .. } => format!("hold_position units={}", id_list(units)),
        Command::SetRally {
            points: _,
            building,
            x,
            y,
            kind,
            queued,
        } => {
            format!(
                "set_rally building={} x={:.1} y={:.1} kind={:?} queued={}",
                building, x, y, kind, queued
            )
        }
        Command::SetupAntiTankGuns {
            units,
            x,
            y,
            queued,
        } => {
            format!(
                "setup_anti_tank_guns units={} x={:.1} y={:.1} queued={}",
                id_list(units),
                x,
                y,
                queued
            )
        }
        Command::TearDownAntiTankGuns { units } => {
            format!("tear_down_anti_tank_guns units={}", id_list(units))
        }
        Command::VectorField { .. } => "vector_field".into(),
        Command::UseAbility {
            target_id: _,
            units,
            ability,
            x,
            y,
            queued,
        } => format!(
            "use_ability units={} ability={:?} x={:?} y={:?} queued={}",
            id_list(units),
            ability,
            x,
            y,
            queued
        ),
        Command::ArtilleryFire {
            units,
            x,
            y,
            radius_tiles,
            queued,
        } => format!(
            "artillery_fire units={} x={:.1} y={:.1} radius_tiles={:.1} queued={}",
            id_list(units),
            x,
            y,
            radius_tiles,
            queued
        ),
        Command::RecastAbility {
            units,
            ability,
            target_object_id,
            queued,
        } => format!(
            "recast_ability units={} ability={:?} target_object_id={:?} queued={}",
            id_list(units),
            ability,
            target_object_id,
            queued
        ),
        Command::SetAutoRepair { units, enabled } => format!(
            "set_auto_repair units={} enabled={}",
            id_list(units),
            enabled
        ),
        Command::SetAutocast {
            units,
            ability,
            enabled,
        } => format!(
            "set_autocast units={} ability={:?} enabled={}",
            id_list(units),
            ability,
            enabled
        ),
        Command::Rejected { reason } => format!("rejected reason={:?}", reason),
    }
}

fn id_list(ids: &[u32]) -> String {
    ids.iter().map(u32::to_string).collect::<Vec<_>>().join(",")
}

pub(crate) struct BuildPlacementRequest<'a, F>
where
    F: FnMut(u32, u32) -> bool,
{
    pub(crate) building: EntityKind,
    pub(crate) map_width: u32,
    pub(crate) map_height: u32,
    pub(crate) start_tile: (u32, u32),
    pub(crate) search: ai_shared::BuildSearch,
    pub(crate) skip_tiles: &'a BTreeSet<(u32, u32)>,
    pub(crate) placeable: F,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct BuildAction {
    pub(crate) worker: u32,
    pub(crate) building: EntityKind,
    pub(crate) tile_x: u32,
    pub(crate) tile_y: u32,
}

pub(crate) fn try_build<F>(
    ctx: &mut AiActionContext<'_>,
    worker_pools: &[&[u32]],
    mut request: BuildPlacementRequest<'_, F>,
) -> Option<BuildAction>
where
    F: FnMut(u32, u32) -> bool,
{
    if !ctx.budget.can_afford_building(request.building) {
        return None;
    }
    let (tile_x, tile_y) = ai_shared::find_build_spot_near_start_with(
        request.map_width,
        request.map_height,
        request.start_tile,
        request.building,
        request.search,
        request.skip_tiles,
        &mut request.placeable,
    )?;
    try_build_at(ctx, worker_pools, request.building, tile_x, tile_y)
}

pub(crate) fn try_build_at(
    ctx: &mut AiActionContext<'_>,
    worker_pools: &[&[u32]],
    building: EntityKind,
    tile_x: u32,
    tile_y: u32,
) -> Option<BuildAction> {
    if !ctx.budget.can_afford_building(building) {
        return None;
    }
    let worker = ctx.reserve_worker_from_pools(worker_pools)?;
    if !ctx.budget.reserve_building(building) {
        return None;
    }
    ctx.emit_action(AiActionRequest::Build {
        units: vec![worker],
        building,
        tile_x,
        tile_y,
        queued: false,
    });
    Some(BuildAction {
        worker,
        building,
        tile_x,
        tile_y,
    })
}

/// Send a worker back to an existing construction site. The simulation validates that the
/// matching unfinished building exists, so this does not reserve its original build cost again.
pub(crate) fn try_resume_construction_at(
    ctx: &mut AiActionContext<'_>,
    worker_pools: &[&[u32]],
    building: EntityKind,
    tile_x: u32,
    tile_y: u32,
) -> Option<BuildAction> {
    let worker = ctx.reserve_worker_from_pools(worker_pools)?;
    ctx.emit_action(AiActionRequest::Build {
        units: vec![worker],
        building,
        tile_x,
        tile_y,
        queued: false,
    });
    Some(BuildAction {
        worker,
        building,
        tile_x,
        tile_y,
    })
}

pub(crate) struct TrainUnitsRequest<'a> {
    pub(crate) buildings: &'a [ProductionBuildingFact],
    pub(crate) unit_priorities: &'a [EntityKind],
    pub(crate) completed_building_kinds: &'a [EntityKind],
    pub(crate) completed_upgrades: &'a [UpgradeKind],
    pub(crate) max_queue_depth: usize,
    pub(crate) save_for_tech: bool,
    pub(crate) current_counts: &'a [(EntityKind, usize)],
    pub(crate) max_counts: &'a [(EntityKind, usize)],
    pub(crate) balance_unit_priorities: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct TrainAction {
    pub(crate) building: u32,
    pub(crate) unit: EntityKind,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct ResearchAction {
    pub(crate) building: u32,
    pub(crate) upgrade: UpgradeKind,
}

pub(crate) fn try_research_upgrade(
    ctx: &mut AiActionContext<'_>,
    buildings: &[ProductionBuildingFact],
    upgrade: UpgradeKind,
) -> Option<ResearchAction> {
    let definition = upgrade::definition(upgrade);
    let building = buildings
        .iter()
        .find(|building| building.kind == definition.researched_at && building.queue_len == 0)?;
    if ctx.reservations.production_building_reserved(building.id) {
        return None;
    }
    if !ctx.budget.reserve_upgrade(upgrade) {
        return None;
    }
    ctx.reservations.reserve_production_building(building.id);
    ctx.emit_action(AiActionRequest::Research {
        building: building.id,
        upgrade,
    });
    Some(ResearchAction {
        building: building.id,
        upgrade,
    })
}

pub(crate) fn train_units(
    ctx: &mut AiActionContext<'_>,
    request: TrainUnitsRequest<'_>,
) -> Vec<TrainAction> {
    train_units_with_rally(ctx, request, None)
}

pub(crate) fn train_units_with_rally(
    ctx: &mut AiActionContext<'_>,
    request: TrainUnitsRequest<'_>,
    rally: Option<(f32, f32)>,
) -> Vec<TrainAction> {
    train_units_with_rally_for_unit(ctx, request, move |_| {
        rally.map(|(x, y)| (x, y, RallyKind::AttackMove))
    })
}

pub(crate) fn train_units_with_rally_for_unit<F>(
    ctx: &mut AiActionContext<'_>,
    request: TrainUnitsRequest<'_>,
    mut rally_for_unit: F,
) -> Vec<TrainAction>
where
    F: FnMut(EntityKind) -> Option<(f32, f32, RallyKind)>,
{
    if request.save_for_tech {
        return Vec::new();
    }

    let mut current_counts: BTreeMap<EntityKind, usize> =
        request.current_counts.iter().copied().collect();
    let max_counts: BTreeMap<EntityKind, usize> = request.max_counts.iter().copied().collect();
    let mut trained = Vec::new();

    for building in request.buildings {
        if building.queue_len >= request.max_queue_depth {
            continue;
        }
        if ctx.reservations.production_building_reserved(building.id) {
            continue;
        }

        let Some(unit) = train_unit_choice(TrainUnitChoiceRequest {
            unit_priorities: request.unit_priorities,
            trainable: rts_rules::economy::trainable_units(building.kind),
            completed_building_kinds: request.completed_building_kinds,
            completed_upgrades: request.completed_upgrades,
            current_counts: &current_counts,
            max_counts: &max_counts,
            balance_unit_priorities: request.balance_unit_priorities,
            budget: &ctx.budget,
        }) else {
            continue;
        };

        if !ctx.budget.reserve_unit(unit) {
            continue;
        }
        ctx.reservations.reserve_production_building(building.id);
        *current_counts.entry(unit).or_default() += 1;
        if let Some((x, y, kind)) = rally_for_unit(unit) {
            ctx.emit_action(AiActionRequest::SetRally {
                building: building.id,
                x,
                y,
                kind,
                queued: false,
            });
        }
        ctx.emit_action(AiActionRequest::Train {
            building: building.id,
            unit,
        });
        trained.push(TrainAction {
            building: building.id,
            unit,
        });
    }

    trained
}

struct TrainUnitChoiceRequest<'a> {
    unit_priorities: &'a [EntityKind],
    trainable: &'a [EntityKind],
    completed_building_kinds: &'a [EntityKind],
    completed_upgrades: &'a [UpgradeKind],
    current_counts: &'a BTreeMap<EntityKind, usize>,
    max_counts: &'a BTreeMap<EntityKind, usize>,
    balance_unit_priorities: bool,
    budget: &'a SpendBudget,
}

fn train_unit_choice(request: TrainUnitChoiceRequest<'_>) -> Option<EntityKind> {
    let mut eligible = Vec::new();
    for (index, unit) in request.unit_priorities.iter().copied().enumerate() {
        if !request.trainable.contains(&unit) {
            continue;
        }
        if !rts_rules::economy::train_requirement_met_with_at_gun_history(
            unit,
            request.completed_building_kinds,
            request
                .completed_upgrades
                .contains(&UpgradeKind::AntiTankGunUnlock),
        ) {
            continue;
        }
        if upgrade::required_for_unit(unit)
            .is_some_and(|upgrade| !request.completed_upgrades.contains(&upgrade))
        {
            continue;
        }
        let current = request.current_counts.get(&unit).copied().unwrap_or(0);
        if request
            .max_counts
            .get(&unit)
            .map(|max| current >= *max)
            .unwrap_or(false)
        {
            continue;
        }
        if !request.budget.can_afford_unit(unit) {
            continue;
        }
        eligible.push((index, unit));
    }

    if request.balance_unit_priorities {
        eligible
            .into_iter()
            .min_by_key(|(index, unit)| {
                (
                    request.current_counts.get(unit).copied().unwrap_or(0),
                    *index,
                )
            })
            .map(|(_, unit)| unit)
    } else {
        eligible.into_iter().map(|(_, unit)| unit).next()
    }
}

pub(crate) struct ResourceAssignmentPolicy<'a> {
    pub(crate) workers: &'a [AiEntitySummary],
    pub(crate) resources: &'a [AiResourceSummary],
    pub(crate) resource_kind: EntityKind,
    pub(crate) assignable_node_ids: &'a BTreeSet<u32>,
    pub(crate) candidate_worker_ids: Option<&'a [u32]>,
    pub(crate) skip_workers: &'a BTreeSet<u32>,
    pub(crate) pre_reserved_nodes: &'a BTreeSet<u32>,
    pub(crate) idle_only: bool,
    pub(crate) allow_latched_reassignment: bool,
    pub(crate) max_assignments: Option<usize>,
    pub(crate) max_worker_resource_distance_px: Option<f32>,
    pub(crate) remote_worker_assignment_fallback: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct ResourceAssignment {
    pub(crate) worker: u32,
    pub(crate) node: u32,
}

pub(crate) fn assign_workers_to_resource(
    ctx: &mut AiActionContext<'_>,
    policy: ResourceAssignmentPolicy<'_>,
) -> Vec<ResourceAssignment> {
    // Pump Jacks are permanent depot-owned background jobs. Reserving an Engineer or emitting a
    // manual build command here would only compete with the authoritative automatic job.
    if !policy.resource_kind.is_node() || policy.resource_kind == EntityKind::Oil {
        return Vec::new();
    }

    let workers_by_id: BTreeMap<u32, &AiEntitySummary> = policy
        .workers
        .iter()
        .map(|worker| (worker.id, worker))
        .collect();
    let candidate_ids = candidate_worker_ids(policy.workers, policy.candidate_worker_ids);
    let mut assignments = Vec::new();

    for worker_id in candidate_ids {
        if policy
            .max_assignments
            .map(|max| assignments.len() >= max)
            .unwrap_or(false)
        {
            break;
        }
        if ctx.reservations.worker_reserved(worker_id) || policy.skip_workers.contains(&worker_id) {
            continue;
        }
        let Some(worker) = workers_by_id.get(&worker_id).copied() else {
            continue;
        };
        if worker.state == AiEntityState::Build {
            continue;
        }
        if policy.idle_only && worker.state != AiEntityState::Idle {
            continue;
        }
        if worker.latched_node.is_some() && !policy.allow_latched_reassignment {
            continue;
        }

        let Some(node) = nearest_unreserved_node(worker, &policy, ctx.reservations()) else {
            continue;
        };
        ctx.reservations.reserve_worker(worker.id);
        ctx.reservations.reserve_resource_node(node);
        ctx.emit_action(AiActionRequest::Gather {
            units: vec![worker.id],
            node,
            queued: false,
        });
        assignments.push(ResourceAssignment {
            worker: worker.id,
            node,
        });
    }

    assignments
}

#[cfg(test)]
pub(crate) fn ready_attack_wave<T>(
    units: impl IntoIterator<Item = T>,
    min_size: usize,
    mut select: impl FnMut(T) -> Option<u32>,
) -> Option<Vec<u32>> {
    let mut ids: Vec<u32> = units.into_iter().filter_map(&mut select).collect();
    ids.sort_unstable();
    ids.dedup();
    (ids.len() >= min_size).then_some(ids)
}

pub(crate) fn attack_move_units(
    ctx: &mut AiActionContext<'_>,
    units: impl IntoIterator<Item = u32>,
    x: f32,
    y: f32,
) -> Option<Vec<u32>> {
    let mut units: Vec<u32> = units.into_iter().collect();
    units.sort_unstable();
    units.dedup();
    if units.is_empty() {
        return None;
    }
    ctx.emit_action(AiActionRequest::AttackMove {
        units: units.clone(),
        x,
        y,
        queued: false,
    });
    Some(units)
}

pub(crate) fn move_units(
    ctx: &mut AiActionContext<'_>,
    units: impl IntoIterator<Item = u32>,
    x: f32,
    y: f32,
) -> Option<Vec<u32>> {
    move_units_with_queue(ctx, units, x, y, false)
}

pub(crate) fn move_units_with_queue(
    ctx: &mut AiActionContext<'_>,
    units: impl IntoIterator<Item = u32>,
    x: f32,
    y: f32,
    queued: bool,
) -> Option<Vec<u32>> {
    let mut units: Vec<u32> = units.into_iter().collect();
    units.sort_unstable();
    units.dedup();
    if units.is_empty() {
        return None;
    }
    ctx.emit_action(AiActionRequest::Move {
        units: units.clone(),
        x,
        y,
        queued,
    });
    Some(units)
}

/// One drawn line for `units`: the game lays its slots along `points` and hands them out by unit id,
/// each to the free slot nearest it (Jeff's AI V1.1's squad lines, `jeff_v1_1::squad`).
pub(crate) fn formation_move_units(
    ctx: &mut AiActionContext<'_>,
    units: impl IntoIterator<Item = u32>,
    points: Vec<(f32, f32)>,
    attack_move: bool,
) -> Option<Vec<u32>> {
    let mut units: Vec<u32> = units.into_iter().collect();
    units.sort_unstable();
    units.dedup();
    if units.is_empty() || points.len() < 2 {
        return None;
    }
    ctx.emit_action(AiActionRequest::FormationMove {
        units: units.clone(),
        points,
        attack_move,
        queued: false,
    });
    Some(units)
}

pub(crate) fn setup_anti_tank_guns(
    ctx: &mut AiActionContext<'_>,
    units: impl IntoIterator<Item = u32>,
    x: f32,
    y: f32,
    queued: bool,
) -> Option<Vec<u32>> {
    let mut units: Vec<u32> = units.into_iter().collect();
    units.sort_unstable();
    units.dedup();
    if units.is_empty() {
        return None;
    }
    ctx.emit_action(AiActionRequest::SetupAntiTankGuns {
        units: units.clone(),
        x,
        y,
        queued,
    });
    Some(units)
}

pub(crate) fn hold_position_units(
    ctx: &mut AiActionContext<'_>,
    units: impl IntoIterator<Item = u32>,
) -> Option<Vec<u32>> {
    let mut units: Vec<u32> = units.into_iter().collect();
    units.sort_unstable();
    units.dedup();
    if units.is_empty() {
        return None;
    }
    ctx.emit_action(AiActionRequest::HoldPosition {
        units: units.clone(),
        queued: false,
    });
    Some(units)
}

pub(crate) fn attack_units(
    ctx: &mut AiActionContext<'_>,
    units: impl IntoIterator<Item = u32>,
    target: u32,
) -> Option<Vec<u32>> {
    let mut units: Vec<u32> = units.into_iter().collect();
    units.sort_unstable();
    units.dedup();
    if units.is_empty() {
        return None;
    }
    ctx.emit_action(AiActionRequest::Attack {
        units: units.clone(),
        target,
        queued: false,
    });
    Some(units)
}

/// Order `units` to clear the Tank Traps around `trap`, a completed trap in sight. They shoot every
/// trap within four tiles of it before ordinary targets.
pub(crate) fn clear_obstacle_area(
    ctx: &mut AiActionContext<'_>,
    units: impl IntoIterator<Item = u32>,
    trap: u32,
) -> Option<Vec<u32>> {
    let mut units: Vec<u32> = units.into_iter().collect();
    units.sort_unstable();
    units.dedup();
    if units.is_empty() {
        return None;
    }
    ctx.emit_action(AiActionRequest::ClearObstacleArea {
        units: units.clone(),
        target: trap,
        queued: false,
    });
    Some(units)
}

/// Orders `building` before its cost is banked: the simulation charges a building when its foundation
/// goes down, and a builder that arrives short of the money waits at the site. What the budget has
/// of the cost is held back for the rest of the decision. With `approach` the builder walks there
/// first.
pub(crate) fn try_build_at_on_credit(
    ctx: &mut AiActionContext<'_>,
    worker_pools: &[&[u32]],
    building: EntityKind,
    tile_x: u32,
    tile_y: u32,
    approach: Option<(f32, f32)>,
) -> Option<BuildAction> {
    let worker = ctx.reserve_worker_from_pools(worker_pools)?;
    let (steel, oil) = rts_rules::economy::cost(building);
    ctx.budget.holdback_resources(steel, oil);
    if let Some((x, y)) = approach {
        ctx.emit_action(AiActionRequest::Move {
            units: vec![worker],
            x,
            y,
            queued: false,
        });
    }
    ctx.emit_action(AiActionRequest::Build {
        units: vec![worker],
        building,
        tile_x,
        tile_y,
        queued: approach.is_some(),
    });
    Some(BuildAction {
        worker,
        building,
        tile_x,
        tile_y,
    })
}

pub(crate) fn try_move_then_build_at(
    ctx: &mut AiActionContext<'_>,
    worker_pools: &[&[u32]],
    building: EntityKind,
    tile_x: u32,
    tile_y: u32,
    approach: (f32, f32),
) -> Option<BuildAction> {
    if !ctx.budget.can_afford_building(building) {
        return None;
    }
    let worker = ctx.reserve_worker_from_pools(worker_pools)?;
    if !ctx.budget.reserve_building(building) {
        return None;
    }
    ctx.emit_action(AiActionRequest::Move {
        units: vec![worker],
        x: approach.0,
        y: approach.1,
        queued: false,
    });
    ctx.emit_action(AiActionRequest::Build {
        units: vec![worker],
        building,
        tile_x,
        tile_y,
        queued: true,
    });
    Some(BuildAction {
        worker,
        building,
        tile_x,
        tile_y,
    })
}

pub(crate) fn use_world_ability(
    ctx: &mut AiActionContext<'_>,
    unit: u32,
    ability: AbilityKind,
    x: f32,
    y: f32,
) {
    ctx.emit_action(AiActionRequest::UseAbility {
        units: vec![unit],
        ability,
        target_id: None,
        x: Some(x),
        y: Some(y),
        queued: false,
    });
}

pub(crate) fn select_ready_combat_units(
    units: &[AiEntitySummary],
    kinds: &[EntityKind],
) -> Vec<u32> {
    select_ready_combat_units_excluding(units, kinds, &BTreeSet::new())
}

pub(crate) fn select_ready_combat_units_excluding(
    units: &[AiEntitySummary],
    kinds: &[EntityKind],
    excluded_units: &BTreeSet<u32>,
) -> Vec<u32> {
    let mut selected: Vec<u32> = units
        .iter()
        .filter(|unit| {
            unit.free_for_combat && kinds.contains(&unit.kind) && !excluded_units.contains(&unit.id)
        })
        .map(|unit| unit.id)
        .collect();
    selected.sort_unstable();
    selected
}

#[allow(dead_code)]
pub(crate) fn stage_units_toward(
    ctx: &mut AiActionContext<'_>,
    units: impl IntoIterator<Item = u32>,
    from: (f32, f32),
    to: (f32, f32),
    tile_size: u32,
    distance_tiles: f32,
) -> Option<Vec<u32>> {
    let (x, y) = point_toward(from, to, distance_tiles * tile_size as f32);
    attack_move_units(ctx, units, x, y)
}

fn candidate_worker_ids(workers: &[AiEntitySummary], explicit_ids: Option<&[u32]>) -> Vec<u32> {
    let ids: Vec<u32> = explicit_ids
        .map(|ids| ids.to_vec())
        .unwrap_or_else(|| workers.iter().map(|worker| worker.id).collect());
    let mut seen = BTreeSet::new();
    ids.into_iter().filter(|id| seen.insert(*id)).collect()
}

fn nearest_unreserved_node(
    worker: &AiEntitySummary,
    policy: &ResourceAssignmentPolicy<'_>,
    reservations: &AiReservations,
) -> Option<u32> {
    let mut best_local: Option<(u32, f32)> = None;
    let mut best_remote: Option<(u32, f32)> = None;
    let max_distance2 = policy
        .max_worker_resource_distance_px
        .filter(|distance| distance.is_finite() && *distance >= 0.0)
        .map(|distance| distance * distance);
    for node in policy.resources {
        if node.kind != policy.resource_kind || node.remaining == 0 {
            continue;
        }
        if !policy.assignable_node_ids.contains(&node.id) {
            continue;
        }
        if policy.pre_reserved_nodes.contains(&node.id)
            || reservations.resource_node_reserved(node.id)
        {
            continue;
        }
        let d = dist2(worker.x, worker.y, node.x, node.y);
        let beyond_preferred_distance = max_distance2.map(|max| d > max).unwrap_or(false);
        if beyond_preferred_distance && !policy.remote_worker_assignment_fallback {
            continue;
        }
        let best = if beyond_preferred_distance {
            &mut best_remote
        } else {
            &mut best_local
        };
        let better = best
            .map(|(best_id, best_dist)| d < best_dist || (d == best_dist && node.id < best_id))
            .unwrap_or(true);
        if better {
            *best = Some((node.id, d));
        }
    }
    best_local.or(best_remote).map(|(id, _)| id)
}

fn dist2(ax: f32, ay: f32, bx: f32, by: f32) -> f32 {
    let dx = ax - bx;
    let dy = ay - by;
    dx * dx + dy * dy
}

#[allow(dead_code)]
fn point_toward(from: (f32, f32), to: (f32, f32), distance: f32) -> (f32, f32) {
    let dx = to.0 - from.0;
    let dy = to.1 - from.1;
    let len = (dx * dx + dy * dy).det_sqrt();
    if len <= f32::EPSILON {
        return from;
    }
    let clamped = distance.min(len);
    (from.0 + dx / len * clamped, from.1 + dy / len * clamped)
}

#[cfg(test)]
mod tests;
