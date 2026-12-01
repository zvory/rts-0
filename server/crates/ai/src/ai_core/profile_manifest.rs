use std::collections::BTreeSet;

use serde::Serialize;

#[cfg(test)]
use super::profiles::required_profiles;
use super::profiles::{
    profile_by_id, AiProfile, AI_2_1_ID, AI_2_1_PRE_THIRD_BASE_ID, AI_TURTLE_ID, JEFFS_AI_BETA_ID,
    JEFFS_AI_ID, JEFFS_AI_PRE_DEFENSE_ENVELOPE_ID, JEFFS_AI_PRE_EARLY_NATURAL_ID,
    JEFFS_AI_PRE_FAST_NATURAL_ID, JEFFS_AI_PRE_GUARD_HANDOFF_ID, JEFFS_AI_PRE_HELD_SITE_ID,
    JEFFS_AI_PRE_OPENING_RUSH_ID, JEFFS_AI_PRE_RIFLE_COVERAGE_ID, JEFFS_AI_PRE_SAFE_BASES_ID,
    JEFFS_AI_PRE_SPEND_PLAN_ID, JEFFS_AI_PRE_TANK_CATCHUP_ID, JEFFS_AI_PRE_TANK_MICRO_ID,
    JEFFS_AI_PRE_THIRD_PRESSURE_ID, JEFFS_AI_V1_1_ID,
};

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AiProfileIdentity {
    pub(crate) profile_id: String,
    pub(crate) label: String,
    pub(crate) base_profile_id: Option<String>,
    pub(crate) summary: String,
    pub(crate) modules: Vec<String>,
    pub(crate) overlays: Vec<AiOverlayIdentity>,
    pub(crate) fingerprint: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) composition: Option<&'static crate::compositions::AiComposition>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AiOverlayIdentity {
    pub(crate) id: String,
    pub(crate) summary: String,
}

pub(crate) fn profile_identity(profile: &AiProfile) -> AiProfileIdentity {
    let (label, summary, modules) = baseline_metadata(profile.id);
    let (label, summary, modules) = if profile.id == super::profiles::PRESSURE_AI_ID {
        (
            "Pressure AI",
            "Ranked expansion to five bases, floating-resource growth to at most four Vehicle Works, and independently owned terrain-routed assault waves.",
            vec!["pressure_staging", "ranked_five_base_economy", "tank_repeat", "value_response"],
        )
    } else {
        (label, summary, modules)
    };
    let overlays = Vec::new();
    let base_profile_id = None;
    AiProfileIdentity {
        composition: None,
        profile_id: profile.id.to_string(),
        label: label.to_string(),
        base_profile_id,
        summary: summary.to_string(),
        modules: modules.iter().map(|module| module.to_string()).collect(),
        overlays,
        fingerprint: if profile.id == super::profiles::PRESSURE_AI_ID {
            profile_fingerprint(
                &(
                    profile,
                    include_str!("../pressure.rs"),
                    include_str!("../pressure/production.rs"),
                    include_str!("../pressure/objective.rs"),
                    include_str!("../shared_tactics/response.rs"),
                    include_str!("../shared_tactics/response/defended.rs"),
                    include_str!("../shared_tactics/response/cohesion.rs"),
                    include_str!("decision/pressure_economy.rs"),
                    include_str!("../shared_tactics.rs"),
                    include_str!("../shared_tactics/staging.rs"),
                    (
                        include_str!("../sdk/base_placement.rs"),
                        include_str!("../order_memory.rs"),
                    ),
                ),
                "Pressure AI",
                None,
                summary,
                modules.as_slice(),
                &[],
            )
        } else {
            profile_fingerprint(profile, label, None, summary, modules.as_slice(), &[])
        },
    }
}

