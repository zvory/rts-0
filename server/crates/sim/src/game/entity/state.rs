use std::collections::BTreeMap;

use crate::config;
use crate::game::upgrade::UpgradeKind;
use crate::rules::combat::WeaponKind;
use serde::{Deserialize, Serialize};

use super::reveal_reaction::FiringRevealReactionGate;
use super::{EntityKind, Order, OrderIntent, RallyIntent};

/// Maximum number of explicit unit or research entries stored on one production building.
/// Unpaid manual entries need an authority-side cap because resources no longer bound queue size.
pub(crate) const MAX_PRODUCTION_QUEUE: usize = 8;
/// A queued production order on a building.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProdItem {
    /// Unit kind being produced.
    pub unit: EntityKind,
    /// Ticks of progress accumulated on this item so far.
    pub progress: u32,
    /// Total ticks required to finish this item.
    pub total: u32,
    /// Cost and supply have been committed. Unpaid manual entries wait at the front of the queue.
    #[serde(default = "queue_item_paid_default")]
    pub(crate) paid: bool,
}

/// A queued research order on a tech building.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ResearchItem {
    pub upgrade: UpgradeKind,
    pub progress: u32,
    pub total: u32,
    /// Cost has been committed. Unpaid manual entries wait at the front of the queue.
    #[serde(default = "queue_item_paid_default")]
    pub(crate) paid: bool,
}

fn queue_item_paid_default() -> bool {
    true
}

/// Authoritative runtime carried by an active Scout Plane.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub(in crate::game) struct ScoutPlaneState {
    /// Current intended orbit center in world pixels.
    pub(in crate::game) orbit_center: (f32, f32),
    /// Deterministic phase around the orbit ring, in radians.
    pub(in crate::game) orbit_phase: f32,
    /// Whether the plane has reached the orbit area for `orbit_center`.
    pub(in crate::game) orbiting: bool,
    /// Command Car that launched this independent sortie.
    #[serde(default)]
    pub(in crate::game) source_command_car: Option<u32>,
    /// Ticks remaining in the sortie, including both transit and orbit time.
    #[serde(default = "default_scout_plane_lifetime_ticks")]
    pub(in crate::game) lifetime_ticks_remaining: u16,
}

impl ScoutPlaneState {
    pub(in crate::game) fn launched_at(x: f32, y: f32) -> Self {
        Self {
            orbit_center: (x, y),
            orbit_phase: 0.0,
            orbiting: false,
            source_command_car: None,
            lifetime_ticks_remaining: config::SCOUT_PLANE_LIFETIME_TICKS,
        }
    }

    pub(in crate::game) fn launched_from_command_car(
        source_command_car: u32,
        x: f32,
        y: f32,
    ) -> Self {
        Self {
            source_command_car: Some(source_command_car),
            ..Self::launched_at(x, y)
        }
    }

    pub(in crate::game) fn update_runtime(
        &mut self,
        orbit_center: (f32, f32),
        orbit_phase: f32,
        orbiting: bool,
    ) -> bool {
        if !orbit_center.0.is_finite() || !orbit_center.1.is_finite() || !orbit_phase.is_finite() {
            return false;
        }
        self.orbit_center = orbit_center;
        self.orbit_phase = orbit_phase;
        self.orbiting = orbiting;
        true
    }
}

fn default_scout_plane_lifetime_ticks() -> u16 {
    config::SCOUT_PLANE_LIFETIME_TICKS
}

/// Reserved for future round-trip harvesting if attached mining is replaced.
#[allow(dead_code)]
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct CarryState {
    /// Amount of resource currently held.
    pub amount: u32,
    /// Resource kind being carried.
    pub kind: EntityKind,
}

/// A bounded, committed hull-axis escape. It is authoritative so replay/keyframe restore
/// cannot choose a different escape direction halfway through a maneuver.
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct PivotRecovery {
    pub goal: (f32, f32),
    pub facing: f32,
    pub ticks_left: u16,
}

/// Normal forward/reverse choice for one effective route waypoint. Both choices are
/// committed: turning the hull must not change the decision that caused that turn.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub(in crate::game) struct PivotDriveCommitment {
    pub waypoint: (f32, f32),
    pub reversing: bool,
}

