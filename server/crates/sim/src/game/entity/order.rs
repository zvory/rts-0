use crate::config;
use crate::game::ability::AbilityKind;
use serde::{Deserialize, Serialize};

use super::EntityKind;

/// Maximum number of queued command intents stored on one mobile unit.
pub const MAX_QUEUED_ORDERS: usize = 32;
/// Number of simulation ticks a waiting build order may tolerate a relevant unit blocker.
pub(super) const BUILD_UNIT_BLOCK_GRACE_TICKS: u32 = config::TICK_HZ * 3;

pub(crate) fn tank_trap_deconstruction_ticks() -> u32 {
    config::building_stats(EntityKind::TankTrap)
        .map(|stats| stats.build_ticks.saturating_add(1) / 2)
        .filter(|ticks| *ticks > 0)
        .unwrap_or(config::TICK_HZ * 5)
}

/// The high-level order a unit/building is currently executing.
///
/// Orders drive the per-tick systems. Buildings only ever sit in [`Order::Idle`]; their
/// activity (production, construction) is tracked by their dedicated fields. Each active order
/// keeps immutable intent separate from execution phase, so systems transition explicit state
/// machines instead of smuggling progress through unrelated fields.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum Order {
    /// No order: units hold position; idle army units and armed buildings may auto-acquire,
    /// but worker-like gatherers stay passive unless explicitly ordered.
    Idle,
    /// Stand ground without chasing or walking to auto-acquire; fire only at enemies already in
    /// weapon range.
    HoldPosition,
    /// Hold ground with an explicit shared hull heading; turret targeting remains automatic.
    Point { facing: f32 },
    /// Move to a world point; stop on arrival. No engaging en route.
    Move(MoveOrder),
    /// Move to a world point while engaging enemies encountered along the way.
    AttackMove(MoveOrder),
    /// Pursue and attack a specific entity until it dies, then go idle.
    Attack(AttackOrder),
    /// Harvest from a resource node, depositing each completed load directly into the economy.
    Gather(GatherOrder),
    /// Walk to a target tile and construct a building of `kind` there. The building does
    /// not exist until the worker arrives, re-validates placement/affordability, and pays
    /// the cost; until then the order carries only the intent (kind + top-left tile).
    Build(BuildOrder),
    /// Walk to an owned repairable entity and repair damage until full health.
    Repair(RepairOrder),
    /// Walk to a completed Tank Trap and dismantle it for the issuing player's refund.
    Deconstruct(DeconstructOrder),
    /// Move into range of a world-targeted ability, then execute it at the target point.
    Ability(AbilityOrder),
    /// Artillery repeats point fire at a fixed world position until interrupted.
    ArtilleryPointFire(ArtilleryPointFireOrder),
    /// Artillery repeats blanket fire around a fixed world center until interrupted.
    ArtilleryBlanketFire {
        order: ArtilleryPointFireOrder,
        radius_tiles: f32,
    },
}

impl Order {
    pub fn move_to(x: f32, y: f32) -> Self {
        Order::Move(MoveOrder::new(x, y))
    }

    pub fn attack_move_to(x: f32, y: f32) -> Self {
        Order::AttackMove(MoveOrder::new(x, y))
    }

    pub(in crate::game) fn clear_obstacle_area_to(
        approach_x: f32,
        approach_y: f32,
        anchor: u32,
        center_x: f32,
        center_y: f32,
    ) -> Self {
        Order::AttackMove(MoveOrder::with_clear_obstacle_area(
            approach_x, approach_y, anchor, center_x, center_y,
        ))
    }

    pub fn attack(target: u32) -> Self {
        Order::Attack(AttackOrder::new(target))
    }

    pub fn attack_cluster(targets: Vec<u32>) -> Option<Self> {
        AttackOrder::new_cluster(targets).map(Order::Attack)
    }

    pub fn gather(node: u32) -> Self {
        Order::Gather(GatherOrder::new(node))
    }

