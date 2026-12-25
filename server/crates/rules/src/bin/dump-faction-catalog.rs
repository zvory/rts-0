use rts_rules::{balance, defs, economy, faction, EntityKind};

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let catalogs: Vec<_> = if args.iter().any(|arg| arg == "--all") {
        faction::CATALOGS.to_vec()
    } else if let Some(index) = args.iter().position(|arg| arg == "--faction") {
        let Some(id) = args.get(index + 1) else {
            eprintln!("--faction requires an id");
            std::process::exit(2);
        };
        let Some(catalog) = faction::catalog_for(id) else {
            eprintln!("unknown faction catalog: {id}");
            std::process::exit(1);
        };
        vec![catalog]
    } else {
        vec![faction::CURRENT_CATALOG]
    };

    if catalogs.len() == 1 && !args.iter().any(|arg| arg == "--all") {
        print_catalog(catalogs[0], "");
        println!();
    } else {
        println!("{{");
        println!("  \"catalogs\": [");
        for (index, catalog) in catalogs.iter().enumerate() {
            print_catalog(*catalog, "    ");
            println!("{}", if index + 1 == catalogs.len() { "" } else { "," });
        }
        println!("  ]");
        println!("}}");
    }
}

fn print_catalog(catalog: faction::FactionCatalog, indent: &str) {
    println!("{indent}{{");
    println!("{indent}  \"id\": \"{}\",", catalog.id);
    println!("{indent}  \"loadoutId\": \"{}\",", catalog.loadout.id);
    print_kind_array("units", catalog.units, true, indent);
    print_kind_array("buildings", catalog.buildings, true, indent);
    print_kind_array(
        "repairableUnits",
        &rts_rules::target::REPAIRABLE_UNIT_KINDS,
        true,
        indent,
    );
    println!("{indent}  \"buildables\": [");
    for (index, kind) in catalog.buildables.iter().enumerate() {
        let comma = if index + 1 == catalog.buildables.len() {
            ""
        } else {
            ","
        };
        print!(
            "{indent}    {{\"kind\":\"{}\",\"requires\":",
            kind.stable_id()
        );
        let requires = defs::building_def(*kind)
            .map(|def| def.build_requires)
            .unwrap_or(&[]);
        print_kind_array_inline(requires);
        println!("}}{comma}");
    }
    println!("{indent}  ],");
    println!("{indent}  \"trainables\": [");
    let producers: Vec<_> = catalog
        .buildings
        .iter()
        .copied()
        .filter(|kind| !catalog.trainable_units(*kind).is_empty())
        .collect();
    for (index, building) in producers.iter().enumerate() {
        let comma = if index + 1 == producers.len() {
            ""
        } else {
            ","
        };
        print!(
            "{indent}    {{\"building\":\"{}\",\"units\":",
            building.stable_id()
        );
        print_kind_vec_inline(&catalog.trainable_units(*building));
        println!("}}{comma}");
    }
    println!("{indent}  ],");
    println!("{indent}  \"research\": [");
    for (index, upgrade) in catalog.upgrades.iter().enumerate() {
        let comma = if index + 1 == catalog.upgrades.len() {
            ""
        } else {
            ","
        };
        println!(
            "{indent}    {{\"id\":\"{}\",\"researchedAt\":\"{}\"}}{comma}",
            upgrade.kind.stable_id(),
            upgrade.researched_at.stable_id()
        );
    }
    println!("{indent}  ],");
    println!("{indent}  \"abilities\": [");
    for (index, ability) in catalog.abilities.iter().enumerate() {
        let comma = if index + 1 == catalog.abilities.len() {
            ""
        } else {
            ","
        };
        print!(
            "{indent}    {{\"id\":\"{}\",\"label\":\"{}\",\"icon\":\"{}\",\"hotkey\":{},\"title\":\"{}\",\"carriers\":",
            ability.kind.stable_id(),
            ability.label,
            ability.icon,
            json_string_or_null(ability.hotkey),
            ability.title,
        );
        print_kind_array_inline(ability.carriers);
        print!(",\"carrierCosts\":");
        print_carrier_costs(*ability);
        print!(
            ",\"targetMode\":\"{}\",\"rangeTiles\":{},\"minRangeTiles\":{},\"cooldownTicks\":{},\"charges\":{},\"chargeRechargeTicks\":{},\"cost\":{{\"steel\":{},\"oil\":{}}},\"techRequirement\":{},\"upgradeRequirement\":{},\"mayQueue\":{},\"queuePolicy\":\"{}\",\"autocast\":{},\"commandCard\":{},\"protocolCode\":{},\"orderStageCode\":{}",
            ability.target_mode.stable_id(),
            ability.range_tiles.map(json_f32).unwrap_or_else(|| "null".into()),
            json_u32_or_null(ability.min_range_tiles),
            ability.cooldown_ticks,
            json_u16_or_null(ability.charges),
            json_u16_or_null(ability.charge_recharge_ticks),
            ability.cost.steel,
            ability.cost.oil,
            json_kind_or_null(ability.tech_requirement),
            json_string_or_null(
                ability
                    .upgrade_requirement
                    .map(faction::UpgradeKind::stable_id),
            ),
            ability.may_queue(),
            ability.queue_policy.stable_id(),
            ability.autocast,
            ability.command_card,
            ability.protocol_code,
            ability.order_stage_code,
        );
        println!("}}{comma}");
    }
    println!("{indent}  ],");
    print_kind_array("builders", catalog.builders, true, indent);
    print_kind_array("gatherers", catalog.gatherers, true, indent);
    print_kind_array(
        "productionAnchors",
        catalog.production_anchors,
        true,
        indent,
    );
    println!("{indent}  \"costs\": {{");
    let priced: Vec<_> = catalog
        .units
        .iter()
        .chain(catalog.buildings.iter())
        .copied()
        .collect();
    for (index, kind) in priced.iter().enumerate() {
        let comma = if index + 1 == priced.len() { "" } else { "," };
        let (steel, oil) = economy::cost(*kind);
        println!(
            "{indent}    \"{}\": {{\"steel\":{},\"oil\":{}}}{comma}",
            kind.stable_id(),
            steel,
            oil
        );
    }
    println!("{indent}  }},");
    let child_indent = format!("{indent}  ");
    print_client_config(&child_indent);
    println!();
    print!("{indent}}}");
}

