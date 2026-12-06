//! Production: Dao research and what each Portal repeats.
//!
//! - First Dao the moment the Pavilion is up; Dao of War when the first enemy Tank is seen or by
//!   3:45 (soupman: War second at 3:15-4:35, whenever Tanks came).
//! - Before the Dao of War every Portal repeats Magic Adepts. Then at least 35% War, and once
//!   Tanks are out the share follows the Tanks seen in the last minute: 0.2 + 0.12 a Tank, up to
//!   70% (soupman against Jeff's five to seven Tanks: 19-32 War to 7-13 Magic). Magic stays the
//!   core for its Shields.
//! - Only Magic and War: no Tournament Grounds, so no Wind Adepts.
use rts_sim::game::entity::RallyKind;

use rts_rules::faction::AbilityKind;

use super::{idle, Builder, Saving, LIBRARY, PAVILION, PORTAL, SHOP};
use crate::jeffs_cult::{dist, Census, FIRST_DAO, NOVICE};
use crate::sdk::{
    AiActions, AiCompletion, AiDao, AiEntity, AiFrame, EntityKind, UnitGroup, UpgradeKind,
};

/// Novices alive or training before the first Dao finishes (the two starting Novices count).
const OPENING_NOVICES: usize = 3;
/// Shield research after this many Magic Adepts, or by this time.
const SHIELD_AFTER_ADEPTS: usize = 2;
const SHIELD_BY_SECONDS: u32 = 120;
/// Dao of War by this time even without a Tank sighting.
const WAR_DAO_BY_SECONDS: u32 = 225;
/// Portal roles are re-decided at most this often.
const ROLE_PERIOD_TICKS: u32 = rts_rules::balance::TICK_HZ * 10;
/// The least War Adept share once the Dao of War is done, Tanks or not.
const WAR_FLOOR: f32 = 0.35;
/// Buy Shop items only with this much Oil spare, and only these, in order: Vitality (+150 HP)
/// and Armor (+50% armor against fire without armor penetration).
const SHOP_SPARE_OIL: u32 = 300;
const SHOP_ITEMS: [AbilityKind; 2] = [AbilityKind::VitalityTreasure, AbilityKind::ArmorTreasure];
/// A bought item is in flight this long before the frame lists it.
const DELIVERY_TICKS: u32 = rts_rules::balance::TICK_HZ * 20;

impl Builder {
    /// Research in priority order, each at its own idle building, so the Pavilion and the
    /// Library can work at once:
    /// 1. the first Dao (Pavilion), the moment the Pavilion is up;
    /// 2. Shield (Library), after the first two Magic Adepts or by 2:00: Magic's whole strength;
    /// 3. Dao of War (Pavilion), at the first enemy Tank or by 3:45;
    /// 4. Throw Sword, then Charge (Library), once War is done: War Adepts' Tank tools.
    ///
    /// The first three stop production until they are paid (Oil always comes in); the War
    /// techniques wait for spare money. Returns what production should save for.
    pub(super) fn research(
        &mut self,
        frame: &AiFrame,
        census: &Census,
        actions: &mut AiActions,
    ) -> Option<Saving> {
        let first_paid = census.has_or_researching(FIRST_DAO.research());
        // Shield after the first two Adepts (or by 2:00), so the Adepts are not delayed and the
        // Shields come online about when the four-Adept timing starts.
        let adepts = census.count(FIRST_DAO.adept()) + census.training(FIRST_DAO.adept());
        let shield_due =
            first_paid && (adepts >= SHIELD_AFTER_ADEPTS || census.seconds() >= SHIELD_BY_SECONDS);
        let war_due = census.tank_seen_tick.is_some() || census.seconds() >= WAR_DAO_BY_SECONDS;
        let war_done = census.has_dao(AiDao::War);
        let wanted: [(bool, EntityKind, UpgradeKind, bool); 5] = [
            (
                census.daos_done.is_empty() && census.daos_researching.is_empty(),
                PAVILION,
                FIRST_DAO.research(),
                true,
            ),
            (shield_due, LIBRARY, UpgradeKind::TechniqueShield, true),
            (
                census.has_dao(FIRST_DAO) && war_due,
                PAVILION,
                AiDao::War.research(),
                true,
            ),
            (war_done, LIBRARY, UpgradeKind::TechniqueThrowSword, false),
            (war_done, LIBRARY, UpgradeKind::TechniqueCharge, false),
        ];
        let mut busy = std::collections::BTreeSet::new();
        for (due, at, upgrade, must) in wanted {
            if !due || census.has_or_researching(upgrade) {
                continue;
            }
            let Some(building) = frame
                .owned()
                .iter()
                .find(|e| e.kind == at && idle(e) && !busy.contains(&e.id))
            else {
                continue;
            };
            let cost = actions.research_cost(upgrade);
            let budget = actions.remaining_budget();
            // The War techniques never spend a Nexus save: they wait until the bank covers both.
            let (keep_steel, keep_oil) =
                if !must && matches!(self.saving, Some(Saving::Nexus | Saving::NexusWalk)) {
                    rts_rules::economy::cost(super::NEXUS)
                } else {
                    (0, 0)
                };
            if budget.steel < cost.steel + keep_steel || budget.oil < cost.oil + keep_oil {
                if must {
                    return Some(Saving::Research(upgrade));
                }
                continue;
            }
            if actions.research(&[building.id], upgrade).is_ok() {
                busy.insert(building.id);
            }
        }
        None
    }

