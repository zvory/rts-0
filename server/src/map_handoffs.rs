use std::collections::HashMap;
use std::time::{Duration, Instant};

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::{Deserialize, Serialize};
use tokio::sync::Mutex;

use rts_server::protocol::LabMapDraft;
use rts_sim::game::lab::LabOp;
use rts_sim::game::map::{AuthoredMapData, Map};
use rts_sim::game::{Game, PlayerInit};

use crate::AppState;

const LAB_HANDOFF_TTL: Duration = Duration::from_secs(120);
const EDITOR_HANDOFF_TTL: Duration = Duration::from_secs(24 * 60 * 60);
const MAX_HANDOFFS: usize = 64;
const MAX_AUTHORED_MAP_BYTES: usize = 8 * 1024 * 1024;
const HANDOFF_ID_LEN: usize = 32;

#[derive(Clone, Default)]
pub(crate) struct MapHandoffStore {
    entries: std::sync::Arc<Mutex<HashMap<String, MapHandoff>>>,
}

#[derive(Clone)]
struct MapHandoff {
    destination: HandoffDestination,
    authored_map: serde_json::Value,
    materialized_map: Option<LabMapDraft>,
    expires_at: Instant,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
enum HandoffDestination {
    Lab,
    Editor,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct CreateMapHandoffRequest {
    destination: HandoffDestination,
    authored_map: serde_json::Value,
    materialized_map: Option<LabMapDraft>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CreateMapHandoffResponse {
    handoff_id: String,
    expires_in_ms: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ConsumeMapHandoffResponse {
    destination: HandoffDestination,
    #[serde(skip_serializing_if = "Option::is_none")]
    room: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    authored_map: Option<serde_json::Value>,
}

#[derive(Serialize)]
struct ErrorResponse {
    error: String,
}

pub(crate) async fn create_handler(
    State(state): State<AppState>,
    Json(request): Json<CreateMapHandoffRequest>,
) -> Response {
    if let Err(error) = validate_request(&request) {
        return error_response(StatusCode::BAD_REQUEST, error);
    }

    let now = Instant::now();
    let mut entries = state.map_handoffs.entries.lock().await;
    entries.retain(|_, handoff| handoff.expires_at > now);
    if entries.len() >= MAX_HANDOFFS {
        return error_response(
            StatusCode::SERVICE_UNAVAILABLE,
            "Too many map handoffs are pending; try again shortly.".to_string(),
        );
    }

    let handoff_id = loop {
        let candidate = format!("{:032x}", rand::random::<u128>());
        if !entries.contains_key(&candidate) {
            break candidate;
        }
    };
    let ttl = match request.destination {
        HandoffDestination::Lab => LAB_HANDOFF_TTL,
        HandoffDestination::Editor => EDITOR_HANDOFF_TTL,
    };
    entries.insert(
        handoff_id.clone(),
        MapHandoff {
            destination: request.destination,
            authored_map: request.authored_map,
            materialized_map: (request.destination == HandoffDestination::Lab)
                .then_some(request.materialized_map)
                .flatten(),
            expires_at: now + ttl,
        },
    );

    Json(CreateMapHandoffResponse {
        handoff_id,
        expires_in_ms: ttl.as_millis() as u64,
    })
    .into_response()
}

pub(crate) async fn consume_handler(
    State(state): State<AppState>,
    Path(handoff_id): Path<String>,
) -> Response {
    if !safe_handoff_id(&handoff_id) {
        return error_response(
            StatusCode::BAD_REQUEST,
            "Invalid map handoff id.".to_string(),
        );
    }

    let now = Instant::now();
    let handoff = {
        let mut entries = state.map_handoffs.entries.lock().await;
        entries.retain(|_, handoff| handoff.expires_at > now);
        entries.remove(&handoff_id)
    };
    let Some(handoff) = handoff else {
        return error_response(
            StatusCode::GONE,
            "This map handoff expired or was already used.".to_string(),
        );
    };

    match handoff.destination {
        HandoffDestination::Lab => {
            let Some(materialized_map) = handoff.materialized_map else {
                return error_response(
                    StatusCode::GONE,
                    "This Lab handoff has no materialized map.".to_string(),
                );
            };
            let room = match state
                .lobby
                .create_map_editor_lab_room(materialized_map)
                .await
            {
                Ok(room) => room,
                Err(_) => {
                    return error_response(
                        StatusCode::SERVICE_UNAVAILABLE,
                        "Server is draining for deploy; new Labs are disabled.".to_string(),
                    );
                }
            };
            Json(ConsumeMapHandoffResponse {
                destination: HandoffDestination::Lab,
                room: Some(room),
                authored_map: None,
            })
            .into_response()
        }
        HandoffDestination::Editor => Json(ConsumeMapHandoffResponse {
            destination: HandoffDestination::Editor,
            room: None,
            authored_map: Some(handoff.authored_map),
        })
        .into_response(),
    }
}

fn validate_request(request: &CreateMapHandoffRequest) -> Result<(), String> {
    let authored_json = serde_json::to_string(&request.authored_map)
        .map_err(|error| format!("Map JSON could not be encoded: {error}"))?;
    if authored_json.len() > MAX_AUTHORED_MAP_BYTES {
        return Err("Map JSON is too large.".to_string());
    }
    // Editor handoffs are bounded opaque transport for in-progress drafts. Unlike Lab handoffs,
    // they may intentionally carry no starts or bases and never construct a simulation.
    if request.destination == HandoffDestination::Editor {
        return Ok(());
    }
    let materialized_map = request
        .materialized_map
        .as_ref()
        .ok_or_else(|| "Lab handoffs require a materialized map.".to_string())?;
    let player_count = materialized_map.starts.len();
    if !(1..=4).contains(&player_count) {
        return Err("Map handoffs require one to four player starts.".to_string());
    }
    let authored_map = Map::materialize_authored_json(&authored_json, player_count)
        .map_err(|error| format!("Authored map is invalid: {error}"))?;
    validate_materialized_binding(&authored_map, materialized_map)?;
    validate_materialized_map(materialized_map, player_count)?;
    Ok(())
}

fn validate_materialized_map(draft: &LabMapDraft, player_count: usize) -> Result<(), String> {
    let players: Vec<_> = (0..player_count)
        .map(|index| PlayerInit {
            id: index as u32 + 1,
            team_id: index as u32 + 1,
            faction_id: "kriegsia".to_string(),
            name: format!("Map Editor {}", index + 1),
            color: "#ffffff".to_string(),
            is_ai: false,
        })
        .collect();
    let map = Map::load("Chokes", player_count, 0)
        .map_err(|error| format!("Could not prepare map validation: {error}"))?;
    let metadata = Map::metadata_for_name("Chokes")
        .map_err(|error| format!("Could not prepare map metadata: {error}"))?;
    let mut game = Game::new_lab(&players, 0, map, metadata);
    game.apply_lab_op(LabOp::ApplyMapDraft(Box::new(draft.clone())))
        .map_err(|error| format!("Map locations are invalid: {error:?}"))?;
    Ok(())
}

fn validate_materialized_binding(
    authored: &AuthoredMapData,
    materialized: &LabMapDraft,
) -> Result<(), String> {
    if authored.name != materialized.name {
        return Err("Authored and materialized map names do not match.".to_string());
    }
    if authored.width != materialized.width || authored.height != materialized.height {
        return Err("Authored and materialized map dimensions do not match.".to_string());
    }
    if authored.terrain != materialized.terrain {
        return Err("Authored and materialized terrain do not match.".to_string());
    }
    if authored.elevation != materialized.elevation || authored.sun != materialized.sun {
        return Err("Authored and materialized elevation lighting do not match.".to_string());
    }
    if authored.weather != materialized.weather
        || authored.weather_cycle != materialized.weather_cycle
    {
        return Err("Authored and materialized weather do not match.".to_string());
    }
    if authored.night != materialized.night
        || authored.moon_direction != materialized.moon_direction
    {
        return Err("Authored and materialized night lighting do not match.".to_string());
    }
    if authored.doodads != materialized.doodads {
        return Err("Authored and materialized doodads do not match.".to_string());
    }
    if !tiles_match(&authored.concealment_tiles, &materialized.concealment_tiles) {
        return Err("Authored and materialized concealment tiles do not match.".to_string());
    }
    if !tiles_match(&authored.no_vehicle_tiles, &materialized.no_vehicle_tiles) {
        return Err("Authored and materialized no-vehicle tiles do not match.".to_string());
    }
    if !tiles_match(&authored.no_building_tiles, &materialized.no_building_tiles) {
        return Err("Authored and materialized no-building tiles do not match.".to_string());
    }
    if !tiles_match(
        &authored.damage_reduction_tiles,
        &materialized.damage_reduction_tiles,
    ) {
        return Err("Authored and materialized damage-reduction tiles do not match.".to_string());
    }
    if !tiles_match(
        &authored.slow_movement_tiles,
        &materialized.slow_movement_tiles,
    ) {
        return Err("Authored and materialized slow-movement tiles do not match.".to_string());
    }
    if !tiles_match(&authored.unwalkable_tiles, &materialized.unwalkable_tiles) {
        return Err("Authored and materialized unwalkable tiles do not match.".to_string());
    }
    if !locations_match(&authored.starts, &materialized.starts)
        || !base_sites_match(authored, &materialized.base_sites)
    {
        return Err("Authored map locations do not match the materialized map.".to_string());
    }
    Ok(())
}

fn tiles_match(authored: &[(u32, u32)], materialized: &[rts_server::protocol::MapTile]) -> bool {
    authored.len() == materialized.len()
        && authored
            .iter()
            .zip(materialized)
            .all(|(&(x, y), tile)| x == tile.x && y == tile.y)
}

fn base_sites_match(
    authored: &AuthoredMapData,
    materialized: &[rts_server::protocol::LabBaseSite],
) -> bool {
    authored.base_sites.len() == materialized.len()
        && authored
            .base_sites
            .iter()
            .zip(materialized)
            .all(|(&(x, y), site)| {
                let counts = authored.base_resource_counts.get(&(x, y));
                x == site.x
                    && y == site.y
                    && counts.is_some_and(|counts| {
                        counts.golden_steel_patches == site.golden_steel_patches
                            && counts.golden_oil_patches == site.golden_oil_patches
                            && counts.steel_patches == site.steel_patches
                            && counts.oil_patches == site.oil_patches
                    })
            })
}

fn locations_match(
    authored: &[(u32, u32)],
    materialized: &[rts_server::protocol::LabMapTile],
) -> bool {
    authored.len() == materialized.len()
        && authored
            .iter()
            .zip(materialized)
            .all(|(&(x, y), tile)| x == tile.x && y == tile.y)
}

fn safe_handoff_id(value: &str) -> bool {
    value.len() == HANDOFF_ID_LEN && value.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn error_response(status: StatusCode, error: String) -> Response {
    (status, Json(ErrorResponse { error })).into_response()
}

#[cfg(test)]
mod tests {
    use super::*;
    use rts_server::protocol::{terrain, LabBaseSite, LabMapTile, MapDoodad, MapTile};

    fn valid_request() -> CreateMapHandoffRequest {
        let authored_map: serde_json::Value =
            serde_json::from_str(include_str!("../assets/maps/1v1-no-terrain.json"))
                .expect("map fixture");
        let tile = |value: &serde_json::Value| LabMapTile {
            x: value["x"].as_u64().expect("x") as u32,
            y: value["y"].as_u64().expect("y") as u32,
        };
        let starts = authored_map["startLocations"]
            .as_array()
            .expect("start locations")
            .iter()
            .map(tile)
            .collect();
        let base_sites = authored_map["baseSites"]
            .as_array()
            .expect("base sites")
            .iter()
            .map(|value| LabBaseSite {
                x: value["x"].as_u64().expect("x") as u32,
                y: value["y"].as_u64().expect("y") as u32,
                steel_patches: value["steelPatches"].as_u64().expect("steel patches") as u32,
                oil_patches: value["oilPatches"].as_u64().expect("oil patches") as u32,
                golden_steel_patches: 0,
                golden_oil_patches: 0,
            })
            .collect();
        CreateMapHandoffRequest {
            destination: HandoffDestination::Lab,
            authored_map,
            materialized_map: Some(LabMapDraft {
                name: "1v1 No Terrain".to_string(),
                width: 126,
                height: 126,
                terrain: vec![terrain::GRASS; 126 * 126],
                elevation: vec![0; 126 * 126],
                sun: None,
                night: false,
                weather: Default::default(),
                weather_cycle: None,
                moon_direction: rts_contract::default_moon_direction(),
                starts,
                base_sites,
                doodads: Vec::new(),
                concealment_tiles: Vec::new(),
                no_vehicle_tiles: Vec::new(),
                no_building_tiles: Vec::new(),
                no_entrenchment_tiles: Vec::new(),
                damage_reduction_tiles: Vec::new(),
                slow_movement_tiles: Vec::new(),
                unwalkable_tiles: Vec::new(),
            }),
        }
    }

    fn materialized(request: &mut CreateMapHandoffRequest) -> &mut LabMapDraft {
        request.materialized_map.as_mut().expect("materialized map")
    }

    #[test]
    fn handoff_validation_binds_flat_locations_to_materialized_map() {
        let valid = valid_request();
        assert!(
            validate_request(&valid).is_ok(),
            "unexpected validation error: {:?}",
            validate_request(&valid)
        );
        let mut request = valid_request();
        materialized(&mut request).starts[0].x += 1;
        assert!(validate_request(&request)
            .expect_err("mismatched materialization must fail")
            .contains("do not match"));

        let mut request = valid_request();
        materialized(&mut request).base_sites[0].steel_patches = 11;
        assert!(validate_request(&request)
            .expect_err("mismatched resource counts must fail")
            .contains("do not match"));
    }

    #[test]
    fn handoff_validation_binds_night_and_moon_direction() {
        let mut request = valid_request();
        request.authored_map["night"] = serde_json::json!(true);
        assert!(validate_request(&request)
            .unwrap_err()
            .contains("night lighting"));
        materialized(&mut request).night = true;
        request.authored_map["moonDirection"] = serde_json::json!(0);
        assert!(validate_request(&request)
            .unwrap_err()
            .contains("night lighting"));
        materialized(&mut request).moon_direction = 0;
        validate_request(&request).expect("matching night conditions");
        request.authored_map["weather"] = serde_json::json!("storm");
        assert!(validate_request(&request).unwrap_err().contains("weather"));
        materialized(&mut request).weather = rts_contract::MapWeather::Storm;
        validate_request(&request).expect("matching night storm");
    }

    #[test]
    fn handoff_validation_rejects_materialized_terrain_mismatch() {
        let mut request = valid_request();
        materialized(&mut request).terrain[0] = terrain::ROCK;

        assert!(validate_request(&request)
            .expect_err("mismatched materialization must fail")
            .contains("terrain do not match"));
    }

    #[test]
    fn handoff_validation_binds_doodads_exactly() {
        let mut request = valid_request();
        let doodad = MapDoodad {
            id: 1,
            type_id: "wildflower.single".to_string(),
            x: 512,
            y: 640,
            color: Some("#e05a91".to_string()),
        };
        request.authored_map["doodads"] =
            serde_json::to_value([doodad.clone()]).expect("doodad JSON");
        materialized(&mut request).doodads = vec![doodad];
        assert_eq!(validate_request(&request), Ok(()));

        materialized(&mut request).doodads[0].x += 1;
        assert!(validate_request(&request)
            .expect_err("mismatched doodads must fail")
            .contains("doodads do not match"));
    }

    #[test]
    fn handoff_validation_binds_all_sparse_gameplay_layers_exactly() {
        let fields = [
            ("concealmentTiles", "concealment"),
            ("noVehicleTiles", "no-vehicle"),
            ("noBuildingTiles", "no-building"),
            ("damageReductionTiles", "damage-reduction"),
            ("slowMovementTiles", "slow-movement"),
            ("unwalkableTiles", "unwalkable"),
        ];
        for (field, expected_error) in fields {
            let mut request = valid_request();
            request.authored_map[field] = serde_json::json!([{"x": 16, "y": 16}]);
            let tile = MapTile { x: 16, y: 16 };
            match field {
                "concealmentTiles" => materialized(&mut request).concealment_tiles.push(tile),
                "noVehicleTiles" => materialized(&mut request).no_vehicle_tiles.push(tile),
                "noBuildingTiles" => materialized(&mut request).no_building_tiles.push(tile),
                "damageReductionTiles" => {
                    materialized(&mut request).damage_reduction_tiles.push(tile)
                }
                "slowMovementTiles" => materialized(&mut request).slow_movement_tiles.push(tile),
                "unwalkableTiles" => materialized(&mut request).unwalkable_tiles.push(tile),
                _ => unreachable!(),
            }
            assert_eq!(validate_request(&request), Ok(()));

            materialized(&mut request).concealment_tiles.clear();
            materialized(&mut request).no_vehicle_tiles.clear();
            materialized(&mut request).no_building_tiles.clear();
            materialized(&mut request).damage_reduction_tiles.clear();
            materialized(&mut request).slow_movement_tiles.clear();
            materialized(&mut request).unwalkable_tiles.clear();
            assert!(validate_request(&request)
                .expect_err("mismatched overlay materialization must fail")
                .contains(expected_error));
        }
    }

    #[test]
    fn handoff_validation_binds_every_authored_road_variant() {
        let mut request = valid_request();
        let road_chars = ['=', '-', '|', '\\', '/'];
        let road_codes = [
            terrain::ROAD_BARE,
            terrain::ROAD_HORIZONTAL,
            terrain::ROAD_VERTICAL,
            terrain::ROAD_DIAGONAL_NW_SE,
            terrain::ROAD_DIAGONAL_NE_SW,
        ];
        let first_row = request.authored_map["terrain"][0]
            .as_str()
            .expect("terrain row");
        let mut chars = first_row.chars().collect::<Vec<_>>();
        chars[..road_chars.len()].copy_from_slice(&road_chars);
        request.authored_map["terrain"][0] = chars.into_iter().collect::<String>().into();
        materialized(&mut request).terrain[..road_codes.len()].copy_from_slice(&road_codes);

        assert_eq!(validate_request(&request), Ok(()));
    }

    #[test]
    fn handoff_validation_binds_every_visual_open_terrain_variant() {
        let mut request = valid_request();
        let chars = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
        let codes = [
            terrain::GRAVEL_A,
            terrain::GRAVEL_B,
            terrain::GRAVEL_C,
            terrain::DIRT_A,
            terrain::DIRT_B,
            terrain::DIRT_C,
            terrain::MUD_A,
            terrain::MUD_B,
            terrain::MUD_C,
            terrain::FROSTED_GROUND,
        ];
        let first_row = request.authored_map["terrain"][0]
            .as_str()
            .expect("terrain row");
        let mut row = first_row.chars().collect::<Vec<_>>();
        row[..chars.len()].copy_from_slice(&chars);
        request.authored_map["terrain"][0] = row.into_iter().collect::<String>().into();
        materialized(&mut request).terrain[..codes.len()].copy_from_slice(&codes);

        assert_eq!(validate_request(&request), Ok(()));
    }

    #[test]
    fn handoff_validation_accepts_non_default_rectangular_dimensions() {
        let width = 48_u32;
        let height = 32_u32;
        let starts = [LabMapTile { x: 8, y: 8 }, LabMapTile { x: 39, y: 23 }];
        let start_locations = starts
            .iter()
            .map(|tile| serde_json::json!({ "x": tile.x, "y": tile.y }))
            .collect::<Vec<_>>();
        let base_sites = starts
            .iter()
            .map(|tile| {
                serde_json::json!({
                    "x": tile.x,
                    "y": tile.y,
                    "steelPatches": 12,
                    "oilPatches": 3
                })
            })
            .collect::<Vec<_>>();
        let mut request = valid_request();
        request.authored_map["name"] = "Custom dimensions".into();
        request.authored_map["width"] = width.into();
        request.authored_map["height"] = height.into();
        request.authored_map["terrain"] = serde_json::Value::Array(
            (0..height)
                .map(|_| ".".repeat(width as usize).into())
                .collect(),
        );
        request.authored_map["startLocations"] = start_locations.into();
        request.authored_map["baseSites"] = base_sites.into();
        request.materialized_map = Some(LabMapDraft {
            name: "Custom dimensions".to_string(),
            width,
            height,
            terrain: vec![terrain::GRASS; (width * height) as usize],
            elevation: vec![0; (width * height) as usize],
            sun: None,
            night: false,
            weather: Default::default(),
            weather_cycle: None,
            moon_direction: rts_contract::default_moon_direction(),
            starts: starts.to_vec(),
            base_sites: starts
                .iter()
                .map(|tile| LabBaseSite {
                    x: tile.x,
                    y: tile.y,
                    steel_patches: 12,
                    oil_patches: 3,
                    golden_steel_patches: 0,
                    golden_oil_patches: 0,
                })
                .collect(),
            doodads: Vec::new(),
            concealment_tiles: Vec::new(),
            no_vehicle_tiles: Vec::new(),
            no_building_tiles: Vec::new(),
            no_entrenchment_tiles: Vec::new(),
            damage_reduction_tiles: Vec::new(),
            slow_movement_tiles: Vec::new(),
            unwalkable_tiles: Vec::new(),
        });

        assert_eq!(validate_request(&request), Ok(()));
    }

    #[test]
    fn handoff_ids_are_bounded_hex_tokens() {
        assert!(safe_handoff_id("0123456789abcdef0123456789abcdef"));
        assert!(!safe_handoff_id("../map"));
        assert!(!safe_handoff_id("a".repeat(33).as_str()));
    }
}
