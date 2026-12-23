//! Portal repeat production, techniques and Shop purchases.
use rts_sim::game::entity::RallyKind;

use rts_rules::faction::AbilityKind;

use super::{idle, Builder, Saving, LIBRARY, PORTAL, SHOP};
use crate::jeffs_cult::{dist, Census, NOVICE};
use crate::sdk::{AiActions, AiCompletion, AiEntity, AiFrame, EntityKind, UpgradeKind};

/// Buy Shop items only with this much Oil spare, and only these, in order: Vitality (+150 HP)
/// and Armor (+50% armor against fire without armor penetration).
const SHOP_SPARE_OIL: u32 = 300;
const SHOP_ITEMS: [AbilityKind; 2] = [AbilityKind::VitalityTreasure, AbilityKind::ArmorTreasure];
/// A bought item is in flight this long before the frame lists it.
const DELIVERY_TICKS: u32 = rts_rules::balance::TICK_HZ * 20;

impl Builder {
    pub(super) fn research(
        &mut self,
        frame: &AiFrame,
        census: &Census,
        actions: &mut AiActions,
    ) -> Option<Saving> {
        let wanted = [
            (
                census.count(EntityKind::MagicAdept) > 0,
                LIBRARY,
                UpgradeKind::TechniqueShield,
                true,
            ),
            (
                census.count(EntityKind::WarAdept) > 0,
                LIBRARY,
                UpgradeKind::TechniqueThrowSword,
                false,
            ),
            (true, LIBRARY, UpgradeKind::TechniqueCharge, false),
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
        let active = portals.len() - self.paused_portals(frame, census, portals.len());
        for (index, portal) in portals.iter().enumerate() {
            let wanted = (index < active).then_some(NOVICE);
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