/// Mobile unit state. Only units have this group.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MovementState {
    #[serde(default)]
    pub(crate) tournament_target: Option<u32>,
    /// Facing angle in radians (for unit orientation / render). Updated when moving/attacking.
    pub facing: f32,
    /// Current high-level order / AI state.
    pub order: Order,
    /// Future order intents appended by queued commands. These are inert until promoted.
    pub queued_orders: Vec<OrderIntent>,
    /// Tile-center waypoints remaining to walk through (world pixels), in reverse order so
    /// the next waypoint is the last element (cheap `pop`). Empty when not moving.
    pub path: Vec<(f32, f32)>,
    /// Tick when this unit was last assigned a path. Used for repath throttling.
    pub last_repath_tick: u32,
    /// The goal world point of the most recently assigned path, for throttle-bypass checks.
    pub path_goal: Option<(f32, f32)>,
    /// Consecutive ticks without sufficient recovery progress. Infantry measures net progress
    /// toward its next waypoint; oriented vehicles retain displacement-based tracking. Reset on
    /// progress or when a new order is assigned. Used by tolerant arrival and recovery.
    pub stuck_ticks: u16,
    /// Position snapshot taken when `stuck_ticks` was last reset to 0. For infantry, this measures
    /// net waypoint progress rather than back-and-forth displacement.
    pub last_progress_pos: (f32, f32),
    /// Position delta from this tick's path-following movement phase. This is transient:
    /// reset before movement, set after waypoint advancement, and intentionally excludes
    /// later collision shoves.
    pub last_move_delta: (f32, f32),
    /// Ticks remaining before this unit may sidestep again. Decremented each tick; reset to 0
    /// on new order.
    pub sidestep_cooldown: u16,
    /// Ticks remaining before this scout car may inject another reverse recovery waypoint.
    /// Used only by scout cars; reset to 0 on new order.
    pub scout_car_recovery_cooldown: u16,
    /// Immediate waypoint this scout car is currently reversing toward. This latches a short
    /// reverse maneuver so drive direction cannot flip every tick as the hull rotates.
    pub scout_car_reverse_waypoint: Option<(f32, f32)>,
    /// Serialized with the route so checkpoint restore continues the same maneuver.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(in crate::game) pivot_drive: Option<PivotDriveCommitment>,
    /// Move along the old hull before retrying a statically blocked turn.
    #[serde(default)]
    pub pivot_recovery: Option<PivotRecovery>,
    /// Consecutive ticks where the next path step was blocked by terrain/building occupancy.
    /// Once this reaches the debounce threshold, movement queues a fresh path to `path_goal`.
    pub static_blocked_ticks: u16,
    /// Ticks remaining for Command Car Breakthrough movement boost.
    pub breakthrough_ticks: u16,
    /// Automatic Novice/War Charge duration; cooldown uses ability_cooldowns[Charge].
    #[serde(default)]
    pub novice_charge_ticks: u16,
    /// Ticks remaining for this Command Car's active Breakthrough aura origin.
    pub breakthrough_aura_ticks: u16,
    /// Ticks remaining after this unit last stood in smoke. Breakthrough uses this for synergy.
    pub recent_smoke_ticks: u16,
    /// Ticks remaining in a Rocket Truck's committed barrage unload. While non-zero, replacement
    /// commands are rejected so later rockets cannot launch from a position the truck has left.
    #[serde(default)]
    pub barrage_unload_ticks: u16,
    /// Consecutive ticks this unit has held ground on untrenched terrain toward creating a trench.
    pub entrenchment_dig_ticks: u32,
    /// Active trench occupied by this unit. This is set only when the unit is stopped in a trench.
    pub occupied_trench_id: Option<u32>,
}

