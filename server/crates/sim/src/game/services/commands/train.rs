use super::{faction_id_for, notice};
use crate::config;
use crate::game::entity::{EntityKind, EntityStore, ProdItem};
use crate::game::services::world_query;
use crate::game::upgrade::{self, UpgradeKind};
use crate::game::PlayerState;
use crate::protocol::Event;
use crate::rules;
use std::collections::HashMap;

/// Queue a manually requested unit at a production building. The front item pays immediately when
/// possible; otherwise it remains visibly queued and waits for resources and supply. Items behind
/// existing production never prepay. Standing repeat production retains its separate policy and
/// only creates an item after it can pay in full.
pub(super) fn enqueue(
    entities: &mut EntityStore,
    players: &mut [PlayerState],
    player: u32,
    building: u32,
    unit: EntityKind,
    events: &mut HashMap<u32, Vec<Event>>,
) {
    if unit.is_resource_extractor() {
        return;
    }
    let faction_id = faction_id_for(
        players.iter().map(|p| (p.id, p.faction_id.as_str())),
        player,
    );
    let ok = matches!(entities.get(building), Some(b)
        if b.owner == player && b.is_building() && !b.under_construction()
        && rules::economy::trainable_units_for_faction(&faction_id, b.kind).contains(&unit));
    if !ok {
        notice(events, player, "Cannot train that here");
        return;
    }
    if unit == EntityKind::ObservationPost
        && entities.get(building).is_some_and(|b| {
            b.has_observation_post() || b.prod_queue().iter().any(|item| item.unit == unit)
        })
    {
        notice(
            events,
            player,
            "Observation Post already installed or queued",
        );
        return;
    }
    let owned_complete = world_query::completed_building_kinds(entities, player);
    if !rules::economy::train_requirement_met_with_at_gun_history(
        unit,
        &owned_complete,
        players
            .iter()
            .any(|p| p.id == player && p.upgrades.contains(&UpgradeKind::AntiTankGunUnlock)),
    ) {
        notice(events, player, "Requirement not met");
        return;
    }
    let build_ticks = match config::unit_stats(unit)
        .map(|stats| stats.build_ticks)
        .or_else(|| config::building_stats(unit).map(|stats| stats.build_ticks))
    {
        Some(build_ticks) => build_ticks,
        None => {
            notice(events, player, "Unknown production item");
            return;
        }
    };

    let ps = match players.iter_mut().find(|p| p.id == player) {
        Some(p) => p,
        None => return,
    };
    if upgrade::required_for_unit(unit).is_some_and(|upgrade| !ps.upgrades.contains(&upgrade)) {
        notice(events, player, "Upgrade required");
        return;
    }
    let cost = rules::economy::resource_cost(unit);
    let supply = rules::economy::supply_cost(unit);
    let queue_empty = entities
        .get(building)
        .is_some_and(|producer| producer.prod_queue().is_empty());
    let can_reserve_supply = ps.can_reserve_supply(supply);
    let mut paid = false;
    if queue_empty && !unit.is_resource_extractor() && can_reserve_supply && ps.spend_cost(cost) {
        if ps.reserve_supply(supply) {
            paid = true;
        } else {
            ps.refund_cost(cost);
        }
    }

    let queued = entities.get_mut(building).is_some_and(|b| {
        b.push_production(ProdItem {
            unit,
            progress: 0,
            total: build_ticks,
            paid,
        })
    });
    if !queued {
        if let Some(ps) = players.iter_mut().find(|p| p.id == player) {
            if paid {
                ps.refund_cost(cost);
                ps.release_supply(supply);
            }
        }
        notice(events, player, "Production queue full");
    }
}
