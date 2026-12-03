use std::collections::{BTreeMap, BTreeSet};

use rts_rules::faction::AbilityKind;
use rts_rules::faction::AbilityTargetMode;
use rts_rules::faction::UpgradeKind;
use rts_rules::EntityKind;
use rts_sim::game::entity::RallyKind;
use rts_sim::game::upgrade;

use super::{AiCost, AiFrame};

/// Maximum actions retained from one strategy step.
pub const MAX_ACTIONS_PER_STEP: usize = 256;

/// The independent namespace in which an id is reserved for this think.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ReservationNamespace {
    Actor,
    ResourceNode,
    Producer,
}

/// A fact known by the local action builder that prevented command emission.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ActionBlocker {
    EmptyGroup,
    InvalidFormation,
    EmptyCandidates(ReservationNamespace),
    NoKnownCandidate(ReservationNamespace),
    UnsupportedKind(EntityKind),
    NoCompatibleProducer,
    InsufficientBudget {
        steel: u32,
        oil: u32,
        supply: u32,
    },
    AlreadyReserved {
        namespace: ReservationNamespace,
        id: u32,
    },
    ActionCapacity,
    /// The helper does not cover this ability: wrong targeting mode, a paid ability, or a unit
    /// in the group that does not carry it.
    UnsupportedAbility(AbilityKind),
    /// This step already bought this item for this recipient.
    ItemAlreadyBought {
        recipient: u32,
        item: AbilityKind,
    },
}

/// A local-preflight error. It says nothing about later simulation validation or completion.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ActionError {
    blocker: ActionBlocker,
}

impl ActionError {
    pub fn blocker(&self) -> &ActionBlocker {
        &self.blocker
    }
}

impl From<ActionBlocker> for ActionError {
    fn from(blocker: ActionBlocker) -> Self {
        Self { blocker }
    }
}

/// A canonical non-empty tactical group.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct UnitGroup(Vec<u32>);

impl UnitGroup {
    pub fn new(units: impl IntoIterator<Item = u32>) -> Result<Self, ActionError> {
        let mut units = units.into_iter().collect::<Vec<_>>();
        units.sort_unstable();
        units.dedup();
        if units.is_empty() {
            return Err(ActionBlocker::EmptyGroup.into());
        }
        Ok(Self(units))
    }

