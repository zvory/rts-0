use crate::config;
use crate::game::entity::{EntityKind, EntityStore};
use crate::game::teams::TeamRelations;

pub(super) struct PumpJackPayout {
    pub(super) owner: u32,
    pub(super) kind: EntityKind,
    pub(super) amount: u32,
}

pub(super) fn tick(entities: &mut EntityStore, teams: &TeamRelations) -> Vec<PumpJackPayout> {
    let pump_ids: Vec<u32> = entities
        .iter()
        .filter(|e| {
            e.kind.is_resource_extractor()
                && e.hp > 0
                && !e.under_construction()
                && e.resource_extractor.is_some()
        })
        .map(|e| e.id)
        .collect();
    if pump_ids.is_empty() {
        return Vec::new();
    }
    let sites = super::ExtractorSites::collect(entities);
    let mut payouts = Vec::new();

    for pump_id in pump_ids {
        let Some(owner) = entities.get(pump_id).map(|pump| pump.owner) else {
            continue;
        };
        let Some(node_id) = sites.resource_node(entities, pump_id) else {
            let _ = entities.remove(pump_id);
            continue;
        };
        if !sites.supported(entities, teams, owner, node_id) {
            if let Some(pump) = entities.get_mut(pump_id) {
                if let Some(extractor) = pump.resource_extractor.as_mut() {
                    // Integer fixed-point damage preserves the exact configured lifetime
                    // even for buildings with fewer HP than simulation ticks in that interval.
                    let numerator = u64::from(extractor.decay_remainder) + u64::from(pump.max_hp);
                    let duration = u64::from(config::EXTRACTOR_DECAY_TICKS);
                    let damage = (numerator / duration) as u32;
                    extractor.decay_remainder = (numerator % duration) as u32;
                    pump.apply_damage(damage, None);
                }
            }
            continue;
        }
        if let Some(extractor) = entities
            .get_mut(pump_id)
            .and_then(|pump| pump.resource_extractor.as_mut())
        {
            extractor.decay_remainder = 0;
        }

        let ready = match entities
            .get_mut(pump_id)
            .and_then(|pump| pump.resource_extractor.as_mut())
        {
            Some(extractor) => {
                extractor.progress = extractor.progress.saturating_add(1);
                extractor.progress >= config::HARVEST_TICKS
            }
            None => false,
        };
        if !ready {
            continue;
        }

        let Some((node_kind, taken, depleted)) = entities.get_mut(node_id).map(|node| {
            let amount = if node.kind == EntityKind::Oil {
                config::OIL_LOAD
            } else {
                config::STEEL_LOAD
            };
            let kind = node.kind;
            let taken = node.harvest_cycle(amount);
            (kind, taken, node.remaining().unwrap_or(0) == 0)
        }) else {
            let _ = entities.remove(pump_id);
            continue;
        };
        if let Some(extractor) = entities
            .get_mut(pump_id)
            .and_then(|pump| pump.resource_extractor.as_mut())
        {
            extractor.progress = 0;
        }
        if taken > 0 {
            payouts.push(PumpJackPayout {
                owner,
                kind: node_kind,
                amount: taken,
            });
        }
        // A Pump Jack is bound to the oil patch it just extracted from. Remove it in the same
        // tick as the final payout so it cannot retarget another patch in its footprint and both
        // the Pump Jack and depleted patch disappear from the following snapshot.
        if depleted {
            let _ = entities.remove(pump_id);
        }
    }

    payouts
}

#[cfg(test)]
mod tests;
