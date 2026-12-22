//! Jeffs Cult: the Cultivator AI, authored only against the fog-filtered strategy SDK.
//!
//! The profile is locked to the Cultivators faction (`live/factions.rs`). It owns all of its code
//! and shares no decision helpers with Jeff's AI or the other bots.
//!
//! Portals repeat Sword Disciples. A single specialist joins after the team earns enough energy.
//! - Micro (`magic.rs`): Shields go on friendly units that are under fire and not already under
//!   a healthy Shield, so Shields are never stacked for nothing; Vector Field shoves enemy clumps
//!   away from the army.

use std::collections::{BTreeMap, BTreeSet};

use rts_rules::math::GameplayMath as _;

use crate::sdk::{
    AiActions, AiCompletion, AiEntity, AiFrame, AiRulebook, AiStrategy, EntityKind, UpgradeKind,
};

mod army;
mod build;
mod intel;
mod magic;
#[cfg(test)]
mod tests;
mod war;

pub(crate) const JEFFS_CULT_ID: &str = "jeffs_cult";

/// The Cultivator Nexus shares the global Resource Depot identity.
const NEXUS: EntityKind = rts_rules::faction::CULTIVATORS_NEXUS;
/// The Cultivator Serf shares the global Worker identity.
const SERF: EntityKind = EntityKind::Worker;
/// The Cultivator Novice shares the global Warrior identity.
const NOVICE: EntityKind = EntityKind::Warrior;

#[derive(Default)]
pub(crate) struct JeffsCultStrategy {
    /// Nexuses whose Steel Mine and Pump Jack production is already switched on.
    mining: BTreeSet<u32>,
    build: build::Builder,
    army: army::Army,
    magic: magic::Magic,
    intel: intel::Intel,
    /// Sticky: the first enemy Tank this game has been seen.
    tank_seen_tick: Option<u32>,
}

impl AiStrategy for JeffsCultStrategy {
    fn step(&mut self, frame: &AiFrame, actions: &mut AiActions) {
        let Some(rules) = AiRulebook::for_frame(frame) else {
            return;
        };
        if self.tank_seen_tick.is_none()
            && frame
                .visible_enemies()
                .iter()
                .any(|e| e.kind == EntityKind::Tank)
        {
            self.tank_seen_tick = Some(frame.tick());
        }
        let enemy = self.intel.update(frame);
        let census = Census::new(frame, self.tank_seen_tick, enemy);
        self.keep_extractors_building(frame, actions);
        // Casts first: a cast clears the caster's order, so the army re-orders casters after.
        let mut casters = self.magic.step(frame, &census, actions);
        war::throw_swords(frame, &census, actions, &mut casters);
        self.build.step(frame, &census, rules, actions);
        self.army.step(frame, &census, &casters, actions);
    }
}

impl JeffsCultStrategy {
    /// Each completed Nexus builds its free Steel Mines and Pump Jacks once switched on.
    fn keep_extractors_building(&mut self, frame: &AiFrame, actions: &mut AiActions) {
        for nexus in frame
            .owned()
            .iter()
            .filter(|e| e.kind == NEXUS && e.completion == AiCompletion::Complete)
        {
            if self.mining.contains(&nexus.id) {
                continue;
            }
            let steel = actions.set_production_repeat(&[nexus.id], EntityKind::SteelMine, true);
            let oil = actions.set_production_repeat(&[nexus.id], EntityKind::PumpJack, true);
            if steel.is_ok() && oil.is_ok() {
                self.mining.insert(nexus.id);
            }
        }
    }
}

/// One decision's read of the frame, shared by the build, army and micro rules.
pub(super) struct Census {
    pub tick: u32,
    pub tile: f32,
    /// Main Nexus, or the start tile while it is missing.
    pub home: (f32, f32),
    pub enemy_start: Option<(f32, f32)>,
    pub tank_seen_tick: Option<u32>,
    /// The enemy army seen in the last minute.
    pub enemy: intel::EnemyArmy,
    pub counts: BTreeMap<EntityKind, usize>,
    /// Owned units of each kind being trained right now.
    pub training: BTreeMap<EntityKind, usize>,
    /// Every completed research, and every research being paid for and run now.
    pub upgrades_done: BTreeSet<UpgradeKind>,
    pub researching: BTreeSet<UpgradeKind>,
}