fn print_carrier_costs(ability: faction::AbilityCatalogEntry) {
    let overrides: Vec<_> = ability
        .carriers
        .iter()
        .copied()
        .filter_map(|carrier| {
            let cost = faction::ability_cost_for_carrier(ability.kind, carrier);
            (cost != ability.cost).then_some((carrier, cost))
        })
        .collect();
    print!("{{");
    for (index, (carrier, cost)) in overrides.iter().enumerate() {
        if index > 0 {
            print!(",");
        }
        print!(
            "\"{}\":{{\"steel\":{},\"oil\":{}}}",
            carrier.stable_id(),
            cost.steel,
            cost.oil
        );
    }
    print!("}}");
}

fn print_client_config(indent: &str) {
    println!("{indent}\"clientConfig\": {{");
    print_client_constants(indent);
    println!("{indent}  \"unitStats\": {{");
    for (index, def) in defs::UNITS.iter().enumerate() {
        let comma = if index + 1 == defs::UNITS.len() {
            ""
        } else {
            ","
        };
        println!(
            "{indent}    \"{}\": {{\"armored\":{},\"size\":{},\"sight\":{},\"rangeTiles\":{},\"cost\":{{\"steel\":{},\"oil\":{}}},\"supply\":{},\"buildTicks\":{}}}{comma}",
            def.kind.stable_id(),
            def.armor_class == defs::ArmorClass::Armored,
            json_f32(def.stats.radius),
            def.stats.sight_tiles,
            client_visible_range_tiles(def.kind, def.stats.range_tiles),
            def.stats.cost_steel,
            def.stats.cost_oil,
            def.stats.supply,
            def.stats.build_ticks,
        );
    }
    println!("{indent}  }},");
    println!("{indent}  \"buildingStats\": {{");
    for (index, def) in defs::BUILDINGS.iter().enumerate() {
        let comma = if index + 1 == defs::BUILDINGS.len() {
            ""
        } else {
            ","
        };
        println!(
            "{indent}    \"{}\": {{\"footW\":{},\"footH\":{},\"sight\":{},\"cost\":{{\"steel\":{},\"oil\":{}}},\"buildTicks\":{},\"upgradeRequires\":{}}}{comma}",
            def.kind.stable_id(),
            def.stats.foot_w,
            def.stats.foot_h,
            def.stats.sight_tiles,
            def.stats.cost_steel,
            def.stats.cost_oil,
            def.stats.build_ticks,
            json_string_or_null(rts_rules::economy::required_build_upgrade(def.kind).map(|u| u.stable_id())),
        );
    }
    println!("{indent}  }},");
    println!("{indent}  \"resourceAmounts\": {{");
    for (index, def) in defs::NODES.iter().enumerate() {
        let comma = if index + 1 == defs::NODES.len() {
            ""
        } else {
            ","
        };
        println!(
            "{indent}    \"{}\": {}{comma}",
            def.kind.stable_id(),
            def.amount
        );
    }
    println!("{indent}  }},");
    println!("{indent}  \"bodies\": {{");
    println!(
        "{indent}    \"{}\": {{\"length\":{},\"width\":{},\"clearance\":{}}},",
        EntityKind::Tank.stable_id(),
        json_f32(balance::TANK_BODY_LENGTH_PX),
        json_f32(balance::TANK_BODY_WIDTH_PX),
        json_f32(balance::TANK_BODY_CLEARANCE_PX),
    );
    println!(
        "{indent}    \"{}\": {{\"length\":{},\"width\":{},\"clearance\":{}}},",
        EntityKind::AntiTankGun.stable_id(),
        json_f32(balance::ANTI_TANK_GUN_BODY_LENGTH_PX),
        json_f32(balance::ANTI_TANK_GUN_BODY_WIDTH_PX),
        json_f32(balance::ANTI_TANK_GUN_BODY_CLEARANCE_PX),
    );
    println!(
        "{indent}    \"{}\": {{\"length\":{},\"width\":{},\"clearance\":{}}},",
        EntityKind::MortarTeam.stable_id(),
        json_f32(balance::MORTAR_BODY_LENGTH_PX),
        json_f32(balance::MORTAR_BODY_WIDTH_PX),
        json_f32(balance::MORTAR_BODY_CLEARANCE_PX),
    );
    println!(
        "{indent}    \"{}\": {{\"length\":{},\"width\":{},\"clearance\":{}}},",
        EntityKind::Artillery.stable_id(),
        json_f32(balance::ARTILLERY_BODY_LENGTH_PX),
        json_f32(balance::ARTILLERY_BODY_WIDTH_PX),
        json_f32(balance::ARTILLERY_BODY_CLEARANCE_PX),
    );
    println!(
        "{indent}    \"{}\": {{\"length\":{},\"width\":{},\"clearance\":{}}},",
        EntityKind::ScoutCar.stable_id(),
        json_f32(balance::SCOUT_CAR_BODY_LENGTH_PX),
        json_f32(balance::SCOUT_CAR_BODY_WIDTH_PX),
        json_f32(balance::SCOUT_CAR_BODY_CLEARANCE_PX),
    );
    println!(
        "{indent}    \"{}\": {{\"length\":{},\"width\":{},\"clearance\":{}}},",
        EntityKind::ScoutPlane.stable_id(),
        json_f32(balance::SCOUT_PLANE_BODY_LENGTH_PX),
        json_f32(balance::SCOUT_PLANE_BODY_WIDTH_PX),
        json_f32(balance::SCOUT_PLANE_BODY_CLEARANCE_PX),
    );
    println!(
        "{indent}    \"{}\": {{\"length\":{},\"width\":{},\"clearance\":{}}},",
        EntityKind::CommandCar.stable_id(),
        json_f32(balance::COMMAND_CAR_BODY_LENGTH_PX),
        json_f32(balance::COMMAND_CAR_BODY_WIDTH_PX),
        json_f32(balance::COMMAND_CAR_BODY_CLEARANCE_PX),
    );
    println!(
        "{indent}    \"{}\": {{\"length\":{},\"width\":{},\"clearance\":{}}}",
        EntityKind::RocketLauncher.stable_id(),
        json_f32(balance::ROCKET_LAUNCHER_BODY_LENGTH_PX),
        json_f32(balance::ROCKET_LAUNCHER_BODY_WIDTH_PX),
        json_f32(balance::ROCKET_LAUNCHER_BODY_CLEARANCE_PX),
    );
    println!("{indent}  }},");
    print_upgrades(indent);
    println!("{indent}  \"abilityEffects\": {{");
    print_ability_effects(indent);
    println!("{indent}  }}");
    print!("{indent}}}");
}

