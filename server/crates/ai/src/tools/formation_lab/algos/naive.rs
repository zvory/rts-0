//! Baseline: one attack-move of every Tank straight to the goal. No line, no pointing.

use super::super::formation::Formation;
use crate::sdk::{AiActions, AiFrame, UnitGroup};

#[derive(Default)]
pub struct Naive {
    ordered: bool,
}

impl Formation for Naive {
    fn name(&self) -> &'static str {
        "naive"
    }

    fn step(
        &mut self,
        frame: &AiFrame,
        actions: &mut AiActions,
        tanks: &[u32],
        goal: (f32, f32),
        _enemy: (f32, f32),
    ) -> bool {
        if !self.ordered {
            if let Ok(group) = UnitGroup::new(tanks.iter().copied()) {
                self.ordered = actions.attack_move(&group, goal.0, goal.1, false).is_ok();
            }
            return false;
        }
        // Done once every Tank is within six tiles of the goal.
        let tile = frame.map().tile_size as f32;
        frame
            .owned()
            .iter()
            .filter(|e| tanks.contains(&e.id))
            .all(|e| {
                let (dx, dy) = (e.position.0 - goal.0, e.position.1 - goal.1);
                dx * dx + dy * dy < 36. * tile * tile
            })
    }

    fn phase(&self) -> String {
        "advancing".to_string()
    }
}
