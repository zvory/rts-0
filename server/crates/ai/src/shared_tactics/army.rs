//! Common army movement boundary for built-in strategies.
//!
//! A profile owns one implementation containing its persistent combat policy and executors.
//! The economic host supplies the current fog-filtered frame and a profile-specific mission;
//! the controller emits orders into the host's existing action budget. Do not create a second
//! action sink or replay a buffered batch: command ordering and budget failures affect memory.
//!
//! This seam centralizes movement ownership without prescribing engagement rules. Existing
//! policies (including per-unit readiness and Tank rally persistence) intentionally remain
//! inside their controllers until changed explicitly. A later shared engagement decision belongs
//! above the infantry/Tank executors here, rather than in another competing host overlay.
use crate::sdk::{AiActions, AiFrame};

pub(crate) trait ArmyController<Mission> {
    /// Advance this army's memory and issue its orders once per strategy decision, using only
    /// observed state. Setup may reserve posts or compute a producer rally without issuing
    /// combat-unit orders; movement itself enters through this method.
    fn command_army(&mut self, frame: &AiFrame, mission: Mission, actions: &mut AiActions);
}