fn print_client_constants(indent: &str) {
    println!("{indent}  \"constants\": {{");
    println!("{indent}    \"tickHz\": {},", balance::TICK_HZ);
    println!(
        "{indent}    \"miningAnchorRangeTiles\": {},",
        json_f32(balance::MINING_ANCHOR_RANGE_TILES)
    );
    println!("{indent}    \"oilLoad\": {},", balance::OIL_LOAD);
    println!("{indent}    \"harvestTicks\": {},", balance::HARVEST_TICKS);
    println!(
        "{indent}    \"antiTankGunDeployedRangeTiles\": {},",
        balance::ANTI_TANK_GUN_DEPLOYED_RANGE_TILES
    );
    println!(
        "{indent}    \"binocularsRangeTiles\": {},",
        balance::BINOCULARS_RANGE_TILES
    );
    println!(
        "{indent}    \"binocularsPassiveSightTiles\": {},",
        balance::BINOCULARS_PASSIVE_SIGHT_TILES
    );
    println!(
        "{indent}    \"binocularsNearTiles\": {},",
        balance::BINOCULARS_NEAR_TILES
    );
    println!(
        "{indent}    \"binocularsArcRad\": {},",
        json_f32(balance::BINOCULARS_ARC_RAD)
    );
    println!(
        "{indent}    \"binocularsTransitionTicks\": {},",
        balance::BINOCULARS_TRANSITION_TICKS
    );
    println!(
        "{indent}    \"binocularsStandoffTiles\": {},",
        balance::BINOCULARS_STANDOFF_TILES
    );
    println!(
        "{indent}    \"antiTankGunFieldOfFireRad\": {},",
        json_f32(balance::ANTI_TANK_GUN_FIELD_OF_FIRE_RAD)
    );
    println!(
        "{indent}    \"mortarMinRangeTiles\": {},",
        balance::MORTAR_MIN_RANGE_TILES
    );
    println!(
        "{indent}    \"mortarFieldOfFireRad\": {},",
        json_f32(balance::MORTAR_FIELD_OF_FIRE_RAD)
    );
    println!(
        "{indent}    \"artilleryMinRangeTiles\": {},",
        balance::ARTILLERY_MIN_RANGE_TILES
    );
    println!(
        "{indent}    \"artilleryMaxRangeTiles\": {},",
        balance::ARTILLERY_MAX_RANGE_TILES
    );
    println!(
        "{indent}    \"artilleryFieldOfFireRad\": {},",
        json_f32(balance::ARTILLERY_FIELD_OF_FIRE_RAD)
    );
    println!(
        "{indent}    \"artillerySetupTicks\": {},",
        balance::ARTILLERY_SETUP_TICKS
    );
    println!(
        "{indent}    \"artilleryShellDelayTicks\": {},",
        balance::ARTILLERY_SHELL_DELAY_TICKS
    );
    println!(
        "{indent}    \"artilleryOuterRadiusTiles\": {},",
        json_f32(balance::ARTILLERY_OUTER_RADIUS_TILES)
    );
    println!(
        "{indent}    \"artilleryBlanketRadiusTiles\": {},",
        json_f32(balance::ARTILLERY_BLANKET_RADIUS_TILES)
    );
    println!(
        "{indent}    \"artilleryMinFireRadiusTiles\": {},",
        json_f32(balance::ARTILLERY_MIN_FIRE_RADIUS_TILES)
    );
    println!(
        "{indent}    \"artilleryFireControlMinFireRadiusTiles\": {},",
        json_f32(balance::ARTILLERY_FIRE_CONTROL_MIN_FIRE_RADIUS_TILES)
    );
    println!(
        "{indent}    \"artilleryAmmoCost\": {{\"steel\":{},\"oil\":0}},",
        balance::ARTILLERY_AMMO_COST_STEEL
    );
    println!(
        "{indent}    \"smokeAbilityRangeTiles\": {},",
        balance::SMOKE_ABILITY_RANGE_TILES
    );
    println!(
        "{indent}    \"smokeLaunchMaxDelayMs\": {},",
        ticks_to_ceil_ms(balance::SMOKE_LAUNCH_MAX_DELAY_TICKS)
    );
    println!(
        "{indent}    \"smokeCloudRadiusTiles\": {},",
        json_f32(balance::SMOKE_CLOUD_RADIUS_TILES)
    );
    println!(
        "{indent}    \"smokeCloudDurationTicks\": {},",
        balance::SMOKE_CLOUD_DURATION_TICKS
    );
    println!(
        "{indent}    \"smokeAbilityCooldownTicks\": {},",
        balance::SMOKE_ABILITY_COOLDOWN_TICKS
    );
    println!(
        "{indent}    \"scoutCarSmokeCharges\": {},",
        balance::SCOUT_CAR_SMOKE_CHARGES
    );
    println!(
        "{indent}    \"scoutCarSmokeChargeRechargeTicks\": {},",
        balance::SCOUT_CAR_SMOKE_CHARGE_RECHARGE_TICKS
    );
    println!(
        "{indent}    \"scoutPlaneOrbitRadiusTiles\": {},",
        balance::SCOUT_PLANE_ORBIT_RADIUS_TILES
    );
    println!(
        "{indent}    \"scoutPlaneSpeedPxPerTick\": {},",
        json_f32(balance::SCOUT_PLANE_SPEED_PX_PER_TICK)
    );
    println!(
        "{indent}    \"scoutPlaneLifetimeTicks\": {},",
        balance::SCOUT_PLANE_LIFETIME_TICKS
    );
    println!(
        "{indent}    \"scoutPlaneAbilityCooldownTicks\": {},",
        balance::SCOUT_PLANE_ABILITY_COOLDOWN_TICKS
    );
    println!(
        "{indent}    \"smokeAbilityCost\": {{\"steel\":{},\"oil\":{}}},",
        balance::SMOKE_ABILITY_COST_STEEL,
        balance::SMOKE_ABILITY_COST_OIL
    );
    println!(
        "{indent}    \"mortarOuterRadiusTiles\": {},",
        json_f32(balance::MORTAR_OUTER_RADIUS_TILES)
    );
    println!(
        "{indent}    \"mortarInnerRadiusTiles\": {},",
        json_f32(balance::MORTAR_INNER_RADIUS_TILES)
    );
    println!(
        "{indent}    \"mortarFireCooldownTicks\": {},",
        balance::MORTAR_FIRE_COOLDOWN_TICKS
    );
    println!(
        "{indent}    \"panzerfaustRangeTiles\": {},",
        balance::PANZERFAUST_RANGE_TILES
    );
    println!(
        "{indent}    \"panzerfaustDamage\": {},",
        balance::PANZERFAUST_DAMAGE
    );
    println!(
        "{indent}    \"panzerfaustArmorPenetration\": {},",
        json_f32(balance::PANZERFAUST_ARMOR_PENETRATION)
    );
    println!(
        "{indent}    \"panzerfaustWindupTicks\": {},",
        balance::PANZERFAUST_WINDUP_TICKS
    );
    println!(
        "{indent}    \"panzerfaustTravelTicks\": {},",
        balance::PANZERFAUST_TRAVEL_TICKS
    );
    println!(
        "{indent}    \"methamphetaminesPanzerfaustWindupTicks\": {},",
        balance::METHAMPHETAMINES_PANZERFAUST_WINDUP_TICKS
    );
    println!(
        "{indent}    \"entrenchmentDigInTicks\": {},",
        balance::ENTRENCHMENT_DIG_IN_TICKS
    );
    println!(
        "{indent}    \"entrenchmentRangeBonusTiles\": {},",
        balance::ENTRENCHMENT_RANGE_BONUS_TILES
    );
    println!(
        "{indent}    \"entrenchmentDirectDamageReduction\": {},",
        json_f32(balance::ENTRENCHMENT_DIRECT_DAMAGE_REDUCTION)
    );
    println!(
        "{indent}    \"entrenchmentAreaDamageReduction\": {},",
        json_f32(balance::ENTRENCHMENT_AREA_DAMAGE_REDUCTION)
    );
    println!(
        "{indent}    \"entrenchmentTrenchRadiusTiles\": {},",
        json_f32(balance::ENTRENCHMENT_TRENCH_RADIUS_TILES)
    );
    println!(
        "{indent}    \"ekatConsumeGolemRangeTiles\": {},",
        balance::EKAT_CONSUME_GOLEM_RANGE_TILES
    );
    println!(
        "{indent}    \"ekatTeleportRangeTiles\": {},",
        balance::EKAT_TELEPORT_RANGE_TILES
    );
    println!(
        "{indent}    \"ekatTeleportCooldownTicks\": {},",
        balance::EKAT_TELEPORT_COOLDOWN_TICKS
    );
    println!(
        "{indent}    \"ekatLineShotRangeTiles\": {},",
        balance::EKAT_LINE_SHOT_RANGE_TILES
    );
    println!(
        "{indent}    \"ekatLineShotWidthTiles\": {},",
        json_f32(balance::EKAT_LINE_SHOT_WIDTH_TILES)
    );
    println!(
        "{indent}    \"ekatLineShotSpeedPxPerTick\": {},",
        json_f32(balance::EKAT_LINE_SHOT_SPEED_PX_PER_TICK)
    );
    println!(
        "{indent}    \"ekatLineShotDamage\": {},",
        balance::EKAT_LINE_SHOT_DAMAGE
    );
    println!(
        "{indent}    \"ekatLineShotCooldownTicks\": {},",
        balance::EKAT_LINE_SHOT_COOLDOWN_TICKS
    );
    println!(
        "{indent}    \"ekatMagicAnchorRangeTiles\": {},",
        balance::EKAT_MAGIC_ANCHOR_RANGE_TILES
    );
    println!(
        "{indent}    \"discipleShieldCapacity\": {},",
        balance::DISCIPLE_SHIELD_CAPACITY
    );
    println!(
        "{indent}    \"discipleShieldRadiusTiles\": {},",
        json_f32(balance::DISCIPLE_SHIELD_RADIUS_TILES)
    );
    println!(
        "{indent}    \"discipleEvolvedInsightCap\": {},",
        balance::DISCIPLE_EVOLVED_INSIGHT_CAP
    );
    println!(
        "{indent}    \"discipleShieldDurationTicks\": {},",
        balance::DISCIPLE_SHIELD_DURATION_TICKS
    );
    println!(
        "{indent}    \"ekatMagicAnchorDurationTicks\": {},",
        balance::EKAT_MAGIC_ANCHOR_DURATION_TICKS
    );
    println!(
        "{indent}    \"ekatMagicAnchorRadiusTiles\": {},",
        json_f32(balance::EKAT_MAGIC_ANCHOR_RADIUS_TILES)
    );
    println!(
        "{indent}    \"ekatMagicAnchorPullSpeedMultiplier\": {},",
        json_f32(balance::EKAT_MAGIC_ANCHOR_PULL_SPEED_MULTIPLIER)
    );
    println!(
        "{indent}    \"vectorFieldAdeptSizeTiles\": {},",
        json_f32(balance::VECTOR_FIELD_ADEPT_SIZE_TILES)
    );
    println!(
        "{indent}    \"vectorFieldMasterSizeTiles\": {},",
        json_f32(balance::VECTOR_FIELD_MASTER_SIZE_TILES)
    );
    println!(
        "{indent}    \"vectorFieldSpeedPxPerTick\": {},",
        json_f32(balance::VECTOR_FIELD_SPEED_PX_PER_TICK)
    );
    println!(
        "{indent}    \"vectorFieldRangeTiles\": {},",
        json_f32(balance::VECTOR_FIELD_RANGE_TILES)
    );
    println!(
        "{indent}    \"vectorFieldDurationTicks\": {},",
        json_f32(balance::VECTOR_FIELD_DURATION_TICKS as f32)
    );
    println!(
        "{indent}    \"vectorFieldMasterCooldownTicks\": {},",
        balance::VECTOR_FIELD_MASTER_COOLDOWN_TICKS
    );
    println!(
        "{indent}    \"breakthroughRadiusTiles\": {},",
        json_f32(balance::BREAKTHROUGH_RADIUS_TILES)
    );
    println!(
        "{indent}    \"breakthroughDurationTicks\": {},",
        balance::BREAKTHROUGH_DURATION_TICKS
    );
    println!(
        "{indent}    \"breakthroughCooldownTicks\": {}",
        balance::BREAKTHROUGH_COOLDOWN_TICKS
    );
    println!("{indent}  }},");
}