    /// Portal production: Novices in the opening, then Adepts on repeat by role.
    pub(super) fn portals(&mut self, frame: &AiFrame, census: &Census, actions: &mut AiActions) {
        let mut portals: Vec<&AiEntity> = frame
            .owned()
            .iter()
            .filter(|e| e.kind == PORTAL && e.completion == AiCompletion::Complete)
            .collect();
        portals.sort_by_key(|e| e.id);
        let rally = crate::jeffs_cult::army::staging(frame, census);
        for portal in &portals {
            if self
                .rallies
                .get(&portal.id)
                .is_none_or(|p| dist(*p, rally) > 3.0 * census.tile)
                && actions
                    .set_rally(portal.id, rally.0, rally.1, RallyKind::AttackMove, false)
                    .is_ok()
            {
                self.rallies.insert(portal.id, rally);
            }
        }
        if census.daos_done.is_empty() {
            let novices = census.count(NOVICE) + census.training(NOVICE);
            if novices < OPENING_NOVICES {
                if let Some(portal) = portals.iter().find(|p| idle(p)) {
                    let _ = actions.train(&[portal.id], NOVICE);
                }
            }
            return;
        }
        // Saving stops the last Portals; the roles are shared out over the ones still running, so
        // a save never starves the War share.
        let active = portals.len() - self.paused_portals(frame, census, portals.len());
        let war_portals = self.war_portals(census, active);
        for (index, portal) in portals.iter().enumerate() {
            let wanted = if index >= active {
                None
            } else if index >= active - war_portals {
                Some(EntityKind::WarAdept)
            } else {
                Some(FIRST_DAO.adept())
            };
            let current = self.repeats.get(&portal.id).copied();
            if current == wanted {
                continue;
            }
            if let Some(old) = current {
                if actions
                    .set_production_repeat(&[portal.id], old, false)
                    .is_err()
                {
                    continue;
                }
                self.repeats.remove(&portal.id);
            }
            if let Some(new) = wanted {
                if actions
                    .set_production_repeat(&[portal.id], new, true)
                    .is_ok()
                {
                    self.repeats.insert(portal.id, new);
                }
            }
        }
        self.repeats
            .retain(|id, _| portals.iter().any(|p| p.id == *id));
    }