impl Default for MovementState {
    fn default() -> Self {
        MovementState {
            tournament_target: None,
            facing: 0.0,
            order: Order::Idle,
            queued_orders: Vec::new(),
            path: Vec::new(),
            last_repath_tick: 0,
            path_goal: None,
            stuck_ticks: 0,
            last_progress_pos: (0.0, 0.0),
            last_move_delta: (0.0, 0.0),
            sidestep_cooldown: 0,
            scout_car_recovery_cooldown: 0,
            scout_car_reverse_waypoint: None,
            pivot_recovery: None,
            pivot_drive: None,
            static_blocked_ticks: 0,
            breakthrough_ticks: 0,
            novice_charge_ticks: 0,
            breakthrough_aura_ticks: 0,
            recent_smoke_ticks: 0,
            barrage_unload_ticks: 0,
            entrenchment_dig_ticks: 0,
            occupied_trench_id: None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub(in crate::game) struct TankArmorReactionLock {
    pub(in crate::game) source_x: f32,
    pub(in crate::game) source_y: f32,
    pub(in crate::game) acquired_tick: u32,
}

/// One MG per carrier, independent of any cannon. Retain at most two earlier hits.
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize)]
pub(in crate::game) struct MachineGunCycle {
    pub ticks: u32,
    pub fired: u8,
    pub victims: [u32; crate::rules::combat::MG_CYCLE_BULLETS - 1],
}

/// Weapon and active target state. Present on combat-capable entities.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CombatState {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(in crate::game) mg_cycle: Option<MachineGunCycle>,
    /// Last Methamphetamines Rifleman shot; independent of orders and reload state.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(in crate::game) rifle_post_shot_tick: Option<u32>,
    /// Ticks until each weapon may attack again (missing or 0 = ready).
    pub weapon_cooldowns: BTreeMap<WeaponKind, u32>,
    /// Blanket Fire shots since the current blanket order began.
    pub artillery_blanket_shots_fired: u16,
    /// Current attack/interaction target id. Combat uses enemy ids; gather/build commands use
    /// this for client feedback while the order executes.
    pub target_id: Option<u32>,
    /// Per-weapon, per-target reaction gates for active firing-reveal episodes.
    ///
    /// These are deliberately separate from reload cooldowns: ordinary sight can bypass a reveal
    /// reaction gate without erasing or shortening the weapon's real reload.
    pub(in crate::game) firing_reveal_reaction_gates:
        BTreeMap<WeaponKind, BTreeMap<u32, FiringRevealReactionGate>>,
    /// Consecutive no-target ticks while a deployed/setup support weapon is trying to resume an
    /// unfinished attack-move order.
    pub attack_move_no_target_ticks: u16,
    /// Setup state for support weapons that must deploy before firing. Other combatants leave
    /// this packed and ignore it.
    pub setup: WeaponSetup,
    /// Current weapon/barrel facing in radians. For tanks this is independent turret state.
    pub weapon_facing: f32,
    /// Target weapon/barrel facing in radians. Useful for projection/debugging and future arcs.
    pub desired_weapon_facing: f32,
    /// Independent commander MG orientation and acquisition target; checkpointed with combat.
    #[serde(default)]
    pub commander_facing: f32,
    #[serde(default)]
    pub commander_target_id: Option<u32>,
    /// Fixed center of a manually emplaced anti-tank gun's field of fire.
    pub emplacement_facing: Option<f32>,
    /// Pending facing to apply when a TearingDownToRedeploy phase completes.
    pub pending_redeploy_facing: Option<f32>,
    /// Whether this support weapon may acquire and fire at targets without a point-fire command.
    pub autocast_enabled: bool,
    /// Locked ground point, origin and start tick; canceled by active-order changes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(in crate::game) mortar_aim: Option<(f32, f32, f32, f32, u32)>,
    /// Ticks this tank has spent still enough to extend its weapon range.
    pub tank_stationary_range_ticks: u16,
    /// Materialized owner research; refreshed each tick, including newly spawned tanks.
    #[serde(default)]
    pub tank_plus: bool,
    /// Materialized owner research for current and future Riflemen.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub binoculars_researched: bool,
    /// Set when tank movement reset the range this tick, so combat does not immediately re-add one
    /// stationary tick after the movement phase.
    pub tank_stationary_range_reset_this_tick: bool,
    /// The first direct-AP source this Tank committed to during the current under-fire window.
    /// Later qualifying hits refresh the window without redirecting the facing preference.
    #[serde(default)]
    pub(in crate::game) tank_armor_reaction_lock: Option<TankArmorReactionLock>,
    /// Disposable launcher state carried by the dedicated Panzerfaust unit.
    pub panzerfaust: Option<PanzerfaustState>,
}