fn print_upgrades(indent: &str) {
    println!("{indent}  \"upgrades\": {{");
    print_upgrade(
        indent,
        faction::UpgradeKind::TechniqueCharge.stable_id(),
        balance::TECHNIQUE_COST_STEEL,
        balance::TECHNIQUE_COST_OIL,
        balance::TECHNIQUE_RESEARCH_TICKS,
        None,
        true,
    );
    print_upgrade(
        indent,
        faction::UpgradeKind::TechniqueShield.stable_id(),
        balance::TECHNIQUE_COST_STEEL,
        balance::TECHNIQUE_COST_OIL,
        balance::TECHNIQUE_RESEARCH_TICKS,
        None,
        true,
    );
    print_upgrade(
        indent,
        faction::UpgradeKind::TechniqueThrowSword.stable_id(),
        balance::TECHNIQUE_COST_STEEL,
        balance::TECHNIQUE_COST_OIL,
        balance::TECHNIQUE_RESEARCH_TICKS,
        None,
        true,
    );
    for kind in [
        faction::UpgradeKind::DaoWind,
        faction::UpgradeKind::DaoOfMagic,
        faction::UpgradeKind::DaoOfHeaviness,
    ] {
        print_upgrade(
            indent,
            kind.stable_id(),
            balance::DAO_COST_STEEL,
            balance::DAO_COST_OIL,
            balance::DAO_RESEARCH_TICKS,
            None,
            true,
        );
    }
    print_upgrade(
        indent,
        faction::METHAMPHETAMINES_UPGRADE,
        balance::METHAMPHETAMINES_COST_STEEL,
        balance::METHAMPHETAMINES_COST_OIL,
        balance::METHAMPHETAMINES_RESEARCH_TICKS,
        None,
        true,
    );
    print_upgrade(
        indent,
        faction::FORTIFICATIONS_UPGRADE,
        balance::FORTIFICATIONS_COST_STEEL,
        balance::FORTIFICATIONS_COST_OIL,
        balance::FORTIFICATIONS_RESEARCH_TICKS,
        None,
        true,
    );
    print_upgrade(
        indent,
        faction::ENTRENCHMENT_UPGRADE,
        balance::ENTRENCHMENT_COST_STEEL,
        balance::ENTRENCHMENT_COST_OIL,
        balance::ENTRENCHMENT_RESEARCH_TICKS,
        None,
        true,
    );
    print_upgrade(
        indent,
        faction::ARTILLERY_UNLOCK_UPGRADE,
        balance::ARTILLERY_UNLOCK_COST_STEEL,
        balance::ARTILLERY_UNLOCK_COST_OIL,
        balance::ARTILLERY_UNLOCK_RESEARCH_TICKS,
        None,
        true,
    );
    print_upgrade(
        indent,
        faction::BALLISTIC_TABLES_UPGRADE,
        balance::BALLISTIC_TABLES_COST_STEEL,
        balance::BALLISTIC_TABLES_COST_OIL,
        balance::BALLISTIC_TABLES_RESEARCH_TICKS,
        Some(faction::ARTILLERY_UNLOCK_UPGRADE),
        true,
    );
    print_upgrade(
        indent,
        faction::TANK_UNLOCK_UPGRADE,
        balance::TANK_UNLOCK_COST_STEEL,
        balance::TANK_UNLOCK_COST_OIL,
        balance::TANK_UNLOCK_RESEARCH_TICKS,
        None,
        true,
    );
    print_upgrade(
        indent,
        faction::BINOCULARS_UPGRADE,
        balance::BINOCULARS_COST_STEEL,
        balance::BINOCULARS_COST_OIL,
        balance::BINOCULARS_RESEARCH_TICKS,
        None,
        true,
    );
    print_upgrade(
        indent,
        faction::PANZERFAUSTS_UPGRADE,
        balance::PANZERFAUSTS_COST_STEEL,
        balance::PANZERFAUSTS_COST_OIL,
        balance::PANZERFAUSTS_RESEARCH_TICKS,
        None,
        true,
    );
    print_upgrade(
        indent,
        faction::MORTAR_AUTOCAST_UPGRADE,
        balance::MORTAR_AUTOCAST_COST_STEEL,
        balance::MORTAR_AUTOCAST_COST_OIL,
        balance::MORTAR_AUTOCAST_RESEARCH_TICKS,
        None,
        true,
    );
    print_upgrade(
        indent,
        faction::SMOKE_PLUS_UPGRADE,
        balance::SMOKE_PLUS_COST_STEEL,
        balance::SMOKE_PLUS_COST_OIL,
        balance::SMOKE_PLUS_RESEARCH_TICKS,
        None,
        true,
    );
    print_upgrade(
        indent,
        faction::SCOUT_PLANE_UNLOCK_UPGRADE,
        balance::SCOUT_PLANE_UNLOCK_COST_STEEL,
        balance::SCOUT_PLANE_UNLOCK_COST_OIL,
        balance::SCOUT_PLANE_UNLOCK_RESEARCH_TICKS,
        None,
        true,
    );
    print_upgrade(
        indent,
        faction::TANK_PLUS_UPGRADE,
        balance::TANK_PLUS_COST_STEEL,
        balance::TANK_PLUS_COST_OIL,
        balance::TANK_PLUS_RESEARCH_TICKS,
        Some(faction::TANK_UNLOCK_UPGRADE),
        true,
    );
    print_upgrade(
        indent,
        faction::ROCKETS_UPGRADE,
        balance::ROCKETS_COST_STEEL,
        balance::ROCKETS_COST_OIL,
        balance::ROCKETS_RESEARCH_TICKS,
        None,
        false,
    );
    println!("{indent}  }},");
}

