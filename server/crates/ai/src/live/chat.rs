//! Public named decisions, independent of gameplay commands and random streams.
use crate::sdk::AiChatTag;
use rts_sim::game::replay::ChatLogEntry;
use rts_sim::protocol::{ChatChannel, StartPayload};
use std::collections::{BTreeMap, BTreeSet};

const COOLDOWN: u32 = rts_rules::balance::TICK_HZ * 10;

#[derive(Default)]
pub(super) struct AiChat {
    last: BTreeMap<AiChatTag, u32>,
    pending: Vec<ChatLogEntry>,
}
impl AiChat {
    pub(super) fn record(
        &mut self,
        tick: u32,
        player: u32,
        start: &StartPayload,
        tags: BTreeSet<AiChatTag>,
    ) {
        let Some(sender) = start.players.iter().find(|p| p.id == player) else {
            return;
        };
        for tag in tags {
            if self
                .last
                .get(&tag)
                .is_some_and(|t| tick.saturating_sub(*t) < COOLDOWN)
            {
                continue;
            }
            // A host that does not consume chat cannot grow an unbounded controller queue.
            if self.pending.len() >= 32 {
                break;
            }
            self.last.insert(tag, tick);
            self.pending.push(ChatLogEntry {
                tick,
                sender_id: player,
                sender_name: sender.name.clone(),
                channel: ChatChannel::All,
                text: tag.text().to_string(),
            });
        }
    }
    pub(super) fn take(&mut self) -> Vec<ChatLogEntry> {
        std::mem::take(&mut self.pending)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::live::{AiAlivePolicy, AiController, CanonicalAiTickDriver};
    use crate::sdk::{AiActions, AiFrame, AiStrategy, UnitGroup};
    use rts_sim::game::Game;

    #[test]
    fn tags_are_named_deduplicated_cooled_down_and_bounded() {
        let start = crate::live::tests::cache_test_start_payload();
        let mut chat = AiChat::default();
        let tags = BTreeSet::from([AiChatTag::Counterattacking, AiChatTag::InsufficientForces]);
        chat.record(10, 1, &start, tags.clone());
        let rows = chat.take();
        assert_eq!(rows.len(), 2);
        assert!(rows
            .iter()
            .all(|r| r.sender_id == 1 && r.sender_name == "P1" && r.channel == ChatChannel::All));
        chat.record(11, 1, &start, tags.clone());
        assert!(chat.take().is_empty());
        chat.record(10 + COOLDOWN, 1, &start, tags.clone());
        assert_eq!(chat.take().len(), 2);
        for n in 2..100 {
            chat.record(n * COOLDOWN, 1, &start, tags.clone());
        }
        assert_eq!(chat.take().len(), 32);
        assert_eq!(AiChatTag::AttackThreshold.text(), "15% attack triggered");
        assert_ne!(
            AiChatTag::AttackThreshold.text(),
            AiChatTag::Attacking.text()
        );
    }

    struct TaggedHold(bool);
    impl AiStrategy for TaggedHold {
        fn step(&mut self, frame: &AiFrame, actions: &mut AiActions) {
            let Some(unit) = frame.owned().iter().find(|u| u.kind.is_unit()) else {
                return;
            };
            let group = UnitGroup::new([unit.id]).unwrap();
            if self.0 {
                for _ in 0..50 {
                    actions.announce(AiChatTag::Counterattacking);
                }
            }
            actions.hold_position(&group, false).unwrap();
        }
    }
    #[test]
    fn announcements_do_not_perturb_command_output_or_simulation() {
        let players = crate::live::tests::driver_test_players();
        let mut silent = Game::new_without_ai_controllers(&players, 17);
        let mut tagged = Game::new_without_ai_controllers(&players, 17);
        let mut a = vec![AiController::with_strategy(1, Box::new(TaggedHold(false)))];
        let mut b = vec![AiController::with_strategy(1, Box::new(TaggedHold(true)))];
        let mut rows = Vec::new();
        for _ in 0..20 {
            CanonicalAiTickDriver::run(&mut silent, &mut a, AiAlivePolicy::Normal);
            CanonicalAiTickDriver::run(&mut tagged, &mut b, AiAlivePolicy::Normal);
            rows.extend(b[0].take_chat_messages());
            assert_eq!(silent.command_log(), tagged.command_log());
            assert_eq!(silent.tick(), tagged.tick());
            assert_eq!(silent.snapshot_full_for(1), tagged.snapshot_full_for(1));
        }
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].sender_name, "AI One");
    }
}