    /// How many of the running Adept Portals make War Adepts: the share times the Portals,
    /// nudged by one when the army is more than 10 points off the share. The nudge is re-decided
    /// every 10 s.
    fn war_portals(&mut self, census: &Census, portals: usize) -> usize {
        let share = war_share(census);
        let due = self
            .war_nudge
            .is_none_or(|(_, since)| census.tick.saturating_sub(since) >= ROLE_PERIOD_TICKS);
        if due {
            let war = census.count(EntityKind::WarAdept) + census.training(EntityKind::WarAdept);
            let magic =
                census.count(EntityKind::MagicAdept) + census.training(EntityKind::MagicAdept);
            let have = war as f32 / (war + magic).max(1) as f32;
            let nudge = if share <= 0.0 {
                0
            } else if have < share - 0.1 {
                1
            } else if have > share + 0.1 {
                -1
            } else {
                0
            };
            self.war_nudge = Some((nudge, census.tick));
        }
        let nudge = self.war_nudge.map_or(0, |(n, _)| n);
        let base = (portals as f32 * share).round() as i64;
        (base + nudge).clamp(0, portals as i64) as usize
    }
}

/// The War Adept share: none before the Dao of War, then 0.2 + 0.12 a Tank seen in the last
/// minute, between 35% and 70% (35% with no Tanks seen).
fn war_share(census: &Census) -> f32 {
    if !census.has_dao(AiDao::War) {
        return 0.0;
    }
    (0.2 + 0.12 * census.enemy.tanks as f32).clamp(WAR_FLOOR, 0.7)
}

/// Every Novice picks the Dao it will evolve into: the first Dao, or War once Tanks are out.
pub(super) fn choose_novice_daos(frame: &AiFrame, census: &Census, actions: &mut AiActions) {
    let wanted = if census.tank_seen_tick.is_some() {
        AiDao::War
    } else {
        FIRST_DAO
    };
    let novices = frame
        .owned()
        .iter()
        .filter(|e| e.kind == NOVICE && e.health.current > 0)
        .filter(|e| e.cultivator.is_some_and(|c| c.chosen_dao != Some(wanted)))
        .map(|e| e.id);
    if let Ok(group) = UnitGroup::new(novices) {
        let _ = actions.cast_self(&group, wanted.evolve_ability(), false);
    }
}

impl Builder {
    /// Spare Oil buys Shop items for the strongest Adepts: Masters first, then by fighting value.
    /// One item a decision, never one the Adept already carries or has in flight.
    pub(super) fn shop(&mut self, frame: &AiFrame, census: &Census, actions: &mut AiActions) {
        self.bought
            .retain(|_, at| census.tick.saturating_sub(*at) < DELIVERY_TICKS);
        let Some(shop) = frame
            .owned()
            .iter()
            .find(|e| e.kind == SHOP && e.completion == AiCompletion::Complete)
        else {
            return;
        };
        // Items need only Oil: buy them while saving for a Nexus too, above the Nexus's Oil.
        let reserve = match self.saving {
            Some(Saving::Research(_)) => return,
            Some(_) => SHOP_SPARE_OIL + rts_rules::economy::cost(super::NEXUS).1,
            None => SHOP_SPARE_OIL,
        };
        if actions.remaining_budget().oil < reserve {
            return;
        }
        let mut adepts: Vec<&AiEntity> = frame
            .owned()
            .iter()
            .filter(|e| {
                matches!(
                    e.kind,
                    EntityKind::MagicAdept | EntityKind::WarAdept | EntityKind::WindAdept
                ) && e.health.current > 0
            })
            .collect();
        adepts.sort_by(|a, b| {
            let master = |e: &AiEntity| e.cultivator.is_some_and(|c| c.master);
            master(b)
                .cmp(&master(a))
                .then_with(|| crate::jeffs_cult::power(b).total_cmp(&crate::jeffs_cult::power(a)))
                .then_with(|| a.id.cmp(&b.id))
        });
        for item in SHOP_ITEMS {
            let Some(recipient) = adepts.iter().find(|e| {
                !e.carried_items().any(|carried| carried == item)
                    && !self.bought.contains_key(&(e.id, item))
            }) else {
                continue;
            };
            if actions.buy_item(&[shop.id], item, recipient.id).is_ok() {
                self.bought.insert((recipient.id, item), census.tick);
            }
            return;
        }
    }
}
