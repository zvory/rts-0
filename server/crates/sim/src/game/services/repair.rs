//! Worker building and vehicle repair. Prepaid fractional costs live on repair targets, so repeated damage,
//! replacement orders, and additional workers cannot reset billing or multiply rounding overhead.
use super::{dist2, interact_range_for_kind};
use crate::config;
use crate::game::entity::{Entity, EntityKind, EntityStore, Order};
use crate::game::PlayerState;
use crate::rules::economy::ResourceCost;

const AUTO_RADIUS: f32 = 6.0 * config::TILE_SIZE as f32;

fn can_repair(worker: &Entity) -> bool {
    worker.kind == EntityKind::Worker && worker.hp > 0
}

// Run after queued orders promote. Use the normal coordinator for footprint routing and moving targets.
pub(in crate::game) fn acquire_repairs(
    entities: &mut EntityStore,
    spatial: &super::spatial::SpatialIndex,
    coordinator: &mut super::move_coordinator::MoveCoordinator<'_>,
) {
    let jobs: Vec<_> = entities
        .iter()
        .filter(|w| {
            w.auto_repair
                && can_repair(w)
                && matches!(w.order(), Order::Idle)
                && w.queued_orders().is_empty()
        })
        .filter_map(|w| {
            let (x, y) = (w.pos_x(), w.pos_y());
            let (_, target) = spatial
                .ids_in_circle_bbox(x, y, AUTO_RADIUS)
                .filter_map(|id| entities.get(id))
                .filter(|t| t.can_be_repaired_by(w.owner))
                .map(|t| (dist2(x, y, t.pos_x(), t.pos_y()), t.id))
                .filter(|(d, _)| *d <= AUTO_RADIUS * AUTO_RADIUS)
                .min_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)))?;
            Some((w.id, target))
        })
        .collect();
    for (id, target) in jobs {
        if coordinator.order_repair(entities, id, target) {
            if let Some(m) = entities.get_mut(id).and_then(|w| w.movement.as_mut()) {
                if let Order::Repair(order) = &mut m.order {
                    order.automatic = true;
                }
            }
        }
    }
}

pub(in crate::game) fn repair_system(entities: &mut EntityStore, players: &mut [PlayerState]) {
    let mut workers: Vec<_> = entities
        .iter()
        .filter_map(|w| match w.order() {
            Order::Repair(order) if w.hp > 0 => {
                Some((w.id, w.owner, order.intent.target, order.automatic))
            }
            _ => None,
        })
        .collect();
    workers.sort_unstable_by_key(|worker| worker.0);
    for &(id, owner, target, automatic) in &workers {
        let valid = entities.get(id).is_some_and(can_repair)
            && matches!(entities.get(target), Some(t) if t.can_be_repaired_by(owner));
        if !valid {
            if let Some(w) = entities.get_mut(id) {
                w.clear_active_order();
            }
            continue;
        }
        let in_range = match (entities.get(id), entities.get(target)) {
            (Some(w), Some(t)) => {
                let range = interact_range_for_kind(t.kind);
                let distance = dist2(w.pos_x(), w.pos_y(), t.pos_x(), t.pos_y());
                if automatic && distance > AUTO_RADIUS * AUTO_RADIUS {
                    if let Some(w) = entities.get_mut(id) {
                        w.clear_active_order();
                    }
                    continue;
                }
                distance <= range * range
            }
            _ => false,
        };
        let Some(w) = entities.get_mut(id) else {
            continue;
        };
        if !in_range {
            if let Some(m) = w.movement.as_mut() {
                if let Order::Repair(order) = &mut m.order {
                    order.ticks = 0;
                }
            }
            continue;
        }
        w.clear_path();
        let Some(m) = w.movement.as_mut() else {
            continue;
        };
        let Order::Repair(order) = &mut m.order else {
            continue;
        };
        let interval = config::TICK_HZ / config::REPAIR_HP_PER_SECOND;
        order.ticks = order.ticks.saturating_add(1).min(interval);
        if order.ticks < interval {
            continue;
        }
        let Some(t) = entities.get(target) else {
            continue;
        };
        let base = crate::rules::economy::resource_cost(t.kind);
        let credit = t.repair_credit.unwrap_or_default();
        let (steel, steel_credit) = hp_cost(base.steel, credit[0], t.max_hp);
        let (oil, oil_credit) = hp_cost(base.oil, credit[1], t.max_hp);
        let cost = ResourceCost::new(steel, oil);
        let Some(player) = players.iter_mut().find(|p| p.id == owner) else {
            continue;
        };
        if !player.spend_cost(cost) {
            continue;
        }
        if let Some(t) = entities.get_mut(target) {
            t.restore_hp(1);
            t.repair_credit = Some([steel_credit, oil_credit]);
        }
        if let Some(w) = entities.get_mut(id) {
            if let Some(m) = w.movement.as_mut() {
                if let Order::Repair(order) = &mut m.order {
                    order.ticks = 0;
                }
            }
        }
    }
    // Release every repairer together when the final worker finishes the target, so queued
    // orders can promote on the next tick regardless of worker iteration order.
    for (id, _, target, _) in workers {
        if entities.get(target).is_none_or(|t| t.hp >= t.max_hp) {
            if let Some(w) = entities.get_mut(id) {
                w.clear_active_order();
            }
        }
    }
}

fn hp_cost(price: u32, credit: u64, max_hp: u32) -> (u32, u64) {
    let denominator = u64::from(max_hp.max(1)) * u64::from(config::REPAIR_COST_DIVISOR);
    let needed = u64::from(price).saturating_sub(credit);
    let charge = needed.div_ceil(denominator);
    (
        charge as u32,
        credit
            .saturating_add(charge * denominator)
            .saturating_sub(u64::from(price)),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn repair_billing_preserves_fractional_credit_across_repeated_small_repairs() {
        for (price, max_hp) in [(150, 600), (100, 500), (0, 500), (145, 800)] {
            let (mut credit, mut total) = (0, 0);
            for _ in 0..max_hp {
                let (charge, next) = hp_cost(price, credit, max_hp);
                total += charge;
                credit = next;
            }
            assert_eq!(total, price.div_ceil(config::REPAIR_COST_DIVISOR));
            assert!(credit < u64::from(max_hp) * u64::from(config::REPAIR_COST_DIVISOR));
        }
    }
}