pub(crate) fn profile_identity_by_id(id: &str) -> Option<AiProfileIdentity> {
    if let Some(composition) = crate::compositions::composition_by_id(id) {
        let members = composition
            .members
            .iter()
            .map(|member| {
                profile_identity_by_id(member.profile_id)
                    .map(|identity| (member.weight, identity.fingerprint))
            })
            .collect::<Option<Vec<_>>>()?;
        let modules = ["weighted_match_selection"];
        let summary = format!(
            "One weighted behavior selection per match: {}.",
            composition
                .members
                .iter()
                .map(|member| format!("{} (weight {})", member.profile_id, member.weight))
                .collect::<Vec<_>>()
                .join(", ")
        );
        return Some(AiProfileIdentity {
            composition: Some(composition),
            profile_id: id.to_string(),
            label: composition.label.to_string(),
            base_profile_id: None,
            summary: summary.to_string(),
            modules: modules.iter().map(|s| s.to_string()).collect(),
            overlays: Vec::new(),
            fingerprint: profile_fingerprint(
                &(composition, members, include_str!("../compositions.rs")),
                composition.label,
                None,
                &summary,
                &modules,
                &[],
            ),
        });
    }
    if id == crate::eco::ECO_AI_ID {
        let label = "Eco AI";
        let summary =
            "Territorial economy with Command Car-supported armor and capacity-triggered staged assaults.";
        let modules = [
            "typed_strategy_sdk",
            "economic_defense_planner",
            "completed_base_stages",
            "standing_infantry_production",
            "protected_sector_value_response",
            "resource_centered_base_placement",
            "staged_tank_production",
            "concentrated_armor_reserve",
            "local_force_cohesion",
            "shared_wounded_pullback",
            "command_car_tank_support",
            "reserved_scout_plane_reconnaissance",
            "base_garrison_sentries",
            "capacity_triggered_staged_assault",
        ];
        let sources = (
            include_str!("../eco.rs"),
            include_str!("../eco/construction.rs"),
            include_str!("../eco/tactics.rs"),
            include_str!("../eco/production.rs"),
            (
                include_str!("../eco/armor.rs"),
                include_str!("../eco/offense.rs"),
                include_str!("../eco/support.rs"),
                include_str!("../eco/recon.rs"),
                include_str!("../eco/targeting.rs"),
                include_str!("../sdk/losses.rs"),
                include_str!("../sdk/chat.rs"),
                include_str!("../live/chat.rs"),
                include_str!("../eco/sentries.rs"),
                include_str!("../shared_tactics/staging.rs"),
            ),
            (
                include_str!("../sdk/pullback.rs"),
                include_str!("../sdk/claims.rs"),
                include_str!("../order_memory.rs"),
                include_str!("../eco/expansion_claim.rs"),
                include_str!("../eco/infantry_posts.rs"),
                include_str!("../shared_tactics/rally_line.rs"),
            ),
            crate::sdk::DEFENSE_PLANNER_SOURCE,
            include_str!("../sdk/actions.rs"),
            include_str!("../sdk/frame.rs"),
            include_str!("../sdk/bases.rs"),
            include_str!("../sdk/world_queries.rs"),
            include_str!("../sdk/rulebook.rs"),
            include_str!("../shared_tactics/response.rs"),
            (
                include_str!("../shared_tactics/response/defended.rs"),
                include_str!("../shared_tactics/response/cohesion.rs"),
                include_str!("../shared_tactics.rs"),
            ),
            include_str!("../sdk/base_placement.rs"),
            (
                include_str!("../sdk/ground_route.rs"),
                include_str!("../sdk/ground_route/tank_navigation.rs"),
                rts_rules::navigation::NAVIGATION_POLICY_SOURCE,
                rts_rules::navigation::NAVIGATION_POLICY_VALUES,
            ),
        );
        return Some(AiProfileIdentity {
            composition: None,
            profile_id: id.to_string(),
            label: label.to_string(),
            base_profile_id: None,
            summary: summary.to_string(),
            modules: modules.iter().map(|s| s.to_string()).collect(),
            overlays: Vec::new(),
            fingerprint: profile_fingerprint(&sources, label, None, summary, &modules, &[]),
        });
    }
    if id == crate::jeffs_cult::JEFFS_CULT_ID {
        let label = "Jeffs Cult";
        let summary = "Cultivator AI locked to the Cultivators faction: soupman opening, Magic-first Adept timing, income-scaled expansions and Portals, Tank-driven War Adept share, Shield and Vector Field micro.";
        let modules = ["typed_strategy_sdk", "cultivators_faction_lock"];
        // A strategy implementation, not an AiProfile record: fingerprint its sources and the
        // SDK seams it reads so arena manifests identify the policy that actually ran.
        let sources = (
            include_str!("../jeffs_cult/mod.rs"),
            include_str!("../jeffs_cult/build.rs"),
            include_str!("../jeffs_cult/build/production.rs"),
            include_str!("../jeffs_cult/intel.rs"),
            include_str!("../jeffs_cult/war.rs"),
            include_str!("../jeffs_cult/army.rs"),
            include_str!("../jeffs_cult/magic.rs"),
            include_str!("../live/factions.rs"),
            include_str!("../sdk/actions.rs"),
            include_str!("../sdk/frame.rs"),
        );
        return Some(AiProfileIdentity {
            composition: None,
            profile_id: id.to_string(),
            label: label.to_string(),
            base_profile_id: None,
            summary: summary.to_string(),
            modules: modules.iter().map(|s| s.to_string()).collect(),
            overlays: Vec::new(),
            fingerprint: profile_fingerprint(&sources, label, None, summary, &modules, &[]),
        });
    }
    if id == crate::rush::RUSH_AI_ID {
        let label = "Rush AI";
        let summary =
            "Forward infantry rush, retiring two forward Barracks and handing over to Pressure AI at four minutes.";
        let modules = [
            "typed_strategy_sdk",
            "terrain_routed_staging",
            "trench_threat_flow",
            "four_minute_pressure_handoff",
        ];
        // Rush is a strategy implementation rather than an AiProfile policy record. Fingerprint
        // its source inputs so arena manifests still identify the policy they actually ran.
        let sources = (
            include_str!("../rush.rs"),
            include_str!("../rush/staging.rs"),
            include_str!("../rush/flow.rs"),
            include_str!("../live/rush_handoff.rs"),
            include_str!("../order_memory.rs"),
            profile_identity_by_id(super::profiles::PRESSURE_AI_ID).map(|p| p.fingerprint),
        );
        return Some(AiProfileIdentity {
            composition: None,
            profile_id: id.to_string(),
            label: label.to_string(),
            base_profile_id: None,
            summary: summary.to_string(),
            modules: modules.iter().map(|module| module.to_string()).collect(),
            overlays: Vec::new(),
            fingerprint: profile_fingerprint(&sources, label, None, summary, &modules, &[]),
        });
    }
    profile_by_id(id).map(profile_identity)
}

