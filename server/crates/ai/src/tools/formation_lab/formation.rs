//! The one interface a Tank line-formation algorithm implements.
//!
//! The lab creates a fresh algorithm instance for every leg of the course, so per-leg state can
//! live in plain fields without reset logic. Algorithms may use only the public SDK: `AiFrame`,
//! `AiActions` (including `point_tanks`) and `WorldQueries` (including `ground_route` and
//! `ground_reachability`).
//!
//! Conventions:
//! - Points are world pixels. `goal` is where the formation should end up; `enemy` is the point
//!   the Tanks should face (a marker on travel legs, the enemy Tank group's center on the fight).
//! - `AiEntity::facing` is the hull heading in radians, `atan2(dy, dx)` with y growing down.
//! - `point_tanks(group, x, y)` gives every Tank in the group ONE shared heading: from the
//!   group's centroid toward (x, y). Issue it per Tank for individually aimed hulls.
//! - The lab measures alignment and line depth when `phase()` first contains "advancing", so
//!   label the launch phase with that word.

use crate::sdk::{AiActions, AiFrame};

pub trait Formation: Send {
    fn name(&self) -> &'static str;
    /// Called each AI decision (every nine ticks). `tanks` are the candidate's living Tanks.
    /// Return true when the leg is finished (arrived / fight over).
    fn step(
        &mut self,
        frame: &AiFrame,
        actions: &mut AiActions,
        tanks: &[u32],
        goal: (f32, f32),
        enemy: (f32, f32),
    ) -> bool;
    /// One short human-readable phase label for the video ("moving to line", "pointing",
    /// "advancing").
    fn phase(&self) -> String;
}
