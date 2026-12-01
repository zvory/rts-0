//! War Adept micro: Throw Sword (a Technique Library research).
//!
//! Throw Sword reaches 7.5 tiles for 20 + 40 damage and recharges in 80 s (40 s for a Master).
//! War Adepts earn double insight from Tank damage, so the sword goes at Tanks first, then at the
//! crews that hurt Adepts most from range (Machine Gunners, Anti-Tank Guns, Mortars), then at any
//! armed enemy outside sword reach.
use std::collections::BTreeSet;

use rts_rules::faction::{AbilityKind, UpgradeKind};

use super::{ability_ready, alive, armed_enemy, dist, Census};
use crate::sdk::{AiActions, AiEntity, AiFrame, EntityKind, UnitGroup};

/// Stay inside the 7.5-tile reach so the throw never walks.
const THROW_TILES: f32 = 7.2;
/// Closer than this the spear does the job.
const MIN_THROW_TILES: f32 = 2.5;

pub(super) fn throw_swords(
    frame: &AiFrame,
    census: &Census,
    actions: &mut AiActions,
    casters: &mut BTreeSet<u32>,
) {
    if !census.has(UpgradeKind::TechniqueThrowSword) {
        return;
    }
    let tile = census.tile;
    let enemies: Vec<&AiEntity> = frame
        .visible_enemies()
        .iter()
        .filter(|e| armed_enemy(e))
        .collect();
    if enemies.is_empty() {
        return;
    }
    for adept in frame.owned().iter().filter(|e| {
        e.kind == EntityKind::WarAdept && alive(e) && ability_ready(e, AbilityKind::ThrowSword)
    }) {
        let rank = |e: &AiEntity| match e.kind {
            EntityKind::Tank => 0,
            EntityKind::MachineGunner | EntityKind::AntiTankGun | EntityKind::MortarTeam => 1,
            _ => 2,
        };
        let target = enemies
            .iter()
            .filter(|e| {
                let d = dist(e.position, adept.position);
                d <= THROW_TILES * tile
                    && (e.kind == EntityKind::Tank || d >= MIN_THROW_TILES * tile)
            })
            .min_by(|a, b| {
                rank(a).cmp(&rank(b)).then_with(|| {
                    dist(a.position, adept.position).total_cmp(&dist(b.position, adept.position))
                })
            });
        let Some(target) = target else {
            continue;
        };
        let Ok(group) = UnitGroup::new([adept.id]) else {
            continue;
        };
        if actions
            .cast_at(
                &group,
                AbilityKind::ThrowSword,
                target.position.0,
                target.position.1,
                false,
            )
            .is_ok()
        {
            casters.insert(adept.id);
        }
    }
}
