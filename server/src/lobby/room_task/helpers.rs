use std::time::Duration;

const AUTOMATED_MATCH_HISTORY_ROOM_PREFIXES: [&str; 4] =
    ["itest-", "ai-itest-", "client-smoke-", "reg-"];
pub(in crate::lobby) const MATCH_COUNTDOWN_WORDS: [&str; 3] = ["Drei!", "Zwei!", "Eins!"];
#[cfg(test)]
pub(super) const LAB_PLAYER_ONE_ID: u32 = 1;
#[cfg(test)]
pub(super) const LAB_PLAYER_TWO_ID: u32 = 2;
pub(in crate::lobby) const LIVE_PAUSE_LIMIT: u8 = 3;
pub(super) const DRAINING_NEW_MATCHES_DISABLED_MSG: &str =
    "Server is draining for deploy; new matches are disabled.";

pub(in crate::lobby) fn match_countdown_duration() -> Duration {
    #[cfg(test)]
    {
        Duration::from_millis(1)
    }
    #[cfg(not(test))]
    {
        Duration::from_secs(3)
    }
}

pub(super) fn server_build_sha() -> &'static str {
    crate::build_info::build_id()
}

pub(in crate::lobby) fn is_automated_match_history_room(room: &str) -> bool {
    AUTOMATED_MATCH_HISTORY_ROOM_PREFIXES
        .iter()
        .any(|prefix| room.starts_with(prefix))
}

pub(in crate::lobby) fn match_history_participants_are_automated(participants: &[String]) -> bool {
    let mut has_alpha = false;
    let mut has_bravo = false;
    for participant in participants {
        let name = participant.trim();
        if name.eq_ignore_ascii_case("smoke") {
            return true;
        }
        has_alpha |= name == "Alpha";
        has_bravo |= name == "Bravo";
    }
    has_alpha && has_bravo
}