    pub fn build(kind: EntityKind, tile_x: u32, tile_y: u32) -> Self {
        Order::Build(BuildOrder::new(kind, tile_x, tile_y))
    }

    pub fn repair(target: u32, automatic: bool) -> Self {
        Order::Repair(RepairOrder {
            automatic,
            intent: TargetIntent { target },
            ticks: 0,
            routing: FootprintRouting::default(),
        })
    }

    pub fn deconstruct(target: u32) -> Self {
        Order::Deconstruct(DeconstructOrder::new(target))
    }

    pub fn ability(ability: AbilityKind, x: f32, y: f32, staging_x: f32, staging_y: f32) -> Self {
        Order::Ability(AbilityOrder::new(ability, x, y, staging_x, staging_y))
    }

    pub fn artillery_point_fire(x: f32, y: f32) -> Self {
        Order::ArtilleryPointFire(ArtilleryPointFireOrder::new(x, y))
    }

    pub fn artillery_blanket_fire(x: f32, y: f32, radius_tiles: f32) -> Self {
        Order::ArtilleryBlanketFire {
            order: ArtilleryPointFireOrder::new(x, y),
            radius_tiles,
        }
    }

    pub fn attack_target(&self) -> Option<u32> {
        match self {
            Order::Attack(order) => Some(order.intent.target),
            _ => None,
        }
    }

    pub fn gather_node(&self) -> Option<u32> {
        match self {
            Order::Gather(order) => Some(order.intent.node),
            _ => None,
        }
    }

    /// The id of the building being constructed, if construction has actually begun.
    /// Returns `None` while the worker is still walking to the site.
    pub fn build_site(&self) -> Option<u32> {
        match self {
            Order::Build(order) => match order.execution.phase {
                BuildPhase::Constructing { site } => Some(site),
                BuildPhase::ToSite | BuildPhase::WaitingAtSite => None,
            },
            _ => None,
        }
    }

    /// The pending placement intent for a build order, if any: (kind, tile_x, tile_y) of
    /// the footprint's top-left tile. Available in any build phase.
    pub fn build_intent_tile(&self) -> Option<(EntityKind, u32, u32)> {
        match self {
            Order::Build(order) => {
                Some((order.intent.kind, order.intent.tile_x, order.intent.tile_y))
            }
            _ => None,
        }
    }

    pub fn deconstruct_target(&self) -> Option<u32> {
        match self {
            Order::Deconstruct(order) => Some(order.intent.target),
            _ => None,
        }
    }

    pub(in crate::game) fn clear_obstacle_area(&self) -> Option<ClearObstacleAreaIntent> {
        match self {
            Order::AttackMove(order) => order.clear_obstacle_area,
            _ => None,
        }
    }

    pub fn gather_phase(&self) -> Option<GatherPhase> {
        match self {
            Order::Gather(order) => Some(order.execution.phase),
            _ => None,
        }
    }
}

/// Lightweight future order intent. Unlike [`Order`], this stores no execution phase, path,
/// progress, or target latch state.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum OrderIntent {
    /// Shared tank heading resolved at command issue; completes once the hull is aligned.
    Point {
        facing: f32,
    },
    Move(PointIntent),
    AttackMove(PointIntent),
    ClearObstacleArea(ClearObstacleAreaIntent),
    /// Terminal future stance: clear the active order and stand ground when promoted.
    HoldPosition,
    Attack(AttackIntent),
    Gather(GatherIntent),
    Build(BuildIntent),
    Repair(TargetIntent),
    Deconstruct(TargetIntent),
    WorldAbility(AbilityIntent),
    SelfAbility(SelfAbilityIntent),
    SetupAntiTankGuns(PointIntent),
    PointFire(PointIntent),
    BlanketFire {
        point: PointIntent,
        radius_tiles: f32,
    },
}

impl OrderIntent {
    pub fn move_to(x: f32, y: f32) -> Self {
        OrderIntent::Move(PointIntent { x, y })
    }

    pub fn attack_move_to(x: f32, y: f32) -> Self {
        OrderIntent::AttackMove(PointIntent { x, y })
    }