impl Default for CombatState {
    fn default() -> Self {
        CombatState {
            rifle_post_shot_tick: None,
            weapon_cooldowns: BTreeMap::new(),
            mg_cycle: None,
            artillery_blanket_shots_fired: 0,
            target_id: None,
            firing_reveal_reaction_gates: BTreeMap::new(),
            attack_move_no_target_ticks: 0,
            setup: WeaponSetup::Packed,
            weapon_facing: 0.0,
            desired_weapon_facing: 0.0,
            commander_facing: 0.0,
            commander_target_id: None,
            emplacement_facing: None,
            pending_redeploy_facing: None,
            autocast_enabled: true,
            mortar_aim: None,
            tank_stationary_range_ticks: 0,
            tank_plus: false,
            binoculars_researched: false,
            tank_stationary_range_reset_this_tick: false,
            tank_armor_reaction_lock: None,
            panzerfaust: None,
        }
    }
}

impl CombatState {
    pub(in crate::game) fn try_lock_tank_armor_reaction(&mut self, source: (f32, f32), tick: u32) {
        if !source.0.is_finite() || !source.1.is_finite() {
            return;
        }
        if let Some(lock) = self.tank_armor_reaction_lock.as_mut() {
            if tick.saturating_sub(lock.acquired_tick)
                < crate::rules::combat::TANK_ARMOR_REACTION_LOCK_TICKS
            {
                lock.acquired_tick = tick;
                return;
            }
        }
        self.tank_armor_reaction_lock = Some(TankArmorReactionLock {
            source_x: source.0,
            source_y: source.1,
            acquired_tick: tick,
        });
    }

    pub(in crate::game) fn weapon_cooldown(&self, weapon: WeaponKind) -> u32 {
        self.weapon_cooldowns.get(&weapon).copied().unwrap_or(0)
    }
    pub(in crate::game) fn set_weapon_cooldown(&mut self, weapon: WeaponKind, ticks: u32) {
        if ticks == 0 {
            self.weapon_cooldowns.remove(&weapon);
        } else {
            self.weapon_cooldowns.insert(weapon, ticks);
        }
    }

    pub(in crate::game) fn tick_weapon_cooldown(&mut self, weapon: WeaponKind) {
        let ticks = self.weapon_cooldown(weapon).saturating_sub(1);
        self.set_weapon_cooldown(weapon, ticks);
    }

