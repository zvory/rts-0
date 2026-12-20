use super::*;

impl PlayerState {
    pub(crate) fn record_entity_created(&mut self, kind: EntityKind) {
        let value = entity_score_value(kind);
        if kind.is_unit() {
            self.score.unit_score = self.score.unit_score.saturating_add(value);
        } else if kind.is_building() {
            self.score.structure_score = self.score.structure_score.saturating_add(value);
        }
    }

    pub(crate) fn record_construction_cancelled(&mut self, kind: EntityKind) {
        if kind.is_building() {
            self.score.structure_score = self
                .score
                .structure_score
                .saturating_sub(entity_score_value(kind));
        }
    }

    pub(crate) fn record_entity_lost(&mut self, kind: EntityKind) {
        if kind.is_unit() {
            self.score.units_lost = self.score.units_lost.saturating_add(1);
            let count = self.score.units_lost_by_kind.entry(kind).or_insert(0);
            *count = count.saturating_add(1);
        } else if kind.is_building() {
            self.score.buildings_lost = self.score.buildings_lost.saturating_add(1);
            let count = self.score.buildings_lost_by_kind.entry(kind).or_insert(0);
            *count = count.saturating_add(1);
        }
    }

    pub(crate) fn record_entity_killed(&mut self, kind: EntityKind) {
        if kind.is_unit() {
            self.score.units_killed = self.score.units_killed.saturating_add(1);
        } else if kind.is_building() {
            self.score.buildings_killed = self.score.buildings_killed.saturating_add(1);
        }
    }
}

pub(super) fn entity_score_value(kind: EntityKind) -> u32 {
    // Keep kind-based scoring on the existing depot valuation for Steel Mines.
    let cost = economy_rules::production_resource_cost(kind);
    cost.steel.saturating_add(cost.oil)
}

impl Game {
    pub fn scores(&self) -> Vec<PlayerScore> {
        let duration_ticks = self.state.tick;
        self.state
            .players
            .iter()
            .map(|p| PlayerScore {
                id: p.id,
                team_id: p.team_id,
                name: p.name.clone(),
                color: p.color.clone(),
                apm: apm::average_after_opening(
                    self.state
                        .command_log
                        .iter()
                        .filter(|entry| entry.player_id == p.id)
                        .map(|entry| entry.tick),
                    duration_ticks,
                ),
                unit_score: p.score.unit_score,
                structure_score: p.score.structure_score,
                units_killed: p.score.units_killed,
                units_lost: p.score.units_lost,
                buildings_killed: p.score.buildings_killed,
                buildings_lost: p.score.buildings_lost,
            })
            .collect()
    }
}