#[cfg(test)]
pub(crate) fn required_profile_identities() -> Vec<AiProfileIdentity> {
    required_profiles()
        .into_iter()
        .map(profile_identity)
        .collect()
}

pub(crate) fn validate_profile_identity(identity: &AiProfileIdentity) -> Result<(), String> {
    let Some(expected) = profile_identity_by_id(&identity.profile_id) else {
        return Err(format!("unknown AI profile {}", identity.profile_id));
    };
    if identity.fingerprint != expected.fingerprint {
        return Err(format!(
            "AI profile {} fingerprint mismatch: got {}, expected {}",
            identity.profile_id, identity.fingerprint, expected.fingerprint
        ));
    }
    if identity.modules.is_empty() {
        return Err(format!("AI profile {} has no modules", identity.profile_id));
    }
    let mut overlay_ids = BTreeSet::new();
    for overlay in &identity.overlays {
        if !overlay_ids.insert(overlay.id.as_str()) {
            return Err(format!(
                "AI profile {} repeats overlay {}",
                identity.profile_id, overlay.id
            ));
        }
    }
    Ok(())
}

const JEFF_V1_0_MODULES: &[&str] = &[
    "economy_manager",
    "single_engineer_two_pump_opening",
    "two_machine_gunner_opening",
    "half_health_machine_gunner_replacement",
    "immediate_tank_tech",
    "vehicle_works_before_tank_production_research",
    "two_tanks_before_scout",
    "tank_scout_vision_wave",
    "stationary_tank_expansion_containment",
    "armored_contact_range_hold",
    "minimum_two_tank_reform",
    "three_tank_failed_push_recovery",
    "failed_push_home_regroup",
    "shallow_flank_approach",
    "threat_first_targeting",
    "third_tank_home_anchor",
    "stationary_home_tank_range_anchor",
    "line_of_sight_checked_home_armor_positions",
    "machine_gunner_forward_shield",
    "gun_works_after_home_tank",
    "immediate_anti_tank_setup",
    "layered_home_anti_tank_defense",
    "post_natural_main_advance",
    "endgame_search_and_destroy_sweep",
    "two_base_full_saturation",
    "post_timing_expansion",
    "earlier_second_vehicle_works",
    "surplus_steel_riflemen",
    "surplus_second_barracks",
];

