//! What Jeffs Cult remembers about the enemy army: every armed enemy unit seen in the last minute.
//!
//! The mid game turns on two numbers from this: how many Tanks the enemy has (the War Adept share)
//! and how strong its army is (whether to attack). Units leave the memory a minute after they were
//! last seen, so the numbers lag deaths by up to that long.
use std::collections::BTreeMap;

use super::{armed_enemy, power};
use crate::sdk::{AiFrame, EntityKind};

const FORGET_TICKS: u32 = rts_rules::balance::TICK_HZ * 60;

#[derive(Default)]
pub(super) struct Intel {
    /// Enemy unit id -> kind, fighting value and the tick it was last seen.
    seen: BTreeMap<u32, (EntityKind, f32, u32)>,
}

/// The enemy army as remembered this decision.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) struct EnemyArmy {
    pub tanks: usize,
    pub power: f32,
}

impl Intel {
    pub(super) fn update(&mut self, frame: &AiFrame) -> EnemyArmy {
        let tick = frame.tick();
        for e in frame.visible_enemies().iter().filter(|e| armed_enemy(e)) {
            self.seen.insert(e.id, (e.kind, power(e), tick));
        }
        self.seen
            .retain(|_, (_, _, at)| tick.saturating_sub(*at) < FORGET_TICKS);
        EnemyArmy {
            tanks: self
                .seen
                .values()
                .filter(|(kind, _, _)| *kind == EntityKind::Tank)
                .count(),
            power: self.seen.values().map(|(_, p, _)| p).sum(),
        }
    }
}