fn print_upgrade(
    indent: &str,
    id: &str,
    steel: u32,
    oil: u32,
    research_ticks: u32,
    requires_upgrade: Option<&str>,
    comma: bool,
) {
    println!(
        "{indent}    \"{id}\": {{\"cost\":{{\"steel\":{steel},\"oil\":{oil}}},\"researchTicks\":{research_ticks},\"requiresUpgrade\":{}}}{}",
        json_string_or_null(requires_upgrade),
        if comma { "," } else { "" },
    );
}

fn print_ability_effects(indent: &str) {
    println!(
        "{indent}    \"{}\": {{\"radiusTiles\":{},\"durationTicks\":{},\"upgradedRadiusTiles\":{},\"upgradedDurationTicks\":{}}},",
        faction::SMOKE_ABILITY,
        json_f32(balance::SMOKE_CLOUD_RADIUS_TILES),
        balance::SMOKE_CLOUD_DURATION_TICKS,
        json_f32(balance::SMOKE_PLUS_CLOUD_RADIUS_TILES),
        balance::SMOKE_PLUS_CLOUD_DURATION_TICKS,
    );
    println!(
        "{indent}    \"{}\": {{\"radiusTiles\":{}}},",
        faction::MORTAR_FIRE_ABILITY,
        json_f32(balance::MORTAR_OUTER_RADIUS_TILES),
    );
    println!(
        "{indent}    \"{}\": {{\"radiusTiles\":{},\"delayTicks\":{}}},",
        faction::POINT_FIRE_ABILITY,
        json_f32(balance::ARTILLERY_OUTER_RADIUS_TILES),
        balance::ARTILLERY_SHELL_DELAY_TICKS,
    );
    println!(
        "{indent}    \"{}\": {{\"radiusTiles\":{}}},",
        faction::BLANKET_FIRE_ABILITY,
        json_f32(balance::ARTILLERY_BLANKET_RADIUS_TILES),
    );
    println!(
        "{indent}    \"{}\": {{\"radiusTiles\":{},\"durationTicks\":{}}},",
        faction::BREAKTHROUGH_ABILITY,
        json_f32(balance::BREAKTHROUGH_RADIUS_TILES),
        balance::BREAKTHROUGH_DURATION_TICKS,
    );
    println!("{indent}    \"{}\": {{}},", faction::EKAT_TELEPORT_ABILITY,);
    println!(
        "{indent}    \"{}\": {{}},",
        faction::AbilityKind::WindDash.stable_id(),
    );
    println!(
        "{indent}    \"{}\": {{\"radiusTiles\":{},\"speedPxPerTick\":{},\"damage\":{}}},",
        faction::EKAT_LINE_SHOT_ABILITY,
        json_f32(balance::EKAT_LINE_SHOT_WIDTH_TILES * 0.5),
        json_f32(balance::EKAT_LINE_SHOT_SPEED_PX_PER_TICK),
        balance::EKAT_LINE_SHOT_DAMAGE,
    );
    println!(
        "{indent}    \"{}\": {{\"radiusTiles\":{},\"speedPxPerTick\":{},\"damage\":{}}},",
        faction::AbilityKind::ThrowSword.stable_id(),
        json_f32(balance::THROW_SWORD_WIDTH_TILES * 0.5),
        json_f32(balance::THROW_SWORD_SPEED_PX_PER_TICK),
        balance::THROW_SWORD_DAMAGE,
    );
    println!(
        "{indent}    \"{}\": {{\"radiusTiles\":{},\"durationTicks\":{},\"pullSpeedMultiplier\":{}}},",
        faction::EKAT_MAGIC_ANCHOR_ABILITY,
        json_f32(balance::EKAT_MAGIC_ANCHOR_RADIUS_TILES),
        balance::EKAT_MAGIC_ANCHOR_DURATION_TICKS,
        json_f32(balance::EKAT_MAGIC_ANCHOR_PULL_SPEED_MULTIPLIER),
    );
    println!(
        "{indent}    \"{}\": {{\"radiusTiles\":{}}},",
        faction::EKAT_CONSUME_GOLEM_ABILITY,
        json_f32(balance::EKAT_CONSUME_GOLEM_RANGE_TILES as f32),
    );
    println!(
        "{indent}    \"{}\": {{\"radiusTiles\":{}}}",
        faction::BARRAGE_ABILITY,
        json_f32(balance::ROCKET_BARRAGE_SCATTER_RADIUS_TILES),
    );
}

