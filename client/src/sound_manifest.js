/**
 * Sound manifest. URLs are served by the Rust process from `client/assets`.
 * IDs are stable seams referenced by app, input, HUD, match, and lobby modules.
 */
function takes(name) {
  return [1, 2, 3].map((i) => `select-${name}-${i}`);
}

export const SELECTION_TAKES = Object.freeze({
  worker: takes("worker"),
  rocket_launcher: takes("rocket-truck"),
  rifleman: takes("rifleman"),
  panzerfaust: takes("panzerfaust"),
  machine_gunner: takes("machine-gunner"),
  anti_tank_gun: takes("anti-tank"),
  mortar_team: takes("mortar"),
  tank: takes("tank"),
  scout_car: takes("scout-car"),
  command_car: takes("command-car"),
});

export const SOUND_MANIFEST = Object.freeze([
  ...Object.values(SELECTION_TAKES).flat().map((id) => ({
    id, url: `/assets/sound/units/${id}.mp3`, category: "unit_voice",
  })),
  { id: "combat_lightness_dash_01", url: "/assets/sound/combat/combat_lightness_dash_01.mp3", category: "combat_other" },
  { id: "combat_magic_shield_01", url: "/assets/sound/combat/combat_magic_shield_01.mp3", category: "combat_other" },
  { id: "combat_vector_field_01", url: "/assets/sound/combat/combat_vector_field_01.mp3", category: "combat_other" },
  { id: "combat_magic_anchor_01", url: "/assets/sound/combat/combat_magic_anchor_01.mp3", category: "combat_other" },
  { id: "combat_throw_sword_01", url: "/assets/sound/combat/combat_throw_sword_01.mp3", category: "combat_other" },
  { id: "combat_disciple_bow_launch_01", url: "/assets/sound/combat/combat_disciple_bow_launch_01.mp3", category: "combat_other" },
  { id: "combat_disciple_orb_01", url: "/assets/sound/combat/combat_disciple_orb_01.mp3", category: "combat_other" },
  { id: "combat_disciple_spear_01", url: "/assets/sound/combat/combat_disciple_spear_01.mp3", category: "combat_other" },
  { id: "combat_disciple_sword_stab_01", url: "/assets/sound/combat/combat_disciple_sword_stab_01.mp3", category: "combat_other" },
  { id: "combat_disciple_sword_strike_01", url: "/assets/sound/combat/combat_disciple_sword_strike_01.mp3", category: "combat_other" },
  { id: "notice_under_attack", url: "/assets/sound/alert/alert_under_attack_01.mp3", category: "alert" },
  { id: "notice_supply", url: "/assets/sound/alert/alert_supply_low_01.mp3", category: "alert" },
  { id: "notice_steel", url: "/assets/sound/alert/alert_steel_low_01.mp3", category: "alert" },
  { id: "notice_oil", url: "/assets/sound/alert/alert_oil_low_01.mp3", category: "alert" },
  { id: "notice_cannot_build", url: "/assets/sound/alert/alert_cannot_build_01.mp3", category: "alert" },
  { id: "notice_out_of_range", url: "/assets/sound/alert/alert_out_of_range_01.mp3", category: "alert" },
  { id: "build_confirm", url: "/assets/sound/buildings/buildings_construction_start_01.mp3", category: "ui" },
  { id: "combat_tank_01", url: "/assets/sound/combat/combat_tank_cannon_01.mp3", category: "combat_other" },
  { id: "combat_rifle_02", url: "/assets/sound/combat/combat_kar98k_02.mp3", category: "combat_other" },
  { id: "combat_rifle_03", url: "/assets/sound/combat/combat_kar98k_03.mp3", category: "combat_other" },
  { id: "combat_mg_burst_02", url: "/assets/sound/combat/combat_mg42_burst_02.mp3", category: "combat_other" },
  { id: "combat_mg_burst_03", url: "/assets/sound/combat/combat_mg42_burst_03.mp3", category: "combat_other" },
  { id: "combat_panzerfaust_launch_01", url: "/assets/sound/combat/combat_panzerfaust_launch_01.mp3", category: "combat_other" },
  { id: "combat_panzerfaust_impact_01", url: "/assets/sound/combat/combat_panzerfaust_impact_01.mp3", category: "combat_other" },
  { id: "combat_rocket_launch_01", url: "/assets/sound/combat/combat_rocket_launch_01.wav", category: "combat_other" },
  { id: "combat_mortar_launch_04", url: "/assets/sound/combat/combat_mortar_launch_04.mp3", category: "combat_other" },
  { id: "combat_mortar_impact_01", url: "/assets/sound/combat/combat_mortar_impact_01.mp3", category: "combat_other" },
  { id: "combat_artillery_fire_05", url: "/assets/sound/combat/combat_artillery_fire_05.mp3", category: "combat_other" },
  { id: "combat_artillery_landing_01", url: "/assets/sound/combat/combat_artillery_landing_01.mp3", category: "combat_other" },
  { id: "combat_distant_bed_01", url: "/assets/sound/combat/combat_distant_bed_01.mp3", category: "combat_other" },
  { id: "unit_breakthrough_todes_rit_01", url: "/assets/sound/units/units_breakthrough_todes_rit_01.mp3", category: "unit_voice" },
  { id: "unit_breakthrough_koste_es_01", url: "/assets/sound/units/units_breakthrough_koste_es_01.mp3", category: "unit_voice" },
  { id: "countdown_drei", url: "/assets/sound/ui/ui_countdown_drei_01.mp3", category: "ui" },
  { id: "countdown_zwei", url: "/assets/sound/ui/ui_countdown_zwei_01.mp3", category: "ui" },
  { id: "countdown_eins", url: "/assets/sound/ui/ui_countdown_eins_01.mp3", category: "ui" },
  { id: "victory", url: "/assets/sound/ui/ui_victory_01.mp3", category: "ui" },
  { id: "defeat", url: "/assets/sound/ui/ui_defeat_01.mp3", category: "ui" },
]);

/**
 * Pick a notice sound id from a server `Notice` message text, or null when
 * there is no matching voice line.
 */
export function noticeSoundId(msg) {
  const m = (msg || "").toLowerCase();
  if (m.includes("under_attack") || m.includes("under attack")) return "notice_under_attack";
  if (m.includes("supply") || m.includes("depot")) return "notice_supply";
  if (m.includes("steel")) return "notice_steel";
  if (m.includes("oil")) return "notice_oil";
  if (m.includes("cannot build") || m.includes("can't build") || m.includes("blocked")) {
    return "notice_cannot_build";
  }
  if (m.includes("out of range") || m.includes("too far")) return "notice_out_of_range";
  return null;
}