    pub fn units(&self) -> &[u32] {
        &self.0
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ActionBudgetSnapshot {
    pub steel: u32,
    pub oil: u32,
    pub free_supply: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ReservationCounts {
    pub actors: usize,
    pub resource_nodes: usize,
    pub producers: usize,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct ActionBudget {
    steel: u32,
    oil: u32,
    free_supply: u32,
}

impl ActionBudget {
    pub(crate) fn new(steel: u32, oil: u32, supply_used: u32, supply_cap: u32) -> Self {
        Self::with_committed_steel(steel, oil, supply_used, supply_cap, 0)
    }

    pub(crate) fn with_committed_steel(
        steel: u32,
        oil: u32,
        supply_used: u32,
        supply_cap: u32,
        committed_steel: u32,
    ) -> Self {
        Self {
            steel: steel.saturating_sub(committed_steel),
            oil,
            free_supply: supply_cap.saturating_sub(supply_used),
        }
    }

    pub(crate) fn free_supply(&self) -> u32 {
        self.free_supply
    }

    pub(crate) fn steel(&self) -> u32 {
        self.steel
    }

    pub(crate) fn oil(&self) -> u32 {
        self.oil
    }

    pub(crate) fn holdback_resources(&mut self, steel: u32, oil: u32) {
        self.steel = self.steel.saturating_sub(steel);
        self.oil = self.oil.saturating_sub(oil);
    }

    pub(crate) fn can_afford_unit(&self, kind: EntityKind) -> bool {
        kind.is_unit() && self.can_afford(cost_for_unit(kind))
    }

    pub(crate) fn can_afford_building(&self, kind: EntityKind) -> bool {
        kind.is_building() && self.can_afford(cost_for_building(kind))
    }

    pub(crate) fn reserve_unit(&mut self, kind: EntityKind) -> bool {
        let cost = cost_for_unit(kind);
        if !kind.is_unit() || !self.can_afford(cost) {
            return false;
        }
        self.reserve(cost);
        true
    }

    pub(crate) fn reserve_building(&mut self, kind: EntityKind) -> bool {
        let cost = cost_for_building(kind);
        if !kind.is_building() || !self.can_afford(cost) {
            return false;
        }
        self.reserve(cost);
        true
    }

    pub(crate) fn reserve_upgrade(&mut self, kind: UpgradeKind) -> bool {
        let definition = upgrade::definition(kind);
        let cost = ActionCost {
            steel: definition.cost_steel,
            oil: definition.cost_oil,
            supply: 0,
        };
        if !self.can_afford(cost) {
            return false;
        }
        self.reserve(cost);
        true
    }

    fn can_afford(&self, cost: ActionCost) -> bool {
        self.steel >= cost.steel && self.oil >= cost.oil && self.free_supply >= cost.supply
    }

    fn reserve(&mut self, cost: ActionCost) {
        self.steel -= cost.steel;
        self.oil -= cost.oil;
        self.free_supply -= cost.supply;
    }

    fn snapshot(&self) -> ActionBudgetSnapshot {
        ActionBudgetSnapshot {
            steel: self.steel,
            oil: self.oil,
            free_supply: self.free_supply,
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct ActionReservations {
    actors: BTreeSet<u32>,
    resource_nodes: BTreeSet<u32>,
    producers: BTreeSet<u32>,
}

impl ActionReservations {
    pub(crate) fn reserve_worker(&mut self, worker: u32) -> bool {
        self.actors.insert(worker)
    }

    pub(crate) fn worker_reserved(&self, worker: u32) -> bool {
        self.actors.contains(&worker)
    }

    pub(crate) fn reserve_resource_node(&mut self, node: u32) -> bool {
        self.resource_nodes.insert(node)
    }

    pub(crate) fn resource_node_reserved(&self, node: u32) -> bool {
        self.resource_nodes.contains(&node)
    }

    pub(crate) fn reserve_production_building(&mut self, producer: u32) -> bool {
        self.producers.insert(producer)
    }

    pub(crate) fn production_building_reserved(&self, producer: u32) -> bool {
        self.producers.contains(&producer)
    }

    pub(crate) fn snapshot_counts(&self) -> ReservationCounts {
        ReservationCounts {
            actors: self.actors.len(),
            resource_nodes: self.resource_nodes.len(),
            producers: self.producers.len(),
        }
    }
}

#[derive(Clone, Copy)]
struct ActionCost {
    steel: u32,
    oil: u32,
    supply: u32,
}

/// A typed, bounded, call-ordered action batch for one strategy think.
#[derive(Debug)]
pub struct AiActions {
    budget: ActionBudget,
    reservations: ActionReservations,
    requests: Vec<AiActionRequest>,
    chat_tags: BTreeSet<super::AiChatTag>,
    owned_kinds: BTreeMap<u32, EntityKind>,
    owned_positions: BTreeMap<u32, (f32, f32)>,
    resource_ids: BTreeSet<u32>,
    /// Dao researches that already hold a price tier: completed, paid and in progress, or
    /// emitted earlier this step.
    dao_tiers_taken: usize,
    shop_deliveries: BTreeSet<(u32, AbilityKind)>,
}

impl AiActions {
    pub(crate) fn for_frame(frame: &AiFrame) -> Self {
        let economy = frame.economy();
        Self {
            budget: ActionBudget::new(
                economy.steel,
                economy.oil,
                economy.supply_used,
                economy.supply_cap,
            ),
            reservations: ActionReservations::default(),
            requests: Vec::new(),
            chat_tags: BTreeSet::new(),
            owned_kinds: frame
                .owned()
                .iter()
                .map(|entity| (entity.id, entity.kind))
                .collect(),
            owned_positions: frame
                .owned()
                .iter()
                .map(|entity| (entity.id, entity.position))
                .collect(),
            resource_ids: frame
                .resources()
                .iter()
                .map(|resource| resource.id)
                .collect(),
            dao_tiers_taken: dao_tiers_taken(frame),
            shop_deliveries: BTreeSet::new(),
        }
    }

    #[cfg(test)]
    pub(crate) fn with_budget(budget: ActionBudget) -> Self {
        Self {
            budget,
            reservations: ActionReservations::default(),
            requests: Vec::new(),
            chat_tags: BTreeSet::new(),
            owned_kinds: BTreeMap::new(),
            owned_positions: BTreeMap::new(),
            resource_ids: BTreeSet::new(),
            dao_tiers_taken: 0,
            shop_deliveries: BTreeSet::new(),
        }
    }

    /// What `research` would pay now for `upgrade`. Dao research gets dearer with each Dao the
    /// player has completed, has paid for, or has emitted earlier this step.
    pub fn research_cost(&self, upgrade: UpgradeKind) -> AiCost {
        if is_dao(upgrade) {
            let (steel, oil, _) = rts_rules::balance::dao_research_tier(self.dao_tiers_taken);
            AiCost { steel, oil }
        } else {
            let definition = upgrade::definition(upgrade);
            AiCost {
                steel: definition.cost_steel,
                oil: definition.cost_oil,
            }
        }
    }

    /// Report a named decision without consuming command capacity or actor reservations.
    pub fn announce(&mut self, tag: super::AiChatTag) {
        self.chat_tags.insert(tag);
    }

    pub(crate) fn take_chat_tags(&mut self) -> BTreeSet<super::AiChatTag> {
        std::mem::take(&mut self.chat_tags)
    }

    pub fn len(&self) -> usize {
        self.requests.len()
    }

    pub fn is_empty(&self) -> bool {
        self.requests.is_empty()
    }

    pub fn remaining_budget(&self) -> ActionBudgetSnapshot {
        self.budget.snapshot()
    }

    pub fn reservation_counts(&self) -> ReservationCounts {
        self.reservations.snapshot_counts()
    }

    pub fn paid_build(
        &mut self,
        workers: &[u32],
        building: EntityKind,
        tile_x: u32,
        tile_y: u32,
    ) -> Result<u32, ActionError> {
        if !building.is_building() {
            return Err(ActionBlocker::UnsupportedKind(building).into());
        }
        let worker = self.preflight_candidate(workers, ReservationNamespace::Actor, None)?;
        let cost = cost_for_building(building);
        self.preflight_cost(cost)?;
        self.preflight_capacity()?;
        self.budget.reserve(cost);
        self.reservations.reserve_worker(worker);
        self.requests.push(AiActionRequest::Build {
            units: vec![worker],
            building,
            tile_x,
            tile_y,
            queued: false,
        });
        Ok(worker)
    }

    /// Send a normal build order before its full cost is banked. The simulation waits
    /// at the site and charges only when the scaffold starts. Reserve the available
    /// portion of the cost locally; never invent future funds or change paid_build.
    pub fn build_when_funded(
        &mut self,
        workers: &[u32],
        building: EntityKind,
        tile_x: u32,
        tile_y: u32,
    ) -> Result<u32, ActionError> {
        if !building.is_building() {
            return Err(ActionBlocker::UnsupportedKind(building).into());
        }
        let worker = self.preflight_candidate(workers, ReservationNamespace::Actor, None)?;
        self.preflight_capacity()?;
        let cost = cost_for_building(building);
        let available = self.remaining_budget();
        self.budget.reserve(ActionCost {
            steel: cost.steel.min(available.steel),
            oil: cost.oil.min(available.oil),
            supply: 0,
        });
        self.reservations.reserve_worker(worker);
        self.requests.push(AiActionRequest::Build {
            units: vec![worker],
            building,
            tile_x,
            tile_y,
            queued: false,
        });
        Ok(worker)
    }

    /// Queue a manual building order without requiring or reserving its price locally.
    /// The server owns payment, automatic-production priority and waiting at the site.
    pub fn queue_build(
        &mut self,
        workers: &[u32],
        building: EntityKind,
        tile_x: u32,
        tile_y: u32,
    ) -> Result<u32, ActionError> {
        self.resume_build(workers, building, tile_x, tile_y)
    }

    pub fn resume_build(
        &mut self,
        workers: &[u32],
        building: EntityKind,
        tile_x: u32,
        tile_y: u32,
    ) -> Result<u32, ActionError> {
        if !building.is_building() {
            return Err(ActionBlocker::UnsupportedKind(building).into());
        }
        let worker = self.preflight_candidate(workers, ReservationNamespace::Actor, None)?;
        self.preflight_capacity()?;
        self.reservations.reserve_worker(worker);
        self.requests.push(AiActionRequest::Build {
            units: vec![worker],
            building,
            tile_x,
            tile_y,
            queued: false,
        });
        Ok(worker)
    }

    pub fn train(&mut self, producers: &[u32], unit: EntityKind) -> Result<u32, ActionError> {
        if !unit.is_unit() {
            return Err(ActionBlocker::UnsupportedKind(unit).into());
        }
        let producer = self.preflight_producer(producers, |kind| {
            rts_rules::economy::trainable_units(kind).contains(&unit)
        })?;
        let cost = cost_for_unit(unit);
        self.preflight_cost(cost)?;
        self.preflight_capacity()?;
        self.budget.reserve(cost);
        self.reservations.reserve_production_building(producer);
        self.requests.push(AiActionRequest::Train {
            building: producer,
            unit,
        });
        Ok(producer)
    }

    /// Queue a manual unit request even before it is funded or the producer completes.
    pub fn queue_train(&mut self, producers: &[u32], unit: EntityKind) -> Result<u32, ActionError> {
        if !unit.is_unit() {
            return Err(ActionBlocker::UnsupportedKind(unit).into());
        }
        let producer = self.preflight_producer(producers, |kind| {
            rts_rules::economy::trainable_units(kind).contains(&unit)
        })?;
        self.preflight_capacity()?;
        self.reservations.reserve_production_building(producer);
        self.requests.push(AiActionRequest::Train {
            building: producer,
            unit,
        });
        Ok(producer)
    }

    /// Set the route followed by units as soon as they leave a production building.
    pub fn set_rally(
        &mut self,
        building: u32,
        x: f32,
        y: f32,
        kind: RallyKind,
        queued: bool,
    ) -> Result<(), ActionError> {
        if !self
            .owned_kinds
            .get(&building)
            .is_some_and(|kind| kind.is_building())
        {
            return Err(ActionBlocker::NoKnownCandidate(ReservationNamespace::Producer).into());
        }
        self.preflight_capacity()?;
        self.requests.push(AiActionRequest::SetRally {
            building,
            x,
            y,
            kind,
            queued,
        });
        Ok(())
    }

    /// Enable or disable one standing production allocation without spending its eventual cost.
    /// The simulation remains authoritative over producer compatibility, repeat state, resources,
    /// and queue insertion. Multiple kinds may be enabled on the same producer in one step.
    pub fn set_production_repeat(
        &mut self,
        producers: &[u32],
        kind: EntityKind,
        enabled: bool,
    ) -> Result<u32, ActionError> {
        if !kind.is_unit() && !kind.is_resource_extractor() {
            return Err(ActionBlocker::UnsupportedKind(kind).into());
        }
        if producers.is_empty() {
            return Err(ActionBlocker::EmptyCandidates(ReservationNamespace::Producer).into());
        }
        let producer = producers
            .iter()
            .find(|id| {
                self.owned_kinds.get(id).is_some_and(|producer_kind| {
                    rts_rules::economy::trainable_units(*producer_kind).contains(&kind)
                })
            })
            .copied()
            .ok_or(ActionBlocker::NoCompatibleProducer)?;
        self.preflight_capacity()?;
        self.requests.push(AiActionRequest::AdjustProductionRepeat {
            buildings: vec![producer],
            unit: kind,
            delta: if enabled { 1 } else { -1 },
        });
        Ok(producer)
    }

    pub fn research(
        &mut self,
        producers: &[u32],
        research: UpgradeKind,
    ) -> Result<u32, ActionError> {
        let definition = upgrade::definition(research);
        let producer =
            self.preflight_producer(producers, |kind| kind == definition.researched_at)?;
        let price = self.research_cost(research);
        let cost = ActionCost {
            steel: price.steel,
            oil: price.oil,
            supply: 0,
        };
        self.preflight_cost(cost)?;
        self.preflight_capacity()?;
        self.budget.reserve(cost);
        self.reservations.reserve_production_building(producer);
        if is_dao(research) {
            self.dao_tiers_taken += 1;
        }
        self.requests.push(AiActionRequest::Research {
            building: producer,
            upgrade: research,
        });
        Ok(producer)
    }

    /// Queue research even before its building completes or resources are available.
    /// Payment and prerequisites are validated by the simulation, as for a human queue.
    pub fn queue_research(
        &mut self,
        producers: &[u32],
        research: UpgradeKind,
    ) -> Result<u32, ActionError> {
        let definition = upgrade::definition(research);
        let producer =
            self.preflight_producer(producers, |kind| kind == definition.researched_at)?;
        self.preflight_capacity()?;
        self.reservations.reserve_production_building(producer);
        // A queued Dao may be paid at once; price later Dao calls this step as if it were.
        if is_dao(research) {
            self.dao_tiers_taken += 1;
        }
        self.requests.push(AiActionRequest::Research {
            building: producer,
            upgrade: research,
        });
        Ok(producer)
    }

    pub fn gather(
        &mut self,
        workers: &[u32],
        nodes: &[u32],
        queued: bool,
    ) -> Result<(u32, u32), ActionError> {
        let worker = self.preflight_candidate(workers, ReservationNamespace::Actor, None)?;
        let node = self.preflight_candidate(
            nodes,
            ReservationNamespace::ResourceNode,
            Some(&self.resource_ids),
        )?;
        self.preflight_capacity()?;
        self.reservations.reserve_worker(worker);
        self.reservations.reserve_resource_node(node);
        self.requests.push(AiActionRequest::Gather {
            units: vec![worker],
            node,
            queued,
        });
        Ok((worker, node))
    }

    pub fn move_group(
        &mut self,
        group: &UnitGroup,
        x: f32,
        y: f32,
        queued: bool,
    ) -> Result<(), ActionError> {
        self.emit_reserved_group(
            group,
            AiActionRequest::Move {
                units: group.0.clone(),
                x,
                y,
                queued,
            },
        )
    }

    /// Spread a tactical group along a world-space polyline using native formation assignment.
    /// Geometry is bounded here; the authoritative simulator resolves reachable body-sized slots.
    pub fn formation_move(
        &mut self,
        group: &UnitGroup,
        points: &[(f32, f32)],
        attack_move: bool,
        queued: bool,
    ) -> Result<(), ActionError> {
        if points.is_empty()
            || points.len() > rts_protocol::MAX_FORMATION_POINTS
            || points.iter().any(|(x, y)| !x.is_finite() || !y.is_finite())
        {
            return Err(ActionBlocker::InvalidFormation.into());
        }
        self.emit_reserved_group(
            group,
            AiActionRequest::FormationMove {
                units: group.0.clone(),
                points: points.to_vec(),
                attack_move,
                queued,
            },
        )
    }

    pub fn attack_move(
        &mut self,
        group: &UnitGroup,
        x: f32,
        y: f32,
        queued: bool,
    ) -> Result<(), ActionError> {
        self.emit_reserved_group(
            group,
            AiActionRequest::AttackMove {
                units: group.0.clone(),
                x,
                y,
                queued,
            },
        )
    }

    /// Issue one Move and its queued waypoints atomically, reserving the group once.
    pub fn move_route(
        &mut self,
        group: &UnitGroup,
        first: (f32, f32),
        queued_waypoints: &[(f32, f32)],
    ) -> Result<(), ActionError> {
        if queued_waypoints.len() >= MAX_ACTIONS_PER_STEP.saturating_sub(self.requests.len()) {
            return Err(ActionBlocker::ActionCapacity.into());
        }
        self.move_group(group, first.0, first.1, false)?;
        for &(x, y) in queued_waypoints {
            self.requests.push(AiActionRequest::Move {
                units: group.0.clone(),
                x,
                y,
                queued: true,
            });
        }
        Ok(())
    }

    /// Issue one attack-move followed by queued attack-moves as a single reserved group action.
    /// The entire route must fit before any request or reservation changes.
    pub fn attack_move_route(
        &mut self,
        group: &UnitGroup,
        first: (f32, f32),
        queued_waypoints: &[(f32, f32)],
    ) -> Result<(), ActionError> {
        if queued_waypoints.len() >= MAX_ACTIONS_PER_STEP.saturating_sub(self.requests.len()) {
            return Err(ActionBlocker::ActionCapacity.into());
        }
        self.attack_move(group, first.0, first.1, false)?;
        for &(x, y) in queued_waypoints {
            self.requests.push(AiActionRequest::AttackMove {
                units: group.0.clone(),
                x,
                y,
                queued: true,
            });
        }
        Ok(())
    }

    pub fn attack(
        &mut self,
        group: &UnitGroup,
        target: u32,
        queued: bool,
    ) -> Result<(), ActionError> {
        self.emit_reserved_group(
            group,
            AiActionRequest::Attack {
                units: group.0.clone(),
                target,
                queued,
            },
        )
    }

    pub fn hold_position(&mut self, group: &UnitGroup, queued: bool) -> Result<(), ActionError> {
        self.emit_reserved_group(
            group,
            AiActionRequest::HoldPosition {
                units: group.0.clone(),
                queued,
            },
        )
    }

    /// Issue an ordinary ability command. The caller observes public own ability readiness;
    /// the authoritative game validates carrier, target, costs and cooldown at execution.
    pub fn use_ability(
        &mut self,
        group: &UnitGroup,
        ability: AbilityKind,
        target: Option<(f32, f32)>,
        queued: bool,
    ) -> Result<(), ActionError> {
        self.emit_reserved_group(
            group,
            AiActionRequest::UseAbility {
                units: group.0.clone(),
                ability,
                x: target.map(|p| p.0),
                y: target.map(|p| p.1),
                target_id: None,
                queued,
            },
        )
    }

    pub fn point_tanks(
        &mut self,
        group: &UnitGroup,
        x: f32,
        y: f32,
        queued: bool,
    ) -> Result<(), ActionError> {
        self.emit_reserved_group(
            group,
            AiActionRequest::PointTanks {
                units: group.0.clone(),
                x,
                y,
                queued,
            },
        )
    }

    pub fn setup_anti_tank_guns(
        &mut self,
        group: &UnitGroup,
        x: f32,
        y: f32,
        queued: bool,
    ) -> Result<(), ActionError> {
        self.emit_reserved_group(
            group,
            AiActionRequest::SetupAntiTankGuns {
                units: group.0.clone(),
                x,
                y,
                queued,
            },
        )
    }

    /// Cast a free self-targeted ability, such as a Novice's Dao choice (`EvolveWind`,
    /// `EvolveWar`, `EvolveMagic`). Every unit must be owned and carry the ability.
    ///
    /// Casts neither reserve their casters nor need them unreserved, so a strategy may cast and
    /// then move the same units in one step.
    pub fn cast_self(
        &mut self,
        group: &UnitGroup,
        ability: AbilityKind,
        queued: bool,
    ) -> Result<(), ActionError> {
        self.preflight_cast(group, ability, AbilityTargetMode::SelfTarget)?;
        self.preflight_capacity()?;
        self.requests.push(AiActionRequest::UseAbility {
            units: group.0.clone(),
            ability,
            target_id: None,
            x: None,
            y: None,
            queued,
        });
        Ok(())
    }

    /// Cast a free ability aimed at a world point, such as Throw Sword, Shield or Blink
    /// (`WindDash`). Every unit must be owned and carry the ability. Out-of-range casts walk to
    /// range first. Vector Field has its own helper, because it needs a direction.
    ///
    /// Casts neither reserve their casters nor need them unreserved.
    pub fn cast_at(
        &mut self,
        group: &UnitGroup,
        ability: AbilityKind,
        x: f32,
        y: f32,
        queued: bool,
    ) -> Result<(), ActionError> {
        if ability == AbilityKind::VectorField {
            return Err(ActionBlocker::UnsupportedAbility(ability).into());
        }
        self.preflight_cast(group, ability, AbilityTargetMode::WorldPoint)?;
        self.preflight_capacity()?;
        self.requests.push(AiActionRequest::UseAbility {
            units: group.0.clone(),
            ability,
            target_id: None,
            x: Some(x),
            y: Some(y),
            queued,
        });
        Ok(())
    }

    /// Place a Magic Adept's Vector Field centred on (x, y), pushing every ground unit inside
    /// along (direction_x, direction_y). Casts neither reserve nor need unreserved casters.
    pub fn vector_field(
        &mut self,
        group: &UnitGroup,
        (x, y): (f32, f32),
        (direction_x, direction_y): (f32, f32),
    ) -> Result<(), ActionError> {
        self.preflight_cast(
            group,
            AbilityKind::VectorField,
            AbilityTargetMode::WorldPoint,
        )?;
        self.preflight_capacity()?;
        self.requests.push(AiActionRequest::VectorField {
            units: group.0.clone(),
            x,
            y,
            direction_x,
            direction_y,
        });
        Ok(())
    }

    /// Buy a Shop item for one friendly unit; the first owned Shop in `shops` sells it and the
    /// item flies to the recipient. Pays the item's Oil from this step's budget. The simulation
    /// still checks the Shop is complete, the recipient is visible and has a free slot, and the
    /// shared Escape cooldown; it refuses without charging. Returns the selling Shop.
    pub fn buy_item(
        &mut self,
        shops: &[u32],
        item: AbilityKind,
        recipient: u32,
    ) -> Result<u32, ActionError> {
        if !super::frame::is_shop_item(item) {
            return Err(ActionBlocker::UnsupportedAbility(item).into());
        }
        if shops.is_empty() {
            return Err(ActionBlocker::EmptyCandidates(ReservationNamespace::Producer).into());
        }
        let shop = shops
            .iter()
            .find(|id| self.owned_kinds.get(id) == Some(&EntityKind::Shop))
            .copied()
            .ok_or(ActionBlocker::NoCompatibleProducer)?;
        if self.shop_deliveries.contains(&(recipient, item)) {
            return Err(ActionBlocker::ItemAlreadyBought { recipient, item }.into());
        }
        let price = rts_rules::faction::ability_cost_for_carrier(item, EntityKind::Shop);
        let cost = ActionCost {
            steel: price.steel,
            oil: price.oil,
            supply: 0,
        };
        self.preflight_cost(cost)?;
        self.preflight_capacity()?;
        self.budget.reserve(cost);
        self.shop_deliveries.insert((recipient, item));
        self.requests.push(AiActionRequest::UseAbility {
            units: vec![shop],
            ability: item,
            target_id: Some(recipient),
            x: None,
            y: None,
            queued: false,
        });
        Ok(shop)
    }

    /// Send owned Novices into an owned Tournament Grounds: four entrants make one random
    /// Adept. Entering is a move onto the Grounds' exact centre, so it reserves the group like
    /// any move.
    pub fn enter_tournament(&mut self, group: &UnitGroup, grounds: u32) -> Result<(), ActionError> {
        if self.owned_kinds.get(&grounds) != Some(&EntityKind::TournamentGrounds) {
            return Err(ActionBlocker::NoKnownCandidate(ReservationNamespace::Producer).into());
        }
        if let Some(kind) = group
            .0
            .iter()
            .map(|id| self.owned_kinds.get(id).copied())
            .find(|kind| *kind != Some(EntityKind::Warrior))
        {
            return Err(match kind {
                Some(kind) => ActionBlocker::UnsupportedKind(kind),
                None => ActionBlocker::NoKnownCandidate(ReservationNamespace::Actor),
            }
            .into());
        }
        let Some(&(x, y)) = self.owned_positions.get(&grounds) else {
            return Err(ActionBlocker::NoKnownCandidate(ReservationNamespace::Producer).into());
        };
        self.move_group(group, x, y, false)
    }

    /// Free abilities only: every unit is owned, carries `ability`, and pays nothing to cast it,
    /// and the ability uses `mode`.
    fn preflight_cast(
        &self,
        group: &UnitGroup,
        ability: AbilityKind,
        mode: AbilityTargetMode,
    ) -> Result<(), ActionError> {
        let definition = rts_rules::faction::ability_definition(ability);
        if definition.target_mode != mode {
            return Err(ActionBlocker::UnsupportedAbility(ability).into());
        }
        for id in &group.0 {
            let Some(kind) = self.owned_kinds.get(id).copied() else {
                return Err(ActionBlocker::NoKnownCandidate(ReservationNamespace::Actor).into());
            };
            let cost = rts_rules::faction::ability_cost_for_carrier(ability, kind);
            if !definition.carriers.contains(&kind) || cost.steel > 0 || cost.oil > 0 {
                return Err(ActionBlocker::UnsupportedAbility(ability).into());
            }
        }
        Ok(())
    }

    fn emit_reserved_group(
        &mut self,
        group: &UnitGroup,
        request: AiActionRequest,
    ) -> Result<(), ActionError> {
        if let Some(id) = group
            .0
            .iter()
            .find(|id| self.reservations.worker_reserved(**id))
        {
            return Err(ActionBlocker::AlreadyReserved {
                namespace: ReservationNamespace::Actor,
                id: *id,
            }
            .into());
        }
        self.preflight_capacity()?;
        for id in &group.0 {
            self.reservations.reserve_worker(*id);
        }
        self.requests.push(request);
        Ok(())
    }

    fn preflight_candidate(
        &self,
        candidates: &[u32],
        namespace: ReservationNamespace,
        known: Option<&BTreeSet<u32>>,
    ) -> Result<u32, ActionError> {
        if candidates.is_empty() {
            return Err(ActionBlocker::EmptyCandidates(namespace).into());
        }
        let mut first_known = None;
        for id in candidates {
            if known.is_some_and(|known| !known.contains(id)) {
                continue;
            }
            first_known.get_or_insert(*id);
            let reserved = match namespace {
                ReservationNamespace::Actor => self.reservations.worker_reserved(*id),
                ReservationNamespace::ResourceNode => self.reservations.resource_node_reserved(*id),
                ReservationNamespace::Producer => {
                    self.reservations.production_building_reserved(*id)
                }
            };
            if !reserved {
                return Ok(*id);
            }
        }
        match first_known {
            Some(id) => Err(ActionBlocker::AlreadyReserved { namespace, id }.into()),
            None => Err(ActionBlocker::NoKnownCandidate(namespace).into()),
        }
    }

    fn preflight_producer(
        &self,
        candidates: &[u32],
        compatible: impl Fn(EntityKind) -> bool,
    ) -> Result<u32, ActionError> {
        if candidates.is_empty() {
            return Err(ActionBlocker::EmptyCandidates(ReservationNamespace::Producer).into());
        }
        let mut first_compatible = None;
        for id in candidates {
            let Some(kind) = self.owned_kinds.get(id) else {
                continue;
            };
            if !compatible(*kind) {
                continue;
            }
            first_compatible.get_or_insert(*id);
            if !self.reservations.production_building_reserved(*id) {
                return Ok(*id);
            }
        }
        if let Some(id) = first_compatible {
            Err(ActionBlocker::AlreadyReserved {
                namespace: ReservationNamespace::Producer,
                id,
            }
            .into())
        } else {
            Err(ActionBlocker::NoCompatibleProducer.into())
        }
    }

    fn preflight_cost(&self, cost: ActionCost) -> Result<(), ActionError> {
        if self.budget.can_afford(cost) {
            Ok(())
        } else {
            Err(ActionBlocker::InsufficientBudget {
                steel: cost.steel,
                oil: cost.oil,
                supply: cost.supply,
            }
            .into())
        }
    }

    fn preflight_capacity(&self) -> Result<(), ActionError> {
        if self.requests.len() < MAX_ACTIONS_PER_STEP {
            Ok(())
        } else {
            Err(ActionBlocker::ActionCapacity.into())
        }
    }

    #[cfg(test)]
    pub(crate) fn emit_compat(&mut self, request: AiActionRequest) {
        if self.requests.len() < MAX_ACTIONS_PER_STEP {
            self.requests.push(request);
        }
    }

    pub(crate) fn into_requests(self) -> Vec<AiActionRequest> {
        self.requests
    }
}

fn is_dao(upgrade: UpgradeKind) -> bool {
    matches!(
        upgrade,
        UpgradeKind::DaoWind | UpgradeKind::DaoOfHeaviness | UpgradeKind::DaoOfMagic
    )
}

/// Dao researches holding a price tier: completed ones, plus each owned producer's current Dao
/// research once it is paid (no longer waiting for resources).
fn dao_tiers_taken(frame: &AiFrame) -> usize {
    let completed = frame
        .completed_upgrades()
        .iter()
        .filter(|upgrade| is_dao(**upgrade))
        .count();
    let paid = frame
        .owned()
        .iter()
        .filter_map(|entity| entity.production)
        .filter(|production| {
            production.current_upgrade.is_some_and(is_dao)
                && production.waiting_for_resources == Some(false)
        })
        .count();
    completed + paid
}

fn cost_for_unit(kind: EntityKind) -> ActionCost {
    let (steel, oil) = rts_rules::economy::cost(kind);
    ActionCost {
        steel,
        oil,
        supply: rts_rules::economy::supply_cost(kind),
    }
}

fn cost_for_building(kind: EntityKind) -> ActionCost {
    let (steel, oil) = rts_rules::economy::cost(kind);
    ActionCost {
        steel,
        oil,
        supply: 0,
    }
}

/// SDK-owned action vocabulary translated only by the runtime emitter.
#[derive(Clone, Debug, PartialEq)]
pub(crate) enum AiActionRequest {
    FormationMove {
        units: Vec<u32>,
        points: Vec<(f32, f32)>,
        attack_move: bool,
        queued: bool,
    },
    Move {
        units: Vec<u32>,
        x: f32,
        y: f32,
        queued: bool,
    },
    AttackMove {
        units: Vec<u32>,
        x: f32,
        y: f32,
        queued: bool,
    },
    Attack {
        units: Vec<u32>,
        target: u32,
        queued: bool,
    },
    Gather {
        units: Vec<u32>,
        node: u32,
        queued: bool,
    },
    Build {
        units: Vec<u32>,
        building: EntityKind,
        tile_x: u32,
        tile_y: u32,
        queued: bool,
    },
    Train {
        building: u32,
        unit: EntityKind,
    },
    SetRally {
        building: u32,
        x: f32,
        y: f32,
        kind: RallyKind,
        queued: bool,
    },
    AdjustProductionRepeat {
        buildings: Vec<u32>,
        unit: EntityKind,
        delta: i8,
    },
    Research {
        building: u32,
        upgrade: UpgradeKind,
    },
    HoldPosition {
        units: Vec<u32>,
        queued: bool,
    },
    /// Clear the Tank Traps within four tiles of `target`, a completed trap in sight.
    ClearObstacleArea {
        units: Vec<u32>,
        target: u32,
        queued: bool,
    },
    /// Turn Tanks' hulls toward a point.
    PointTanks {
        units: Vec<u32>,
        x: f32,
        y: f32,
        queued: bool,
    },
    SetupAntiTankGuns {
        units: Vec<u32>,
        x: f32,
        y: f32,
        queued: bool,
    },
    UseAbility {
        units: Vec<u32>,
        ability: AbilityKind,
        /// A unit target, such as a Shop item's recipient.
        target_id: Option<u32>,
        x: Option<f32>,
        y: Option<f32>,
        queued: bool,
    },
    /// Magic Adept Vector Field: a field at (x, y) pushing ground units along (dx, dy).
    VectorField {
        units: Vec<u32>,
        x: f32,
        y: f32,
        direction_x: f32,
        direction_y: f32,
    },
}

#[cfg(test)]
mod tests;

#[cfg(test)]
mod cultivator_tests;
