use std::collections::BTreeMap;

use super::*;
use crate::protocol::{
    ObserverAnalysisKindCount, ObserverAnalysisPayload, ObserverAnalysisPlayer,
    ObserverAnalysisProduction, ObserverAnalysisResourcesLost,
};

impl Game {
    /// Own lifetime collection excluding initial funds/refunds; invalid player ids return zero.
    pub fn lifetime_mined_for(
        &self,
        player_id: u32,
    ) -> crate::protocol::ObserverAnalysisResourceTotals {
        self.state
            .players
            .iter()
            .find(|p| p.id == player_id)
            .map(|p| crate::protocol::ObserverAnalysisResourceTotals {
                steel: p.score.resources_mined.steel,
                oil: p.score.resources_mined.oil,
            })
            .unwrap_or_default()
    }

    /// Own authoritative losses and witnessed enemy losses, keyed by owner then kind.
    /// Enemy counts share Death-event fog, smoke, concealment, and team visibility rules.
    /// Missing/invalid players receive an empty result. Counts persist across checkpoints.
    pub fn known_losses_for(&self, player_id: u32) -> BTreeMap<u32, BTreeMap<EntityKind, u32>> {
        let Some(player) = self
            .state
            .players
            .iter()
            .find(|player| player.id == player_id)
        else {
            return BTreeMap::new();
        };
        let mut losses = player.score.observed_losses.clone();
        losses.insert(
            player_id,
            player
                .score
                .units_lost_by_kind
                .iter()
                .chain(&player.score.buildings_lost_by_kind)
                .map(|(&kind, &count)| (kind, count))
                .collect(),
        );
        losses
    }

    /// Authoritative analysis state for observer overlays.
    ///
    /// This is rebuilt from the current simulation state instead of stored in replay keyframes, so
    /// seek restore + fast-forward produces the same payload as normal playback at the target tick.
    pub fn observer_analysis(&self) -> ObserverAnalysisPayload {
        ObserverAnalysisPayload {
            tick: self.tick_count(),
            map_analysis: None,
            players: self
                .state
                .players
                .iter()
                .map(|player| ObserverAnalysisPlayer {
                    id: player.id,
                    units: self.current_unit_inventory(player.id),
                    production: self.current_production(player.id),
                    upgrades: player
                        .upgrades
                        .iter()
                        .map(|upgrade| upgrade.to_protocol_str().to_string())
                        .collect(),
                    units_lost: loss_rows(&player.score.units_lost_by_kind),
                    buildings_lost: loss_rows(&player.score.buildings_lost_by_kind),
                    resources_lost: resources_lost(
                        &player.score.units_lost_by_kind,
                        &player.score.buildings_lost_by_kind,
                    ),
                    resources: player.observer_analysis_resources(self.tick_count()),
                    ai_diagnostics: None,
                })
                .collect(),
        }
    }

    fn current_unit_inventory(&self, player_id: u32) -> Vec<ObserverAnalysisKindCount> {
        let mut counts = BTreeMap::new();
        for entity in self.state.entities.iter() {
            if entity.owner == player_id && entity.kind.is_unit() && entity.hp > 0 {
                *counts.entry(entity.kind).or_insert(0) += 1;
            }
        }
        kind_count_rows(&counts)
    }

    fn current_production(&self, player_id: u32) -> Vec<ObserverAnalysisProduction> {
        let mut rows = Vec::new();
        for entity in self.state.entities.iter() {
            if entity.owner != player_id || !entity.kind.is_building() || entity.hp == 0 {
                continue;
            }
            if let Some(progress) = entity.build_progress_fraction() {
                let kind = crate::protocol::kind_to_wire(entity.kind).to_string();
                rows.push(ObserverAnalysisProduction {
                    building_id: entity.id,
                    building_kind: kind.clone(),
                    item_kind: kind,
                    item_type: "building".to_string(),
                    progress,
                    queue_depth: 0,
                });
            }
            if let Some(item) = entity.prod_queue().first() {
                rows.push(ObserverAnalysisProduction {
                    building_id: entity.id,
                    building_kind: crate::protocol::kind_to_wire(entity.kind).to_string(),
                    item_kind: crate::protocol::kind_to_wire(item.unit).to_string(),
                    item_type: "unit".to_string(),
                    progress: progress_fraction(item.progress, item.total),
                    queue_depth: entity.prod_queue().len() as u32,
                });
                continue;
            }
            if let Some(item) = entity.research_queue().first() {
                rows.push(ObserverAnalysisProduction {
                    building_id: entity.id,
                    building_kind: crate::protocol::kind_to_wire(entity.kind).to_string(),
                    item_kind: item.upgrade.to_protocol_str().to_string(),
                    item_type: "upgrade".to_string(),
                    progress: progress_fraction(item.progress, item.total),
                    queue_depth: entity.research_queue().len() as u32,
                });
            }
        }
        rows.sort_by_key(|row| row.building_id);
        rows
    }
}

// Loss history stores counts by kind, not whether an extractor was paid for.
// Keep Pump Jacks visible without assigning automatic construction a resource loss.
fn loss_cost(kind: EntityKind) -> (u32, u32) {
    if kind == EntityKind::PumpJack {
        (0, 0)
    } else {
        economy_rules::cost(kind)
    }
}

fn loss_rows(counts: &BTreeMap<EntityKind, u32>) -> Vec<ObserverAnalysisKindCount> {
    kind_count_rows_with_cost(counts, loss_cost)
}

fn kind_count_rows(counts: &BTreeMap<EntityKind, u32>) -> Vec<ObserverAnalysisKindCount> {
    kind_count_rows_with_cost(counts, economy_rules::cost)
}

fn kind_count_rows_with_cost(
    counts: &BTreeMap<EntityKind, u32>,
    cost: impl Fn(EntityKind) -> (u32, u32),
) -> Vec<ObserverAnalysisKindCount> {
    counts
        .iter()
        .filter_map(|(&kind, &count)| {
            if count == 0 {
                return None;
            }
            let (steel, oil) = cost(kind);
            Some(ObserverAnalysisKindCount {
                kind: crate::protocol::kind_to_wire(kind).to_string(),
                count,
                steel_value: steel.saturating_mul(count),
                oil_value: oil.saturating_mul(count),
            })
        })
        .collect()
}

fn resources_lost(
    unit_counts: &BTreeMap<EntityKind, u32>,
    building_counts: &BTreeMap<EntityKind, u32>,
) -> ObserverAnalysisResourcesLost {
    let mut total_steel = 0u32;
    let mut total_oil = 0u32;
    for (&kind, &count) in unit_counts.iter().chain(building_counts) {
        let (steel, oil) = loss_cost(kind);
        total_steel = total_steel.saturating_add(steel.saturating_mul(count));
        total_oil = total_oil.saturating_add(oil.saturating_mul(count));
    }
    ObserverAnalysisResourcesLost {
        steel: total_steel,
        oil: total_oil,
    }
}

fn progress_fraction(progress: u32, total: u32) -> f32 {
    if total == 0 {
        1.0
    } else {
        (progress as f32 / total as f32).clamp(0.0, 1.0)
    }
}

#[cfg(test)]
mod lifetime_tests;
