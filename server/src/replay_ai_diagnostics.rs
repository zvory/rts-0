//! Local, opt-in diagnostics for completed saved replays only. No live game data.
use axum::extract::Query;
use axum::http::{header, StatusCode};
use axum::response::{IntoResponse, Response};
use std::collections::HashMap;

pub fn routes<S: Clone + Send + Sync + 'static>() -> axum::Router<S> {
    axum::Router::new().route("/dev/replay-ai-diagnostics", axum::routing::get(handler))
}

async fn handler(Query(params): Query<HashMap<String, String>>) -> Response {
    if std::env::var("RTS_REPLAY_AI_DIAGNOSTICS").as_deref() != Ok("1") {
        return StatusCode::NOT_FOUND.into_response();
    }
    let Some(name) = params.get("replay").filter(|name| {
        !name.is_empty()
            && name.len() <= 128
            && name
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
    }) else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    // The saved replay is the source of truth; a sidecar cannot create a live observer feed.
    let artifact = match crate::lobby::load_saved_replay_artifact(name) {
        Ok(artifact) => artifact,
        Err(_) => return StatusCode::NOT_FOUND.into_response(),
    };
    let root = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target");
    for directory in ["selfplay-artifacts", "selfplay-failures"] {
        let path = root.join(directory).join(name).join("ai-diagnostics.json");
        let Ok(metadata) = tokio::fs::metadata(&path).await else {
            continue;
        };
        if metadata.len() > 16 * 1024 * 1024 {
            return StatusCode::PAYLOAD_TOO_LARGE.into_response();
        }
        let Ok(bytes) = tokio::fs::read(&path).await else {
            continue;
        };
        if bytes.len() > 16 * 1024 * 1024 {
            return StatusCode::PAYLOAD_TOO_LARGE.into_response();
        }
        let Ok(value) = serde_json::from_slice::<serde_json::Value>(&bytes) else {
            return StatusCode::UNPROCESSABLE_ENTITY.into_response();
        };
        if value["schemaVersion"] != 1
            || value["replayArtifact"] != name.as_str()
            || value["seed"] != artifact.seed
            || value["finalTick"] != artifact.duration_ticks
        {
            return StatusCode::CONFLICT.into_response();
        }
        return (
            [
                (header::CONTENT_TYPE, "application/json"),
                (header::CACHE_CONTROL, "no-store"),
            ],
            bytes,
        )
            .into_response();
    }
    StatusCode::NOT_FOUND.into_response()
}
