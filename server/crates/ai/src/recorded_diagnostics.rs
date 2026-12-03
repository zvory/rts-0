//! Replay-only, bounded actor-authored decisions. Independent of free-form decision traces.
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordedRuleState {
    pub tick: u32,
    pub player_id: u32,
    pub active_nodes: Vec<String>,
    pub phase: String,
    pub expansion_paused: bool,
    pub tanks: usize,
    pub held_infantry: usize,
    pub staged_infantry: usize,
    pub strength_ready: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RecordedRuleTimeline<'a> {
    pub schema_version: u32,
    pub replay_artifact: &'a str,
    pub seed: u32,
    pub final_tick: u32,
    pub profiles: Vec<serde_json::Value>,
    pub timeline: &'a [RecordedRuleState],
}

pub(crate) fn eco_profile(player_id: u32) -> Result<serde_json::Value, String> {
    let nodes: serde_json::Value = serde_json::from_str(include_str!("eco/diagnostics_tree.json"))
        .map_err(|error| error.to_string())?;
    Ok(serde_json::json!({
        "playerId": player_id, "profileId": "eco_ai",
        "sections": [{"kind": "rule-tree", "title": "Army control · defense", "nodes": nodes}]
    }))
}
