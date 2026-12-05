//! `GET /api/server-status`: a public build and occupancy summary. The desktop shell's release
//! channel picker fetches it cross-origin from the page bundled inside the app, so the response
//! allows any origin. It carries no credentials, names, or per-room data.

use std::sync::OnceLock;
use std::time::{SystemTime, UNIX_EPOCH};

use axum::extract::State;
use axum::http::header;
use axum::response::IntoResponse;
use axum::routing::get;
use axum::{Json, Router};
use rts_server::lobby::PlayerOccupancy;
use serde::Serialize;

use crate::AppState;

/// Deploy time in Unix seconds; `deploy.sh` passes it to the image as a Docker build arg.
const DEPLOYED_AT_ENV: &str = "RTS_DEPLOYED_AT_UNIX";

static STARTED_AT_UNIX_MS: OnceLock<u64> = OnceLock::new();
static DEPLOYED_AT_UNIX_MS: OnceLock<Option<u64>> = OnceLock::new();

/// Mount the status route. Called while the router is built, which also pins the process start
/// time reported by the endpoint.
pub fn routes() -> Router<AppState> {
    STARTED_AT_UNIX_MS.get_or_init(now_unix_ms);
    Router::new().route("/api/server-status", get(handler))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ServerStatus {
    version: String,
    /// When this build was deployed; `None` for local runs and for images built without the
    /// deploy timestamp.
    deployed_at_unix_ms: Option<u64>,
    started_at_unix_ms: u64,
    players: PlayerOccupancy,
}

async fn handler(State(state): State<AppState>) -> impl IntoResponse {
    let status = ServerStatus {
        version: state.version.clone(),
        deployed_at_unix_ms: *DEPLOYED_AT_UNIX_MS.get_or_init(|| {
            parse_deployed_at_unix_ms(std::env::var(DEPLOYED_AT_ENV).ok().as_deref())
        }),
        started_at_unix_ms: *STARTED_AT_UNIX_MS.get_or_init(now_unix_ms),
        players: state.lobby.player_occupancy().await,
    };
    (
        [
            (header::ACCESS_CONTROL_ALLOW_ORIGIN, "*"),
            (header::CACHE_CONTROL, "no-store"),
        ],
        Json(status),
    )
}

fn parse_deployed_at_unix_ms(raw: Option<&str>) -> Option<u64> {
    let seconds: u64 = raw?.trim().parse().ok()?;
    seconds.checked_mul(1_000).filter(|ms| *ms > 0)
}

fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| u64::try_from(elapsed.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deployed_at_reads_unix_seconds_and_ignores_missing_or_bad_values() {
        assert_eq!(
            parse_deployed_at_unix_ms(Some("1796482724")),
            Some(1_796_482_724_000)
        );
        assert_eq!(
            parse_deployed_at_unix_ms(Some(" 1796482724\n")),
            Some(1_796_482_724_000)
        );
        assert_eq!(parse_deployed_at_unix_ms(None), None);
        assert_eq!(parse_deployed_at_unix_ms(Some("")), None);
        assert_eq!(parse_deployed_at_unix_ms(Some("0")), None);
        assert_eq!(parse_deployed_at_unix_ms(Some("2026-12-05")), None);
        assert_eq!(parse_deployed_at_unix_ms(Some(&u64::MAX.to_string())), None);
    }

    #[test]
    fn status_serializes_with_camel_case_fields() {
        let status = ServerStatus {
            version: "3c9f7c44e1b8".to_string(),
            deployed_at_unix_ms: Some(1_796_482_724_000),
            started_at_unix_ms: 1_796_482_800_000,
            players: PlayerOccupancy {
                in_lobby: 2,
                in_game: 5,
            },
        };
        assert_eq!(
            serde_json::to_value(&status).unwrap(),
            serde_json::json!({
                "version": "3c9f7c44e1b8",
                "deployedAtUnixMs": 1_796_482_724_000_u64,
                "startedAtUnixMs": 1_796_482_800_000_u64,
                "players": { "inLobby": 2, "inGame": 5 }
            })
        );
    }
}