/// What Jeff's AI V1.1 adds to V1.0.
const JEFF_V1_1_MODULES: &[&str] = &["v1_1_lineage"];

fn baseline_metadata(profile_id: &str) -> (&'static str, &'static str, Vec<&'static str>) {
    match profile_id {
        AI_2_1_ID => (
            "AI 2.1",
            "Pressure profile with proposal-based economy management, defensive Machine Gunners, mixed Tank pressure, and a third base before its second Factory.",
            vec![
                "economy_manager",
                "full_steel_saturation",
                "early_expansion",
                "defensive_machine_gunners",
                "earlier_factory_tank_unlock",
                "mixed_tank_pressure",
                "second_factory",
            ],
        ),
        AI_2_1_PRE_THIRD_BASE_ID => (
            "AI 2.1 before third base",
            "Frozen main 69d1e29a6 pressure policy: two bases and two Factories.",
            vec!["economy_manager", "early_expansion", "mixed_tank_pressure", "second_factory"],
        ),
        AI_TURTLE_ID => (
            "AI Turtle",
            "Support-weapon turtle profile with proposal-based economy management, Entrenchment, and Machine Gunner plus Anti-Tank Gun choke defense.",
            vec![
                "economy_manager",
                "full_steel_saturation",
                "early_expansion",
                "two_rifle_opening",
                "support_tech",
                "entrenchment_research",
                "entrenchment_before_machine_gunners",
                "floated_second_gun_works",
                "four_machine_gunners_per_main_choke",
                "wider_machine_gunner_spacing",
                "fast_anti_tank_gun_tech",
                "compact_gun_works_placement",
                "main_choke_first",
                "nearest_enemy_choke_priority",
                "base_route_sector_priority",
                "full_choke_line_coverage_slots",
                "anti_tank_coverage_emplacements",
                "close_spawn_two_chokes",
                "steel_line_rifle_screen",
                "machine_gunner_choke_line_staging",
                "anti_tank_emplacements",
            ],
        ),
        JEFFS_AI_V1_1_ID => (
            "Jeff's AI",
            "Jeff's AI V1.0 plus early Methamphetamines and the V1.1 infantry, gun-line and Tank-discipline changes.",
            [JEFF_V1_0_MODULES, JEFF_V1_1_MODULES].concat(),
        ),
        JEFFS_AI_ID
        | JEFFS_AI_BETA_ID
        | JEFFS_AI_PRE_DEFENSE_ENVELOPE_ID
        | JEFFS_AI_PRE_RIFLE_COVERAGE_ID
        | JEFFS_AI_PRE_TANK_CATCHUP_ID
        | JEFFS_AI_PRE_OPENING_RUSH_ID
        | JEFFS_AI_PRE_TANK_MICRO_ID
        | JEFFS_AI_PRE_GUARD_HANDOFF_ID
        | JEFFS_AI_PRE_THIRD_PRESSURE_ID
        | JEFFS_AI_PRE_SAFE_BASES_ID
        | JEFFS_AI_PRE_HELD_SITE_ID
        | JEFFS_AI_PRE_EARLY_NATURAL_ID
        | JEFFS_AI_PRE_FAST_NATURAL_ID
        | JEFFS_AI_PRE_SPEND_PLAN_ID => (
            "Jeff's AI V1.0",
            "Fast-Tank containment profile with a two-Tank opening wave, a reserved home Tank and spread Machine Gunner screen, deployed Anti-Tank Guns, and a post-natural advance on the enemy main.",
            JEFF_V1_0_MODULES.to_vec(),
        ),
        _ => (
            "AI Profile",
            "Developer AI profile resolved through the shared profile registry.",
            vec!["shared_decision_loop"],
        ),
    }
}

