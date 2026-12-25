use std::collections::{BTreeMap, BTreeSet};

use crate::ai_core::observation::{AiEntityState, AiObservation};
use crate::ai_core::profiles::{AiProfile, AttackPolicy};
use crate::config;
use rts_sim::game::entity::EntityKind;
use rts_sim::game::upgrade::UpgradeKind;

use super::defense::{
    DefensivePanic, DefensivePanicResponse, DEFENSIVE_PANIC_GRACE_TICKS,
    DEFENSIVE_PANIC_SUSTAINED_TICKS,
};
use super::geometry;

const RESOURCE_DEPOT_RESUME_SAFE_TICKS: u32 = config::TICK_HZ * 3;
/// Enemy Tanks not seen for this long are forgotten when judging whether Jeff is outnumbered.
pub(super) const ENEMY_TANK_MEMORY_TICKS: u32 = config::TICK_HZ * 90;
/// Enemy Tank attacks on Jeff's bases are remembered this long when sizing the home reserve.
/// AI 2.1 attacks every minute or two, so this spans its last few waves.
pub(super) const ENEMY_ATTACK_MEMORY_TICKS: u32 = config::TICK_HZ * 180;
/// Tanks Jeff keeps home whatever it has seen, and at most.
pub(super) const HOME_TANK_RESERVE_MIN: usize = 2;
pub(super) const HOME_TANK_RESERVE_MAX: usize = 5;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct DefensiveIncidentMemory {
    last_contact_tick: u32,
    x: i32,
    y: i32,
    threat_value: u32,
    armored_threat: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct DefensiveIncident {
    pub(super) last_contact_tick: u32,
    pub(super) position: (f32, f32),
    pub(super) threat_value: u32,
    pub(super) armored_threat: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct DefenderPostureMemory {
    x: i32,
    y: i32,
    stationary_since: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct IncompleteResourceDepotMemory {
    hp: u32,
    last_damage_tick: u32,
}

/// One push: the units in it, where it is marching, and its firing and smoke state.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct ContainmentPush {
    pub(super) stationary_since: Option<u32>,
    pub(super) wave_launched: bool,
    pub(super) opening_tanks: BTreeSet<u32>,
    /// How many Tanks the current push launched with. It falls back once half of them are lost.
    pub(super) launch_tanks: usize,
    pub(super) recovery_active: bool,
    pub(super) active_tanks: BTreeSet<u32>,
    pub(super) active_scout: Option<u32>,
    pub(super) active_riflemen: BTreeSet<u32>,
    pub(super) march_waypoint: Option<(i32, i32)>,
    pub(super) route: Vec<(i32, i32)>,
    pub(super) route_index: usize,
    pub(super) route_objective: Option<(i32, i32)>,
    pub(super) last_formation_command_tick: Option<u32>,
    pub(super) assembly_started_tick: Option<u32>,
    /// Trace only: why the assembling push last stayed home (`gate=` on the push trace).
    pub(super) gate_note: String,
    /// Trace only: the launched push's march state (`mv=` on the push trace).
    pub(super) march_note: String,
    pub(super) waypoint_started_tick: Option<u32>,
    pub(super) repush_count: usize,
    pub(super) recall_active: bool,
    pub(super) contact_last_tick: Option<u32>,
    /// Push Tanks whose latest order was Hold Position. A holding Tank picks its own targets in
    /// range without moving; sending Hold again would clear that target.
    pub(super) held_tanks: BTreeSet<u32>,
    pub(super) focus_target: Option<u32>,
    pub(super) focus_stable_since: Option<u32>,
    pub(super) smoke_target: Option<u32>,
    pub(super) smoke_focus_target: Option<u32>,
    pub(super) smoke_expires_tick: Option<u32>,
    /// When the push was last ordered to clear a Tank Trap in its way.
    pub(super) trap_order_tick: Option<u32>,
    /// The live Jeff's push Tanks: where each last stood when it made progress, and when.
    pub(super) progress_marks: BTreeMap<u32, ((i32, i32), u32)>,
    /// Tanks let go as stuck and where they stood; no push takes them until they move.
    pub(super) stuck_tanks: BTreeMap<u32, (i32, i32)>,
    /// The live Jeff's push Tanks: where the last movement order sent each, in world units.
    pub(super) move_targets: BTreeMap<u32, (i32, i32)>,
    /// The live Jeff's launched push: its nearest approach to its objective so far, and when.
    pub(super) watchdog: Option<(i32, u32)>,
    /// When the watchdog last looked: time in contact since then does not count as stalled.
    pub(super) watchdog_checked: Option<u32>,
    /// Until when a push the watchdog sent straight at its objective is left to its attack-move.
    pub(super) watchdog_assault_until: Option<u32>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct AiDecisionMemory {
    pub(super) expansion_security: super::expansion_security::ExpansionSecurity,
    /// Jeff's bases beyond the natural: dry-well unlocks, the site being taken and its guards.
    pub(super) later_bases: super::later_bases::LaterBases,
    /// Jeff's forward picket and the Riflemen sealing the home line during a raid alert.
    pub(super) route_line: super::defense::RouteLine,
    pub(super) pressure_economy: super::pressure_economy::PressureEconomy,
    /// Jeff's starting Riflemen marching on the enemy, until they fall back home.
    pub(super) opening_rush: super::opening_rush::OpeningRush,
    /// The live Jeff's enemy Tank memory, Tank order overrides, and smoke assault.
    pub(super) tank_micro: super::tank_micro::TankMicro,
    pub(super) trap_breach: super::trap_breach::TrapBreach,
    /// The live Jeff's raiding party on the enemy's third base.
    pub(super) third_pressure: super::third_pressure::ThirdPressure,
    /// The live Jeff's raid response, sentries, outranged units and enemy infantry sightings.
    pub(super) raid_defense: super::defense::RaidDefense,
    /// The live Jeff's spend plan's timings of unfinished buildings and Tank Unlock.
    pub(super) spend_plan: super::spend_plan::SpendPlanMemory,
    /// Jeff's AI V1.1's own state.
    pub(super) jeff_v1_1: super::jeff_v1_1::V1_1Memory,
    profile_id: Option<&'static str>,
    attack_first_size: Option<usize>,
    next_attack_size: usize,
    last_attack_tick: Option<u32>,
    defensive_panic_started_tick: Option<u32>,
    defensive_panic_last_tick: Option<u32>,
    defensive_panic_response: DefensivePanicResponse,
    defensive_incident: Option<DefensiveIncidentMemory>,
    /// Tanks local defense has parked for the stationary range bonus. Holding clears the Tank's
    /// target, so the order is only re-sent when a held Tank is seen moving again.
    pub(super) local_defense_held_tanks: BTreeSet<u32>,
    /// Completed building HP at the previous local-defense decision, to spot damage from fog.
    pub(super) local_defense_building_hp: BTreeMap<u32, u32>,
    /// Last decision tick on which a completed building lost HP.
    pub(super) local_defense_building_hit_tick: Option<u32>,
    defender_posture: BTreeMap<u32, DefenderPostureMemory>,
    entrenchment_available_since: Option<u32>,
    pub(super) pending_upgrades: BTreeSet<UpgradeKind>,
    pressure_research_producers: BTreeMap<UpgradeKind, u32>,
    launched_frontal_units: BTreeMap<u32, u32>,
    /// The push under way (or forming), its units, route and firing state.
    pub(super) containment: ContainmentPush,
    /// How the push comes at its target: the side after failed pushes, and the current leg.
    pub(super) approach: super::frontal::approach::PushApproach,
    /// The Tank Trap home Tanks were last sent to clear, and when.
    pub(super) trap_order: Option<(u32, u32)>,
    /// How many enemy Tanks were in sight together, by tick, over the last
    /// `ENEMY_TANK_MEMORY_TICKS`. Counting every Tank seen instead also counted the ones Jeff had
    /// destroyed: AI 2.1 feeding Tanks into Jeff's defense read as 8-9 while it had 3.
    pub(super) enemy_tank_sightings: BTreeMap<u32, usize>,
    /// How many enemy Tanks were in an attack on Jeff's bases, by tick, over the last
    /// `ENEMY_ATTACK_MEMORY_TICKS`.
    pub(super) enemy_attack_sightings: BTreeMap<u32, usize>,
    /// Jeff's home Tanks (see `home_armor`): the main's steel centre last seen, which outlives
    /// the steel; this decision's home post; whether Tanks shelling a base outnumber the home Tanks
    /// that could answer them; where each Tank stood at the last decision; and Tanks recently sent
    /// to the post, by tick.
    pub(super) home_steel_anchor: Option<(i32, i32)>,
    pub(super) home_post: Option<super::home_armor::HomePost>,
    pub(super) home_outgunned: bool,
    pub(super) home_tank_positions: BTreeMap<u32, (i32, i32)>,
    pub(super) home_tank_orders: BTreeMap<u32, u32>,
    pub(super) home_defensive_tank: Option<u32>,
    pub(super) home_defensive_tank_assigned_once: bool,
    pub(super) enemy_natural_resource_depot: Option<u32>,
    pub(super) enemy_natural_destroyed: bool,
    pub(super) enemy_main_resource_depot: Option<u32>,
    pub(super) enemy_main_destroyed: bool,
    pub(super) endgame_search_waypoint: usize,
    pub(super) turtle_opening_riflemen_ordered: usize,
    incomplete_resource_depots: BTreeMap<u32, IncompleteResourceDepotMemory>,
}

impl AiDecisionMemory {
    /// Jeff's AI V1.1 (`mainvis`): notes which enemy start tiles Jeff sees this decision, for
    /// `frontal::update_enemy_main_state`.
    pub(crate) fn note_start_views(&mut self, frame: &crate::sdk::AiFrame) {
        if !self
            .profile_id()
            .is_some_and(crate::ai_core::profiles::is_jeff_v1_1)
            || super::jeff_v1_1::off("mainvis")
        {
            return;
        }
        let me = frame.player_id();
        self.jeff_v1_1.start_views = Some(
            frame
                .players()
                .iter()
                .filter(|player| player.id != me)
                .map(|player| player.start_tile)
                .filter(|&(x, y)| frame.tile_visible(x, y))
                .collect(),
        );
    }

    /// Records the fighters each side has lost so far, from the host's loss counts: Jeff's own, and
    /// the enemy's as Jeff saw them die. Engineers are left out: this is the fights' trade, which
    /// Jeff's AI V1.1's opening reads (`ecafter`).
    pub(crate) fn note_losses(
        &mut self,
        own: &crate::sdk::AiLosses,
        enemies: &BTreeMap<u32, crate::sdk::AiLosses>,
    ) {
        fn fighters(losses: &crate::sdk::AiLosses) -> u32 {
            losses
                .units
                .iter()
                .filter(|(kind, _)| **kind != EntityKind::Worker)
                .map(|(_, count)| *count)
                .fold(0u32, u32::saturating_add)
        }
        // Every unit's cost, Oil counted twice (`tradeexpand`).
        fn value(losses: &crate::sdk::AiLosses) -> u32 {
            losses
                .units
                .iter()
                .map(|(kind, count)| {
                    let (steel, oil) = rts_rules::economy::cost(*kind);
                    steel
                        .saturating_add(oil.saturating_mul(2))
                        .saturating_mul(*count)
                })
                .fold(0u32, u32::saturating_add)
        }
        self.jeff_v1_1.deaths = fighters(own);
        self.jeff_v1_1.kills = enemies
            .values()
            .map(fighters)
            .fold(0u32, u32::saturating_add);
        self.jeff_v1_1.tanks_killed = enemies
            .values()
            .filter_map(|losses| losses.units.get(&EntityKind::Tank).copied())
            .fold(0u32, u32::saturating_add);
        self.jeff_v1_1.value_lost = value(own);
        self.jeff_v1_1.value_killed = enemies.values().map(value).fold(0u32, u32::saturating_add);
    }

    /// Pressure must retry interrupted research on a replacement producer. Other profiles retain
    /// their existing research bookkeeping and policy.
    pub(super) fn note_research_producer(&mut self, upgrade: UpgradeKind, producer: u32) {
        if self.profile_id == Some(crate::ai_core::profiles::PRESSURE_AI_ID) {
            self.pressure_research_producers.insert(upgrade, producer);
        }
    }

    pub(super) fn sync_pressure_research(&mut self, observation: &AiObservation) {
        let pending = &mut self.pending_upgrades;
        self.pressure_research_producers
            .retain(|upgrade, producer| {
                if observation.upgrades.contains(upgrade)
                    || !observation
                        .owned
                        .iter()
                        .any(|e| e.id == *producer && e.hp > 0)
                {
                    pending.remove(upgrade);
                    false
                } else {
                    true
                }
            });
    }

    pub(crate) fn for_profile(profile: &AiProfile) -> Self {
        Self {
            expansion_security: Default::default(),
            later_bases: Default::default(),
            route_line: Default::default(),
            pressure_economy: Default::default(),
            opening_rush: Default::default(),
            tank_micro: Default::default(),
            trap_breach: Default::default(),
            third_pressure: Default::default(),
            raid_defense: Default::default(),
            spend_plan: Default::default(),
            jeff_v1_1: Default::default(),
            profile_id: Some(profile.id),
            attack_first_size: Some(profile.attack.first_attack_size),
            next_attack_size: profile.attack.first_attack_size,
            last_attack_tick: None,
            defensive_panic_started_tick: None,
            defensive_panic_last_tick: None,
            defensive_panic_response: DefensivePanicResponse::Riflemen,
            defensive_incident: None,
            local_defense_held_tanks: BTreeSet::new(),
            local_defense_building_hp: BTreeMap::new(),
            local_defense_building_hit_tick: None,
            defender_posture: BTreeMap::new(),
            entrenchment_available_since: None,
            pending_upgrades: BTreeSet::new(),
            pressure_research_producers: BTreeMap::new(),
            launched_frontal_units: BTreeMap::new(),
            containment: ContainmentPush::default(),
            approach: Default::default(),
            trap_order: None,
            enemy_tank_sightings: BTreeMap::new(),
            enemy_attack_sightings: BTreeMap::new(),
            home_steel_anchor: None,
            home_post: None,
            home_outgunned: false,
            home_tank_positions: BTreeMap::new(),
            home_tank_orders: BTreeMap::new(),
            home_defensive_tank: None,
            home_defensive_tank_assigned_once: false,
            enemy_natural_resource_depot: None,
            enemy_natural_destroyed: false,
            enemy_main_resource_depot: None,
            enemy_main_destroyed: false,
            endgame_search_waypoint: 0,
            turtle_opening_riflemen_ordered: 0,
            incomplete_resource_depots: BTreeMap::new(),
        }
    }

    pub(crate) fn desired_attack_size(&mut self, profile: &AiProfile, tick: u32) -> usize {
        self.desired_attack_size_for(profile, profile.attack, tick)
    }

    pub(super) fn desired_attack_size_for(
        &mut self,
        profile: &AiProfile,
        attack: AttackPolicy,
        tick: u32,
    ) -> usize {
        self.ensure_attack_policy(profile, attack);
        if self
            .last_attack_tick
            .map(|last| tick.saturating_sub(last) >= attack.regroup_reset_ticks)
            .unwrap_or(false)
        {
            self.next_attack_size = attack.first_attack_size;
        }
        self.next_attack_size
    }

    pub(super) fn note_attack_for(
        &mut self,
        profile: &AiProfile,
        attack: AttackPolicy,
        tick: u32,
        units: &[u32],
    ) {
        self.ensure_attack_policy(profile, attack);
        self.last_attack_tick = Some(tick);
        self.next_attack_size = self.next_attack_size.saturating_add(attack.wave_growth);
        if profile.frontal_wave.exclude_launched_ticks.is_some() {
            for unit in units {
                self.launched_frontal_units.insert(*unit, tick);
            }
        }
    }

    pub(super) fn attack_due_for(
        &mut self,
        profile: &AiProfile,
        attack: AttackPolicy,
        tick: u32,
    ) -> bool {
        self.ensure_attack_policy(profile, attack);
        self.last_attack_tick
            .map(|last| tick.saturating_sub(last) >= attack.reissue_cadence_ticks)
            .unwrap_or(true)
    }

    pub(super) fn ensure_profile(&mut self, profile: &AiProfile) {
        if self.profile_id == Some(profile.id) && self.next_attack_size != 0 {
            return;
        }
        self.profile_id = Some(profile.id);
        self.expansion_security = Default::default();
        self.pressure_economy = Default::default();
        self.spend_plan = Default::default();
        self.tank_micro = Default::default();
        self.trap_breach = Default::default();
        self.third_pressure = Default::default();
        self.attack_first_size = Some(profile.attack.first_attack_size);
        self.next_attack_size = profile.attack.first_attack_size;
        self.last_attack_tick = None;
        self.defensive_panic_started_tick = None;
        self.defensive_panic_last_tick = None;
        self.defensive_panic_response = DefensivePanicResponse::Riflemen;
        self.defensive_incident = None;
        self.defender_posture.clear();
        self.entrenchment_available_since = None;
        self.pending_upgrades.clear();
        self.pressure_research_producers.clear();
        self.launched_frontal_units.clear();
        self.containment.stationary_since = None;
        self.containment.wave_launched = false;
        self.containment.opening_tanks.clear();
        self.containment.recovery_active = false;
        self.containment.active_tanks.clear();
        self.containment.active_scout = None;
        self.containment.active_riflemen.clear();
        self.containment.march_waypoint = None;
        self.containment.route.clear();
        self.containment.route_index = 0;
        self.containment.route_objective = None;
        self.containment.last_formation_command_tick = None;
        self.containment.assembly_started_tick = None;
        self.containment.waypoint_started_tick = None;
        self.containment.repush_count = 0;
        self.containment.recall_active = false;
        self.containment.contact_last_tick = None;
        self.containment.held_tanks.clear();
        self.containment.focus_target = None;
        self.containment.focus_stable_since = None;
        self.containment.smoke_target = None;
        self.containment.smoke_focus_target = None;
        self.containment.smoke_expires_tick = None;
        self.home_defensive_tank = None;
        self.home_defensive_tank_assigned_once = false;
        self.enemy_natural_resource_depot = None;
        self.enemy_natural_destroyed = false;
        self.enemy_main_resource_depot = None;
        self.enemy_main_destroyed = false;
        self.endgame_search_waypoint = 0;
        self.turtle_opening_riflemen_ordered = 0;
        self.incomplete_resource_depots.clear();
    }

    fn ensure_attack_policy(&mut self, profile: &AiProfile, attack: AttackPolicy) {
        self.ensure_profile(profile);
        if self.attack_first_size == Some(attack.first_attack_size) && self.next_attack_size != 0 {
            return;
        }
        self.attack_first_size = Some(attack.first_attack_size);
        self.next_attack_size = attack.first_attack_size;
        self.last_attack_tick = None;
        self.launched_frontal_units.clear();
    }

    pub(super) fn launched_frontal_unit_exclusions(
        &mut self,
        profile: &AiProfile,
        tick: u32,
        owned_units: &BTreeSet<u32>,
    ) -> BTreeSet<u32> {
        let Some(exclude_ticks) = profile.frontal_wave.exclude_launched_ticks else {
            self.launched_frontal_units.clear();
            return BTreeSet::new();
        };
        self.launched_frontal_units.retain(|unit, launched_tick| {
            owned_units.contains(unit) && tick.saturating_sub(*launched_tick) < exclude_ticks
        });
        self.launched_frontal_units.keys().copied().collect()
    }

    pub(super) fn defensive_panic(
        &mut self,
        threat_response: Option<DefensivePanicResponse>,
        tick: u32,
    ) -> DefensivePanic {
        if let Some(response) = threat_response {
            let should_restart = self
                .defensive_panic_last_tick
                .map(|last| tick.saturating_sub(last) > DEFENSIVE_PANIC_GRACE_TICKS)
                .unwrap_or(true);
            if should_restart {
                self.defensive_panic_started_tick = Some(tick);
            }
            self.defensive_panic_last_tick = Some(tick);
            self.defensive_panic_response = response;
        }

        let active = self
            .defensive_panic_last_tick
            .map(|last| tick.saturating_sub(last) <= DEFENSIVE_PANIC_GRACE_TICKS)
            .unwrap_or(false);
        if !active {
            self.defensive_panic_started_tick = None;
            self.defensive_panic_response = DefensivePanicResponse::Riflemen;
        }
        let sustained = active
            && self
                .defensive_panic_started_tick
                .map(|started| tick.saturating_sub(started) >= DEFENSIVE_PANIC_SUSTAINED_TICKS)
                .unwrap_or(false);
        DefensivePanic {
            active,
            sustained,
            response: self.defensive_panic_response,
        }
    }

    pub(super) fn note_defensive_contact(
        &mut self,
        tick: u32,
        position: (f32, f32),
        threat_value: u32,
        armored_threat: bool,
    ) {
        self.defensive_incident = Some(DefensiveIncidentMemory {
            last_contact_tick: tick,
            x: position.0.round() as i32,
            y: position.1.round() as i32,
            threat_value,
            armored_threat,
        });
    }

    pub(super) fn defensive_incident(
        &mut self,
        tick: u32,
        search_ticks: u32,
    ) -> Option<DefensiveIncident> {
        let incident = self.defensive_incident?;
        if tick.saturating_sub(incident.last_contact_tick) > search_ticks {
            self.defensive_incident = None;
            return None;
        }
        Some(DefensiveIncident {
            last_contact_tick: incident.last_contact_tick,
            position: (incident.x as f32, incident.y as f32),
            threat_value: incident.threat_value,
            armored_threat: incident.armored_threat,
        })
    }

    /// The site Jeff's natural security holds for the natural, if any.
    pub(crate) fn natural_site(&self) -> Option<(u32, u32)> {
        self.expansion_security.site
    }

    /// Where home defense last met the enemy, if it did within `ticks`.
    pub(super) fn recent_defensive_contact(&self, tick: u32, ticks: u32) -> Option<(f32, f32)> {
        self.defensive_incident
            .filter(|incident| tick.saturating_sub(incident.last_contact_tick) <= ticks)
            .map(|incident| (incident.x as f32, incident.y as f32))
    }

    pub(super) fn clear_defensive_incident(&mut self) {
        self.defensive_incident = None;
    }

    /// Record the enemy Tanks in sight and forget those not seen for a while.
    pub(super) fn note_enemy_tanks(&mut self, observation: &AiObservation) {
        let tick = observation.tick;
        let visible = observation
            .visible_enemies
            .iter()
            .filter(|enemy| enemy.kind == EntityKind::Tank && enemy.hp > 0)
            .count();
        if visible > 0 {
            self.enemy_tank_sightings.insert(tick, visible);
        }
        self.enemy_tank_sightings
            .retain(|seen, _| tick.saturating_sub(*seen) <= ENEMY_TANK_MEMORY_TICKS);
        let attacking = super::defense::local_defense_contact(observation).map_or(0, |contact| {
            observation
                .visible_enemies
                .iter()
                .filter(|enemy| {
                    enemy.kind == EntityKind::Tank && contact.target_ids.contains(&enemy.id)
                })
                .count()
        });
        // Tanks shelling a base from outside the local defense zone are attacking it too.
        let shelling = super::defense::tank_siege_contact(observation)
            .map_or(0, |siege| siege.target_ids.len());
        let attacking = attacking.max(shelling);
        if attacking > 0 {
            self.enemy_attack_sightings.insert(tick, attacking);
        }
        self.enemy_attack_sightings
            .retain(|seen, _| tick.saturating_sub(*seen) <= ENEMY_ATTACK_MEMORY_TICKS);
    }

    /// The most enemy Tanks seen together in one attack on Jeff's bases within the last
    /// `ENEMY_ATTACK_MEMORY_TICKS`.
    pub(super) fn largest_recent_attack(&self) -> usize {
        self.enemy_attack_sightings
            .values()
            .copied()
            .max()
            .unwrap_or(0)
    }

    /// Units the route line, the opening rush, the trap breach and the third-base party own.
    /// The profile this memory belongs to.
    pub(super) fn profile_id(&self) -> Option<&'static str> {
        self.profile_id
    }

    pub(super) fn squad_reserved(&self) -> BTreeSet<u32> {
        self.route_line
            .reserved()
            .chain(self.opening_rush.reserved())
            .chain(self.trap_breach.reserved())
            .chain(self.third_pressure.reserved())
            .chain(self.jeff_v1_1.tank_raid.units())
            .chain(self.jeff_v1_1.deny.units())
            .chain(self.jeff_v1_1.meth_strike.units())
            .chain(self.jeff_v1_1.rifle_raid.units())
            .chain(self.jeff_v1_1.nat_guns.units())
            .chain(self.jeff_v1_1.later_intel.units())
            .chain(self.jeff_v1_1.counter.units())
            .chain(self.jeff_v1_1.nest_crush.units())
            .collect()
    }

    /// Whether the opening rush or Jeff's AI V1.1's Meth strike owns the unit.
    pub(super) fn rush_reserved(&self, id: u32) -> bool {
        self.opening_rush.is_reserved(id)
            || self.jeff_v1_1.meth_strike.holds(id)
            || self.jeff_v1_1.rifle_raid.holds(id)
    }

    /// Whether the trap breach (its concave is the defense where it stands) or the third-base
    /// party (it is away) owns the unit, so it never runs home to defend.
    pub(super) fn stays_out_of_home_defense(&self, id: u32) -> bool {
        self.trap_breach.is_reserved(id)
            || self.third_pressure.is_reserved(id)
            || self.jeff_v1_1.tank_raid.holds(id)
            || self.jeff_v1_1.deny.holds(id)
            || self.jeff_v1_1.rifle_raid.holds(id)
            || self.jeff_v1_1.meth_strike.holds(id)
            || self.jeff_v1_1.scout.unit == Some(id)
            || self.jeff_v1_1.natclear.holds(id)
            || self.jeff_v1_1.breakout.holds(id)
            || self.jeff_v1_1.push.convoy_holds(id)
            || self.jeff_v1_1.later_intel.units().any(|unit| unit == id)
            || self.jeff_v1_1.counter.holds(id)
    }

    /// How many Tanks Jeff keeps home, the home Tank included: three for every four Tanks in the
    /// largest recent attack, between `HOME_TANK_RESERVE_MIN` and `HOME_TANK_RESERVE_MAX`. Across
    /// 86 AI 2.1 attacks, 2-4 Tanks with the entrenched infantry held attacks of 3-4 Tanks; bases
    /// fell to 5 Tanks against none and 3 against 2.
    pub(super) fn home_tank_reserve(&self) -> usize {
        (self.largest_recent_attack() * 3)
            .div_ceil(4)
            .clamp(HOME_TANK_RESERVE_MIN, HOME_TANK_RESERVE_MAX)
    }

    /// The most enemy Tanks seen together within the last `ENEMY_TANK_MEMORY_TICKS`.
    pub(super) fn recent_enemy_tanks(&self) -> usize {
        self.enemy_tank_sightings
            .values()
            .copied()
            .max()
            .unwrap_or(0)
    }

    pub(super) fn sync_defender_posture(&mut self, observation: &AiObservation) {
        if observation.upgrades.contains(&UpgradeKind::Entrenchment) {
            self.entrenchment_available_since
                .get_or_insert(observation.tick);
        } else {
            self.entrenchment_available_since = None;
        }
        let active: BTreeSet<u32> = observation
            .owned
            .iter()
            .filter(|entity| {
                entity.is_complete
                    && entity.hp > 0
                    && rts_rules::balance::is_entrenchment_eligible_infantry(entity.kind)
            })
            .map(|entity| entity.id)
            .collect();
        self.defender_posture
            .retain(|unit_id, _| active.contains(unit_id));
        for unit in observation
            .owned
            .iter()
            .filter(|entity| active.contains(&entity.id))
        {
            let x = unit.x.round() as i32;
            let y = unit.y.round() as i32;
            self.defender_posture
                .entry(unit.id)
                .and_modify(|posture| {
                    let moved =
                        posture.x != x || posture.y != y || unit.state == AiEntityState::Move;
                    if moved {
                        posture.stationary_since = observation.tick;
                    }
                    posture.x = x;
                    posture.y = y;
                })
                .or_insert(DefenderPostureMemory {
                    x,
                    y,
                    stationary_since: observation.tick,
                });
        }
    }

    pub(super) fn estimated_entrenchment_ticks(
        &self,
        observation: &AiObservation,
        unit_id: u32,
    ) -> u32 {
        let Some(available_since) = self.entrenchment_available_since else {
            return 0;
        };
        self.defender_posture.get(&unit_id).map_or(0, |posture| {
            observation
                .tick
                .saturating_sub(posture.stationary_since.max(available_since))
                .min(rts_rules::balance::ENTRENCHMENT_DIG_IN_TICKS)
        })
    }

    pub(super) fn sync_turtle_opening(&mut self, profile: &AiProfile, observation: &AiObservation) {
        let Some(policy) = profile.turtle_defense else {
            self.turtle_opening_riflemen_ordered = 0;
            return;
        };
        self.turtle_opening_riflemen_ordered = self
            .turtle_opening_riflemen_ordered
            .max(unit_and_queue_count(observation, EntityKind::Rifleman))
            .min(policy.opening_riflemen);
    }

    pub(super) fn sync_incomplete_resource_depots(&mut self, observation: &AiObservation) {
        let mut active_sites = BTreeMap::new();
        for site in observation
            .owned
            .iter()
            .filter(|entity| entity.kind == EntityKind::ResourceDepot && !entity.is_complete)
        {
            active_sites.insert(site.id, site.hp);
        }
        self.incomplete_resource_depots
            .retain(|site_id, _| active_sites.contains_key(site_id));
        for (site_id, hp) in active_sites {
            self.incomplete_resource_depots
                .entry(site_id)
                .and_modify(|site| {
                    if hp < site.hp {
                        site.last_damage_tick = observation.tick;
                    }
                    site.hp = hp;
                })
                .or_insert(IncompleteResourceDepotMemory {
                    hp,
                    last_damage_tick: observation.tick,
                });
        }
    }

    pub(super) fn resource_depot_is_safe_to_resume(&self, site_id: u32, tick: u32) -> bool {
        self.incomplete_resource_depots
            .get(&site_id)
            .map(|site| {
                tick.saturating_sub(site.last_damage_tick) >= RESOURCE_DEPOT_RESUME_SAFE_TICKS
            })
            .unwrap_or(false)
    }

    pub(super) fn sync_home_defensive_tank(
        &mut self,
        observation: &AiObservation,
        profile: &AiProfile,
    ) {
        if profile.home_anti_tank.is_none() || !self.containment.wave_launched {
            self.home_defensive_tank = None;
            return;
        }
        // `roll` (testing, Jeff's AI V1.1 only): a mined-out main keeps no home Tank.
        let main = geometry::tile_center(observation.own_start_tile, observation.map.tile_size);
        if super::jeff_v1_1::roll::rolled(observation, self, main) {
            self.home_defensive_tank = None;
            return;
        }
        // The live Jeff never takes a Tank of the launched push for home: home defense would hold it
        // at the home post while the push waited for it to catch up, for the rest of the game.
        let push_tanks: BTreeSet<u32> = if crate::ai_core::profiles::runs_live_jeff(profile.id)
            && !self.containment.recovery_active
        {
            self.containment.active_tanks.clone()
        } else {
            BTreeSet::new()
        };
        if self.home_defensive_tank.is_some_and(|id| {
            !push_tanks.contains(&id)
                && observation
                    .owned
                    .iter()
                    .any(|entity| entity.id == id && entity.kind == EntityKind::Tank)
        }) {
            return;
        }
        let own_base = geometry::tile_center(observation.own_start_tile, observation.map.tile_size);
        self.home_defensive_tank = observation
            .owned
            .iter()
            .filter(|entity| entity.kind == EntityKind::Tank)
            .filter(|entity| !self.trap_breach.is_reserved(entity.id))
            .filter(|entity| !self.third_pressure.is_reserved(entity.id))
            .filter(|entity| !self.jeff_v1_1.tank_raid.holds(entity.id))
            .filter(|entity| !push_tanks.contains(&entity.id))
            .filter(|entity| {
                self.home_defensive_tank_assigned_once
                    || !self.containment.opening_tanks.contains(&entity.id)
            })
            .min_by(|left, right| {
                geometry::dist2(left.x, left.y, own_base.0, own_base.1)
                    .total_cmp(&geometry::dist2(right.x, right.y, own_base.0, own_base.1))
                    .then_with(|| left.id.cmp(&right.id))
            })
            .map(|entity| entity.id);
        self.home_defensive_tank_assigned_once = self.home_defensive_tank.is_some();
    }

    pub(super) fn note_turtle_train(&mut self, profile: &AiProfile, unit: EntityKind) {
        let Some(policy) = profile.turtle_defense else {
            return;
        };
        if unit == EntityKind::Rifleman {
            self.turtle_opening_riflemen_ordered = self
                .turtle_opening_riflemen_ordered
                .saturating_add(1)
                .min(policy.opening_riflemen);
        }
    }
}

fn unit_and_queue_count(observation: &AiObservation, kind: EntityKind) -> usize {
    let units = observation
        .owned
        .iter()
        .filter(|entity| entity.kind == kind)
        .count();
    let queued = observation
        .owned
        .iter()
        .filter(|entity| entity.is_complete)
        .filter(|entity| entity.production_kind == Some(kind))
        .map(|entity| entity.production_queue_len.unwrap_or(0))
        .sum::<usize>();
    units.saturating_add(queued)
}