impl Census {
    fn new(frame: &AiFrame, tank_seen_tick: Option<u32>, enemy: intel::EnemyArmy) -> Self {
        let tile = frame.map().tile_size as f32;
        let start = frame
            .players()
            .iter()
            .find(|p| p.id == frame.player_id())
            .map(|p| tile_center(p.start_tile, tile));
        let home = frame
            .owned()
            .iter()
            .filter(|e| e.kind == NEXUS && e.completion == AiCompletion::Complete)
            .min_by(|a, b| {
                let anchor = start.unwrap_or(a.position);
                dist(a.position, anchor).total_cmp(&dist(b.position, anchor))
            })
            .map(|e| e.position)
            .or(start)
            .unwrap_or((0.0, 0.0));
        let enemy_start = frame
            .players()
            .iter()
            .filter(|p| p.team_id != frame.team_id() && p.is_alive)
            .map(|p| tile_center(p.start_tile, tile))
            .min_by(|a, b| dist(*a, home).total_cmp(&dist(*b, home)));
        let mut counts = BTreeMap::new();
        let mut training = BTreeMap::new();

        let mut researching = BTreeSet::new();
        for e in frame.owned() {
            *counts.entry(e.kind).or_insert(0) += 1;
            if let Some(production) = e.production {
                if let Some(kind) = production.current_kind {
                    *training.entry(kind).or_insert(0) += 1;
                }
                if let Some(upgrade) = production.current_upgrade {
                    researching.insert(upgrade);
                }
            }
        }

        Self {
            tick: frame.tick(),
            tile,
            home,
            enemy_start,
            tank_seen_tick,
            enemy,
            counts,
            training,

            upgrades_done: frame.completed_upgrades().iter().copied().collect(),
            researching,
        }
    }

    pub fn count(&self, kind: EntityKind) -> usize {
        self.counts.get(&kind).copied().unwrap_or(0)
    }

    pub fn training(&self, kind: EntityKind) -> usize {
        self.training.get(&kind).copied().unwrap_or(0)
    }

    pub fn adepts(&self) -> usize {
        self.count(EntityKind::MagicAdept)
            + self.count(EntityKind::WarAdept)
            + self.count(EntityKind::WindAdept)
    }

    pub fn seconds(&self) -> u32 {
        self.tick / rts_rules::balance::TICK_HZ
    }

    pub fn has(&self, upgrade: UpgradeKind) -> bool {
        self.upgrades_done.contains(&upgrade)
    }

    /// Done, or paid for and running.
    pub fn has_or_researching(&self, upgrade: UpgradeKind) -> bool {
        self.has(upgrade) || self.researching.contains(&upgrade)
    }
}

pub(super) fn tile_center(tile: (u32, u32), size: f32) -> (f32, f32) {
    ((tile.0 as f32 + 0.5) * size, (tile.1 as f32 + 0.5) * size)
}

pub(super) fn dist(a: (f32, f32), b: (f32, f32)) -> f32 {
    (a.0 - b.0).det_hypot(a.1 - b.1)
}

/// A step of `length` from `from` toward `to` (or `from` itself when they coincide).
pub(super) fn toward(from: (f32, f32), to: (f32, f32), length: f32) -> (f32, f32) {
    let d = dist(from, to);
    if d < 1.0 {
        return from;
    }
    (
        from.0 + (to.0 - from.0) / d * length,
        from.1 + (to.1 - from.1) / d * length,
    )
}

pub(super) fn is_fighter(kind: EntityKind) -> bool {
    matches!(
        kind,
        EntityKind::Warrior | EntityKind::MagicAdept | EntityKind::WarAdept | EntityKind::WindAdept
    )
}

pub(super) fn alive(e: &AiEntity) -> bool {
    e.health.current > 0 && e.completion == AiCompletion::Complete
}

/// Rough fighting value used to compare armies and to weigh who most needs a Shield.
pub(super) fn power(e: &AiEntity) -> f32 {
    let base = match e.kind {
        EntityKind::Warrior => 1.0,
        EntityKind::MagicAdept => 3.2,
        EntityKind::WarAdept => 3.6,
        EntityKind::WindAdept => 3.0,
        EntityKind::Rifleman | EntityKind::Panzerfaust => 1.0,
        EntityKind::MachineGunner => 1.7,
        EntityKind::ScoutCar | EntityKind::AntiTankGun | EntityKind::MortarTeam => 1.5,
        EntityKind::Tank => 6.0,
        EntityKind::Artillery | EntityKind::RocketLauncher => 2.0,
        _ => 0.0,
    };
    let rank = if e.cultivator.is_some_and(|c| c.master) {
        1.6
    } else {
        1.0
    };
    let health = if e.health.maximum == 0 {
        1.0
    } else {
        0.35 + 0.65 * e.health.current as f32 / e.health.maximum as f32
    };
    base * rank * health
}

/// Armed enemy units (not workers or buildings).
pub(crate) fn armed_enemy(e: &AiEntity) -> bool {
    e.kind.is_unit()
        && e.health.current > 0
        && !matches!(e.kind, EntityKind::Worker)
        && rts_rules::balance::unit_stats(e.kind)
            .is_some_and(|s| s.dmg > 0 || e.kind == EntityKind::Artillery)
}

/// Enemy weapon reach in world pixels.
pub(super) fn reach(e: &AiEntity, tile: f32) -> f32 {
    rts_rules::balance::unit_stats(e.kind).map_or(5.0, |s| s.range_tiles.max(1.0)) * tile
}

/// An owned unit's ability is off cooldown.
pub(super) fn ability_ready(unit: &AiEntity, ability: rts_rules::faction::AbilityKind) -> bool {
    unit.abilities
        .iter()
        .any(|a| a.kind == ability && a.cooldown_left == 0)
}