fn print_kind_array(name: &str, kinds: &[EntityKind], comma: bool, indent: &str) {
    print!("{indent}  \"{name}\": ");
    print_kind_array_inline(kinds);
    println!("{}", if comma { "," } else { "" });
}

fn print_kind_array_inline(kinds: &[EntityKind]) {
    print!("[");
    for (index, kind) in kinds.iter().enumerate() {
        if index > 0 {
            print!(",");
        }
        print!("\"{}\"", kind.stable_id());
    }
    print!("]");
}

fn print_kind_vec_inline(kinds: &[EntityKind]) {
    print_kind_array_inline(kinds);
}

fn json_string_or_null(value: Option<&str>) -> String {
    value
        .map(|value| format!("\"{value}\""))
        .unwrap_or_else(|| "null".to_string())
}

fn json_u32_or_null(value: Option<u32>) -> String {
    value
        .map(|value| value.to_string())
        .unwrap_or_else(|| "null".to_string())
}

fn json_u16_or_null(value: Option<u16>) -> String {
    value
        .map(|value| value.to_string())
        .unwrap_or_else(|| "null".to_string())
}

fn json_f32(value: f32) -> String {
    if value.fract() == 0.0 {
        format!("{value:.1}")
    } else {
        value.to_string()
    }
}

fn ticks_to_ceil_ms(ticks: u32) -> u32 {
    (ticks * 1000_u32).div_ceil(balance::TICK_HZ)
}

fn client_visible_range_tiles(kind: EntityKind, default_range_tiles: f32) -> f32 {
    match kind {
        EntityKind::AntiTankGun => balance::ANTI_TANK_GUN_DEPLOYED_RANGE_TILES as f32,
        _ => default_range_tiles,
    }
}

fn json_kind_or_null(value: Option<EntityKind>) -> String {
    value
        .map(|kind| format!("\"{}\"", kind.stable_id()))
        .unwrap_or_else(|| "null".to_string())
}