    pub(in crate::game) fn tick_weapon_cooldowns(&mut self) {
        self.weapon_cooldowns.retain(|_, ticks| {
            *ticks = ticks.saturating_sub(1);
            *ticks > 0
        });
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub enum PanzerfaustState {
    Loaded,
    Windup {
        target: u32,
        ticks_remaining: u16,
        total_ticks: u16,
    },
    Spent,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum WeaponSetup {
    Packed,
    SettingUp {
        ticks: u16,
    },
    Deployed,
    TearingDown {
        ticks: u16,
    },
    /// Tearing down in order to re-deploy at a new facing. Sent as "tearing_down" on the wire.
    TearingDownToRedeploy {
        ticks: u16,
    },
}

impl WeaponSetup {
    pub fn to_protocol_str(self) -> &'static str {
        match self {
            WeaponSetup::Packed => "packed",
            WeaponSetup::SettingUp { .. } => "setting_up",
            WeaponSetup::Deployed => "deployed",
            WeaponSetup::TearingDown { .. } | WeaponSetup::TearingDownToRedeploy { .. } => {
                "tearing_down"
            }
        }
    }
}

/// Production queue state. Present only on buildings that can train units.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ProductionState {
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(crate) observation_post: bool,
    /// FIFO paid-training plans; the front remains here while a trainee is inside.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) dao_training_queue: Vec<crate::game::upgrade::UpgradeKind>,
    #[serde(default)]
    pub(crate) tournament_entrants: u8,
    #[serde(default)]
    pub(crate) tournament_winners: Vec<crate::game::upgrade::UpgradeKind>,
    /// FIFO production queue (front = item being produced).
    pub queue: Vec<ProdItem>,
    /// FIFO research queue (front = item being researched).
    pub research_queue: Vec<ResearchItem>,
    /// Ordered units to enqueue whenever this producer's ordinary unit queue becomes empty. Once
    /// inserted, a repeated unit is an ordinary FIFO item and later manual production queues
    /// behind it.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub repeat_units: Vec<EntityKind>,
    /// Index of the next automatic-production unit. This is normalized against `repeat_units`
    /// whenever it is read so restored state cannot make the tick path panic.
    #[serde(default)]
    pub repeat_unit_cursor: usize,
    /// Earliest simulation tick at which each permanent extractor job may create a replacement
    /// after its previous extractor or scaffold was killed.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub automatic_extractor_restart_at: BTreeMap<EntityKind, u32>,
    /// Optional first rally stage (world pixels). When set, freshly produced units receive this
    /// order and the producer prefers the spawn exit closest to it.
    pub rally_point: Option<RallyIntent>,
    /// Additional rally stages applied as queued orders to freshly produced units.
    pub rally_queue: Vec<RallyIntent>,
    /// Next successful line-rally production ordinal. Nonzero state persists in checkpoints.
    #[serde(default, skip_serializing_if = "line_rally_sequence_is_zero")]
    pub(crate) line_rally_sequence: u64,
}

fn line_rally_sequence_is_zero(value: &u64) -> bool {
    *value == 0
}

/// Construction progress state. Present only while a building is under construction.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConstructionState {
    /// Ticks of construction accumulated so far.
    pub progress: u32,
    /// Total ticks of construction required (manual building stats or depot job duration).
    pub total: u32,
    /// Whether the owner paid the building cost when this site was created. Authored/Lab
    /// scaffolds are intentionally unpaid and must not mint resources when cancelled.
    #[serde(default)]
    pub(crate) cost_paid: bool,
    /// Resource Depot whose front production item owns this extractor scaffold. Ordinary
    /// worker-built scaffolds have no producer.
    #[serde(default)]
    pub(crate) producer_id: Option<u32>,
}

/// Worker-only economy state.
#[allow(dead_code)]
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct WorkerState {
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(crate) auto_repair: bool,
    /// Present only if round-trip harvesting is reintroduced.
    pub carry: Option<CarryState>,
    /// Reserved drop-off target for future round-trip harvesting.
    pub home_resource_depot: Option<u32>,
}

/// Resource-node state. Present only on steel/oil nodes.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ResourceNodeState {
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub golden: bool,
    /// Remaining resource amount.
    pub remaining: u32,
    /// The single worker currently occupying this node's harvest slot.
    ///
    /// At most one worker may be in [`GatherPhase::Harvesting`] on a node at a time; others
    /// queue in [`GatherPhase::ToNode`] until the slot frees. Advisory: validated each tick
    /// against the recorded worker's live state, so it self-heals on death/retarget/deposit.
    pub miner: Option<u32>,
}

/// Static resource extractor state. Present only on completed-capable extractor buildings.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ResourceExtractorState {
    /// Ticks accumulated toward the next attached harvest payout.
    pub progress: u32,
    /// Fractional HP numerator for unsupported decay, modulo EXTRACTOR_DECAY_TICKS.
    #[serde(default)]
    pub(crate) decay_remainder: u32,
    /// Resource Depot whose permanent background job created this extractor. Unlike the
    /// construction-local association, this survives completion so combat death can delay only
    /// the responsible depot job.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) producer_id: Option<u32>,
}

/// Compact classification of which optional state groups an entity kind owns.
#[cfg(test)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct EntityStateGroups {
    pub movement: bool,
    pub combat: bool,
    pub production: bool,
    pub construction: bool,
    pub worker: bool,
    pub resource_node: bool,
    pub resource_extractor: bool,
    pub scout_plane: bool,
}

impl MovementState {
    pub(super) fn clear_vehicle_recovery(&mut self) {
        self.scout_car_reverse_waypoint = None;
        self.pivot_recovery = None;
        self.pivot_drive = None;
    }
}