    pub(in crate::game) fn clear_obstacle_area(anchor: u32, center_x: f32, center_y: f32) -> Self {
        OrderIntent::ClearObstacleArea(ClearObstacleAreaIntent {
            anchor,
            center_x,
            center_y,
        })
    }

    pub fn hold_position() -> Self {
        OrderIntent::HoldPosition
    }

    pub fn attack(target: u32) -> Self {
        OrderIntent::Attack(AttackIntent::single(target))
    }

    pub fn attack_cluster(targets: Vec<u32>) -> Option<Self> {
        AttackIntent::cluster(targets).map(OrderIntent::Attack)
    }

    pub fn gather(node: u32) -> Self {
        OrderIntent::Gather(GatherIntent { node })
    }

    pub fn build(kind: EntityKind, tile_x: u32, tile_y: u32) -> Self {
        OrderIntent::Build(BuildIntent {
            kind,
            tile_x,
            tile_y,
        })
    }

    pub fn repair(target: u32) -> Self {
        OrderIntent::Repair(TargetIntent { target })
    }

    pub fn deconstruct(target: u32) -> Self {
        OrderIntent::Deconstruct(TargetIntent { target })
    }

    pub fn ability(ability: AbilityKind, x: f32, y: f32) -> Self {
        OrderIntent::WorldAbility(AbilityIntent { ability, x, y })
    }

    pub fn self_ability(ability: AbilityKind) -> Self {
        OrderIntent::SelfAbility(SelfAbilityIntent { ability })
    }

    pub fn setup_anti_tank_guns(x: f32, y: f32) -> Self {
        OrderIntent::SetupAntiTankGuns(PointIntent { x, y })
    }

    pub fn point_fire(x: f32, y: f32) -> Self {
        OrderIntent::PointFire(PointIntent { x, y })
    }

