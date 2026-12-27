//! How the assembled push's formation is sent: Jeff's AI V1.1's gather-then-push split
//! (`gpush`) and the formation orders that leave out units still walking to their slots.

use super::*;

/// `gpush` (Jeff's AI V1.1, testing, off): a marching push with enemy units in sight within
/// `gtiles` of its Tanks or Riflemen sends those Riflemen (`gnear` applies) one attack-move to the
/// centre of the enemies instead of one slot order each; its Tanks keep their slots. Returns the
/// formation left to send. On the fair Eco sample at 33 commands in 10 s, capped Jeff had 9.4
/// Riflemen within 15 tiles of the enemy when a push fell back against uncapped's 12.0, and a
/// marching push Rifleman got an order every 8.3 s against 1.3 s.
pub(super) fn gpush_split(
    actions: &mut AiActionContext<'_>,
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    formation: &ContainmentFormation,
) -> ContainmentFormation {
    let mut rest = formation.clone();
    if !memory.profile_id().is_some_and(is_jeff_v1_1)
        || crate::ai_core::profiles::jeff_v1_1_param("gpush").unwrap_or(0.0) <= 0.0
    {
        return rest;
    }
    let Some(point) = gather_fight_point(observation, formation) else {
        return rest;
    };
    let gathered = take_gather_riflemen(observation, &mut rest, point);
    if !gathered.is_empty() {
        actions::attack_move_units(actions, gathered, point.0, point.1);
    }
    rest
}

/// Sends `formation`. Jeff's AI V1.1 (`marchkeep`, `jeff_v1_1::order_keep`) leaves out units still
/// walking to the slot they were last sent.
pub(super) fn send_formation(
    actions: &mut AiActionContext<'_>,
    observation: &AiObservation,
    memory: &mut AiDecisionMemory,
    formation: &ContainmentFormation,
    tanks_attack_move: bool,
) {
    let keep = jeff_v1_1::order_keep::march_on(memory);
    let yielded = jeff_v1_1::order_keep::home_held(memory);
    // `tpkeep`: Tanks the pace keeps stopped this decision are left standing.
    let paused = jeff_v1_1::tank_pause::holding(memory, observation.tick);
    if !keep && yielded.is_empty() && paused.is_empty() {
        issue_containment_formation(actions, observation, formation, tanks_attack_move);
        return;
    }
    let mut send = formation.clone();
    // `asmyield`: units home defense holds this decision are left to it.
    send.tanks
        .retain(|(id, _)| !yielded.contains(id) && !paused.contains(id));
    send.riflemen.retain(|(id, _)| !yielded.contains(id));
    if !keep {
        issue_containment_formation(actions, observation, &send, tanks_attack_move);
        return;
    }
    let walking = |(id, point): &(u32, (f32, f32))| {
        jeff_v1_1::order_keep::walking(observation, memory, *id, *point)
    };
    send.tanks.retain(|slot| !walking(slot));
    send.riflemen.retain(|slot| !walking(slot));
    issue_containment_formation(actions, observation, &send, tanks_attack_move);
    let sent: Vec<(u32, (f32, f32))> = send.tanks.iter().chain(&send.riflemen).copied().collect();
    jeff_v1_1::order_keep::note_march(observation, memory, sent);
}