fn profile_fingerprint<P: Serialize>(
    profile: &P,
    label: &str,
    base_profile_id: Option<&str>,
    summary: &str,
    modules: &[&str],
    overlays: &[AiOverlayIdentity],
) -> String {
    #[derive(Serialize)]
    struct FingerprintInput<'a, P> {
        profile: &'a P,
        label: &'a str,
        base_profile_id: Option<&'a str>,
        summary: &'a str,
        modules: &'a [&'a str],
        overlays: &'a [AiOverlayIdentity],
    }

    let bytes = serde_json::to_vec(&FingerprintInput {
        profile,
        label,
        base_profile_id,
        summary,
        modules,
        overlays,
    })
    .expect("serialize canonical AI profile identity");
    format!("fnv1a64:{:016x}", fnv1a64(&bytes))
}

fn fnv1a64(bytes: &[u8]) -> u64 {
    let mut hash = 0xcbf29ce484222325u64;
    for byte in bytes {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x100000001b3);
    }
    hash
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai_core::profiles::{AI_2_1_ID, AI_TURTLE_ID};

    #[test]
    fn profile_identities_are_complete_and_valid() {
        let identities = required_profile_identities();

        assert_eq!(identities.len(), 4);
        for identity in identities {
            validate_profile_identity(&identity).expect("identity should validate");
            assert!(!identity.fingerprint.is_empty());
            assert!(!identity.modules.is_empty());
        }
    }

    #[test]
    fn every_matchup_profile_has_a_valid_manifest_identity() {
        for id in crate::selfplay::available_profile_ids() {
            let identity = profile_identity_by_id(id).expect("matchup profile identity");
            assert_eq!(identity.profile_id, id);
            validate_profile_identity(&identity).expect("identity should validate");
        }
    }

    #[test]
    fn canonical_profile_manifest_metadata_uses_short_names() {
        let identity = profile_identity_by_id(AI_2_1_ID).expect("AI 2.1 identity");

        assert_eq!(identity.label, "AI 2.1");
        assert!(identity.modules.contains(&"economy_manager".to_string()));

        let turtle = profile_identity_by_id(AI_TURTLE_ID).expect("AI Turtle identity");
        assert_eq!(turtle.label, "AI Turtle");
    }

    #[test]
    fn mixture_manifest_exposes_member_ids_and_weights() {
        let identity = profile_identity_by_id(crate::compositions::AI_2_3_ID).unwrap();
        validate_profile_identity(&identity).unwrap();
        let value = serde_json::to_value(identity).unwrap();
        assert_eq!(value["label"], "AI 2.3");
        assert_eq!(
            value["composition"]["members"],
            serde_json::json!([
                {"profileId": "rush_ai", "weight": 1},
                {"profileId": "pressure_ai", "weight": 1},
                {"profileId": "jeffs_ai_v1_1", "weight": 1},
            ])
        );
    }

    #[test]
    fn jeff_profile_fingerprint_uses_stable_canonical_data() {
        let identity = profile_identity_by_id(JEFFS_AI_ID).expect("Jeff profile identity");

        assert_eq!(identity.fingerprint, "fnv1a64:e5999d1cb1839bc1");
    }
}