    pub(in crate::game) fn blanket_fire(x: f32, y: f32, radius_tiles: f32) -> Self {
        OrderIntent::BlanketFire {
            point: PointIntent { x, y },
            radius_tiles,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct PointIntent {
    pub x: f32,
    pub y: f32,
}

/// Future order intent applied to units as they leave a production building.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum RallyKind {
    Move,
    AttackMove,
}

impl RallyKind {
    pub fn from_protocol_str(kind: Option<&str>) -> Option<Self> {
        match kind.unwrap_or("move") {
            "move" => Some(RallyKind::Move),
            "attackMove" => Some(RallyKind::AttackMove),
            _ => None,
        }
    }

    pub fn to_protocol_str(self) -> &'static str {
        match self {
            RallyKind::Move => "move",
            RallyKind::AttackMove => "attackMove",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RallyIntent {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub points: Vec<PointIntent>,
    pub kind: RallyKind,
    pub point: PointIntent,
}

impl RallyIntent {
    pub fn new(kind: RallyKind, x: f32, y: f32) -> Self {
        RallyIntent {
            points: Vec::new(),
            kind,
            point: PointIntent { x, y },
        }
    }

    /// Shared binary-subdivision sequence, shifted by the producer id modulo ten.
    pub fn sample_point(&self, producer: u32, ordinal: u64) -> PointIntent {
        use rts_rules::math::GameplayMath as _;
        let length = |a: &PointIntent, b: &PointIntent| {
            ((b.x - a.x).det_powi(2) + (b.y - a.y).det_powi(2)).det_sqrt()
        };
        let total: f32 = self
            .points
            .windows(2)
            .map(|p| match p {
                [a, b] => length(a, b),
                _ => 0.0,
            })
            .sum();
        if !total.is_finite() || total <= 0.0 {
            return self.point;
        }
        // Integer phase arithmetic preserves uniform power-of-two prefixes under rotation.
        // Keep 24 fractional bits so every normalized value is exactly representable as f32.
        const SCALE: u32 = 1 << 24;
        let pattern = (ordinal.reverse_bits() >> 40) as u32;
        let offset = (producer % 10) * SCALE / 10;
        let fraction = ((pattern + offset) % SCALE) as f32 / SCALE as f32;
        let mut distance = fraction * total;
        for pair in self.points.windows(2) {
            let [from, to] = pair else {
                continue;
            };
            let segment = length(from, to);
            if segment > 0.0 && distance <= segment {
                let t = distance / segment;
                return PointIntent {
                    x: from.x + (to.x - from.x) * t,
                    y: from.y + (to.y - from.y) * t,
                };
            }
            distance -= segment;
        }
        self.points.last().copied().unwrap_or(self.point)
    }

    pub fn to_order_intent(self) -> OrderIntent {
        match self.kind {
            RallyKind::Move => OrderIntent::Move(self.point),
            RallyKind::AttackMove => OrderIntent::AttackMove(self.point),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct AbilityIntent {
    pub ability: AbilityKind,
    pub x: f32,
    pub y: f32,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct SelfAbilityIntent {
    pub ability: AbilityKind,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MoveOrder {
    pub intent: PointIntent,
    pub execution: MoveExecution,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub clear_obstacle_area: Option<ClearObstacleAreaIntent>,
}

impl MoveOrder {
    fn new(x: f32, y: f32) -> Self {
        MoveOrder {
            intent: PointIntent { x, y },
            execution: MoveExecution {
                phase: MovePhase::AwaitingPath,
            },
            clear_obstacle_area: None,
        }
    }

    fn with_clear_obstacle_area(
        approach_x: f32,
        approach_y: f32,
        anchor: u32,
        center_x: f32,
        center_y: f32,
    ) -> Self {
        MoveOrder {
            intent: PointIntent {
                x: approach_x,
                y: approach_y,
            },
            execution: MoveExecution {
                phase: MovePhase::AwaitingPath,
            },
            clear_obstacle_area: Some(ClearObstacleAreaIntent {
                anchor,
                center_x,
                center_y,
            }),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct ClearObstacleAreaIntent {
    pub anchor: u32,
    pub center_x: f32,
    pub center_y: f32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct MoveExecution {
    pub phase: MovePhase,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum MovePhase {
    AwaitingPath,
    Moving,
    Arrived,
    PathFailed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct TargetIntent {
    pub target: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AttackIntent {
    pub(crate) target: u32,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) remaining_targets: Vec<u32>,
}

impl AttackIntent {
    fn single(target: u32) -> Self {
        AttackIntent {
            target,
            remaining_targets: Vec::new(),
        }
    }

    fn cluster(mut targets: Vec<u32>) -> Option<Self> {
        if targets.is_empty() {
            return None;
        }
        let target = targets.remove(0);
        Some(AttackIntent {
            target,
            remaining_targets: targets,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AttackOrder {
    pub(crate) intent: AttackIntent,
    pub execution: AttackExecution,
}

impl AttackOrder {
    fn new(target: u32) -> Self {
        AttackOrder {
            intent: AttackIntent::single(target),
            execution: AttackExecution {
                phase: AttackPhase::Waiting,
            },
        }
    }

    fn new_cluster(targets: Vec<u32>) -> Option<Self> {
        Some(AttackOrder {
            intent: AttackIntent::cluster(targets)?,
            execution: AttackExecution {
                phase: AttackPhase::Waiting,
            },
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct AttackExecution {
    pub phase: AttackPhase,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AttackPhase {
    /// The commanded target is out of the current weapon range band, so the unit is following
    /// a target-relative path to a firing position.
    Pursuing,
    /// The commanded target cannot currently be fired on and no pursuit path is active.
    Waiting,
    Firing,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct GatherIntent {
    pub node: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct GatherOrder {
    pub intent: GatherIntent,
    pub execution: GatherExecution,
}

impl GatherOrder {
    fn new(node: u32) -> Self {
        GatherOrder {
            intent: GatherIntent { node },
            execution: GatherExecution {
                phase: GatherPhase::ToNode,
                harvest_progress: 0,
            },
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct GatherExecution {
    pub phase: GatherPhase,
    pub harvest_progress: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct BuildIntent {
    pub kind: EntityKind,
    pub tile_x: u32,
    pub tile_y: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct BuildOrder {
    pub intent: BuildIntent,
    pub execution: BuildExecution,
}

impl BuildOrder {
    fn new(kind: EntityKind, tile_x: u32, tile_y: u32) -> Self {
        BuildOrder {
            intent: BuildIntent {
                kind,
                tile_x,
                tile_y,
            },
            execution: BuildExecution::new(),
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct FootprintRouting {
    pub(crate) attempt: u32,
    pub(crate) static_fingerprint: Option<u64>,
    pub(crate) start_tile: Option<(u32, u32)>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct BuildExecution {
    pub phase: BuildPhase,
    pub unit_blocked_ticks: u32,
    #[serde(default)]
    pub(crate) routing: FootprintRouting,
}

impl BuildExecution {
    fn new() -> Self {
        BuildExecution {
            phase: BuildPhase::ToSite,
            unit_blocked_ticks: 0,
            routing: FootprintRouting::default(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum BuildPhase {
    /// Worker is walking toward the target tile. No building has been spawned and no
    /// resources have been deducted yet.
    ToSite,
    /// Worker has reached the target tile and is waiting for construction to begin.
    /// The building has not been spawned and resources have not been deducted yet.
    WaitingAtSite,
    /// Worker has arrived, the building has been spawned in CONSTRUCT state, and
    /// construction is progressing. `site` is the building entity id.
    Constructing { site: u32 },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct DeconstructOrder {
    pub intent: TargetIntent,
    pub execution: DeconstructExecution,
}

impl DeconstructOrder {
    fn new(target: u32) -> Self {
        DeconstructOrder {
            intent: TargetIntent { target },
            execution: DeconstructExecution {
                phase: DeconstructPhase::ToTarget,
                progress: 0,
                routing: FootprintRouting::default(),
            },
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct DeconstructExecution {
    pub phase: DeconstructPhase,
    pub progress: u32,
    #[serde(default)]
    pub(crate) routing: FootprintRouting,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum DeconstructPhase {
    /// Worker is walking toward the Tank Trap.
    ToTarget,
    /// Worker is dismantling the Tank Trap.
    Deconstructing,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AbilityOrder {
    pub intent: AbilityIntent,
    pub execution: AbilityExecution,
}

impl AbilityOrder {
    fn new(ability: AbilityKind, x: f32, y: f32, staging_x: f32, staging_y: f32) -> Self {
        AbilityOrder {
            intent: AbilityIntent { ability, x, y },
            execution: AbilityExecution {
                phase: MovePhase::AwaitingPath,
                staging: PointIntent {
                    x: staging_x,
                    y: staging_y,
                },
            },
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct AbilityExecution {
    pub phase: MovePhase,
    pub staging: PointIntent,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ArtilleryPointFireOrder {
    pub intent: PointIntent,
}

impl ArtilleryPointFireOrder {
    fn new(x: f32, y: f32) -> Self {
        ArtilleryPointFireOrder {
            intent: PointIntent { x, y },
        }
    }
}

/// The phase a gathering worker is in. Kept inside [`GatherOrder`] so the order's intent
/// (which node) stays stable while the worker's execution cycles through phases.
#[allow(dead_code)]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum GatherPhase {
    /// Walking out to the resource node.
    ToNode,
    /// Standing at the node until an owned completed mining anchor makes harvesting legal.
    WaitingForAnchor,
    /// Standing on the node, accumulating harvest ticks.
    Harvesting,
    /// Walking back to the home Resource Depot with a load.
    ToHome,
}

/// Repair intent and authoritative work timer; path routing is rebuilt normally after restores.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RepairOrder {
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(crate) automatic: bool,
    pub intent: TargetIntent,
    pub ticks: u32,
    #[serde(default)]
    pub(crate) routing: FootprintRouting,
}
