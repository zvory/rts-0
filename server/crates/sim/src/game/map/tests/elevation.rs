use super::super::{Map, CURRENT_MAP_VERSION};
use crate::protocol::MapSun;

#[test]
fn authored_relief_requires_valid_sun_and_round_trips_it() {
    let terrain = vec![".".repeat(32); 32];
    let mut elevation = vec!["0".repeat(32); 32];
    elevation[16].replace_range(16..17, "5");
    let mut authored = serde_json::json!({
        "version": CURRENT_MAP_VERSION,
        "name": "lit-relief",
        "width": 32,
        "height": 32,
        "description": "elevation contract",
        "_design": "n/a",
        "terrain": terrain,
        "elevation": elevation,
        "sun": { "azimuthDegrees": 315, "elevationDegrees": 12, "warmth": 75 },
        "startLocations": [{"x": 8, "y": 8}],
        "baseSites": [{"x": 8, "y": 8, "steelPatches": 12, "oilPatches": 3}],
        "doodads": [],
        "forestSpans": [],
        "noBuildingTiles": [],
        "noEntrenchmentTiles": []
    });

    let map = Map::from_authored_json(1, &authored.to_string(), 0)
        .expect("varying elevation with valid sun should materialize");
    assert_eq!(map.elevation[16 * 32 + 16], 5);
    assert_eq!(
        map.sun.expect("sun should survive materialization").warmth,
        75
    );

    assert_eq!(map.weather, rts_contract::MapWeather::Clear);
    authored["weather"] = serde_json::json!("rain");
    let rainy = Map::from_authored_json(1, &authored.to_string(), 0).unwrap();
    assert_eq!(rainy.weather, rts_contract::MapWeather::Rain);
    assert_ne!(rainy.materialized_hash(), map.materialized_hash());
    authored["weather"] = serde_json::json!("snow");
    assert!(Map::from_authored_json(1, &authored.to_string(), 0).is_err());
    authored["weather"] = serde_json::json!("clear");
    assert_eq!(
        Map::from_authored_json(1, &authored.to_string(), 0)
            .unwrap()
            .materialized_hash(),
        map.materialized_hash()
    );
    assert!(!map.night);
    assert_eq!(map.moon_direction, 315);
    authored["night"] = serde_json::json!(true);
    authored["moonDirection"] = serde_json::json!(0);
    let night = Map::from_authored_json(1, &authored.to_string(), 0).unwrap();
    assert!(night.night);
    assert_eq!(night.moon_direction, 0);
    assert_ne!(night.materialized_hash(), map.materialized_hash());
    authored["moonDirection"] = serde_json::json!(360);
    assert!(Map::from_authored_json(1, &authored.to_string(), 0)
        .unwrap_err()
        .contains("moonDirection"));
    authored.as_object_mut().unwrap().remove("moonDirection");
    authored.as_object_mut().unwrap().remove("sun");
    let moonlit = Map::from_authored_json(1, &authored.to_string(), 0)
        .expect("moonlit relief may omit daytime sun");
    assert_eq!(moonlit.elevation, map.elevation);
    assert_eq!(moonlit.moon_direction, 315);
    authored["night"] = serde_json::json!(false);
    let error = Map::from_authored_json(1, &authored.to_string(), 0)
        .expect_err("varying elevation without sun must be rejected");
    assert!(error.contains("must specify sun"));

    authored["elevation"] = serde_json::json!(vec!["0".repeat(32); 32]);
    authored["sun"] = serde_json::json!({
        "azimuthDegrees": 315,
        "elevationDegrees": 12,
        "warmth": 75
    });
    let map = Map::from_authored_json(1, &authored.to_string(), 0)
        .expect("flat elevation may opt into authored sunlight");
    assert_eq!(
        map.sun
            .expect("flat authored sun should survive")
            .azimuth_degrees,
        315
    );
}

#[test]
fn materialized_hash_preserves_flat_legacy_identity_and_tracks_relief() {
    let legacy = Map {
        width: 2,
        height: 2,
        terrain: vec![0; 4],
        ..Default::default()
    };
    let mut normalized_flat = legacy.clone();
    normalized_flat.elevation = vec![0; 4];
    assert_eq!(
        legacy.materialized_hash(),
        normalized_flat.materialized_hash(),
        "normalizing an omitted legacy elevation layer must not invalidate its checkpoint hash"
    );

    let mut relief = normalized_flat;
    relief.elevation[3] = 1;
    relief.sun = Some(MapSun {
        azimuth_degrees: 315,
        elevation_degrees: 12,
        warmth: 75,
    });
    assert_ne!(
        legacy.materialized_hash(),
        relief.materialized_hash(),
        "authored relief and lighting must participate in map identity"
    );

    let mut uniform_high_ground = legacy.clone();
    uniform_high_ground.elevation = vec![8; 4];
    assert_ne!(
        legacy.materialized_hash(),
        uniform_high_ground.materialized_hash(),
        "uniform nonzero elevation affects sight and must participate in map identity"
    );
}

#[test]
fn classic_weather_cycle_reaches_match_start_and_changes_map_identity() {
    let mut map = Map::load("Classic Dynamic", 2, 42).unwrap();
    let cycle = map.weather_cycle.take().unwrap();
    let fixed = map.materialized_hash();
    map.weather_cycle = Some(cycle);
    assert_ne!(fixed, map.materialized_hash());
    let players = [1, 2].map(|id| crate::game::PlayerInit {
        id,
        team_id: id,
        faction_id: "kriegsia".to_string(),
        name: format!("Player {id}"),
        color: "#fff".to_string(),
        is_ai: false,
    });
    let game = crate::game::Game::new_with_random_ai_profiles_and_map(&players, 42, map);
    let start = game.start_payload();
    let wire = serde_json::to_value(&start.map).unwrap();
    assert_eq!(wire["weatherCycle"]["daySeconds"], 404);
    assert_eq!(wire["weatherCycle"]["nightSeconds"], 196);
    assert_eq!(wire["weatherCycle"]["rainChancePercent"], 100);
    assert!(wire["weatherCycle"]["rainSeed"].is_u64());
    assert_eq!(
        serde_json::from_value::<rts_contract::MapInfo>(wire).unwrap(),
        start.map
    );
    let mut invalid = serde_json::to_value(cycle).unwrap();
    invalid["rainChancePercent"] = serde_json::json!(101);
    assert!(serde_json::from_value::<rts_contract::WeatherCycle>(invalid).is_err());
}
