#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const clientSrc = path.join(repoRoot, "client/src");

const AREA_BY_FILE = new Map(Object.entries({
  "main.js": "app-shell",
  "app.js": "app-shell",
  "countdown_battlefield.js": "app-shell",
  "countdown_preparation.js": "app-shell",
  "match_startup.js": "app-shell",
  "lobby_settings_context.js": "app-shell",
  "beta_badge.js": "app-shell",
  "version_guard.js": "app-shell",
  "birthday_banner_composition.js": "app-shell",
  "match.js": "app-shell",
  "ai_diagnostics_panel.js": "app-shell",
  "match_command_issuer.js": "app-shell",
  "match_startup_inbox.js": "app-shell",
  "prediction_runtime_startup.js": "app-shell",
  "match_cursor_capture.js": "app-shell",
  "match_hud.js": "app-shell",
  "match_lab_tools.js": "app-shell",
  "match_combat_audio.js": "app-shell",
  "match_selection_audio.js": "app-shell",
  "match_ability_audio.js": "app-shell",
  "match_notice_presenter.js": "app-shell",
  "match_room_time.js": "app-shell",
  "match_pointer_lock_diagnostics.js": "app-shell",
  "match_live_pause.js": "app-shell",
  "client_perf_report.js": "app-shell",
  "client_performance_window.js": "app-shell",
  "match_net_reporter.js": "app-shell",
  "match_observer_diagnostics.js": "app-shell",
  "match_settings_context.js": "app-shell",
  "match_settings_toggles.js": "app-shell",
  "match_auto_spectator.js": "app-shell",
  "match_ground_decal_sync.js": "app-shell",
  "spectator_controls_panel.js": "app-shell",
  "auto_spectator.js": "app-shell",
  "match_health.js": "app-shell",
  "frame_profiler.js": "app-shell",
  "stress_test_camera.js": "app-shell",
  "stress_test.js": "app-shell",
  "stress_test_profile.js": "app-shell",
  "frame_recovery.js": "app-shell",
  "match_fixed_capture.js": "app-shell",
  "match_perf_benchmark.js": "app-shell",
  "visual_clock.js": "app-shell",
  "frame_entity_views.js": "app-shell",
  "observer_analysis_army_value.js": "app-shell",
  "observer_analysis_overlay.js": "app-shell",
  "observer_analysis_preferences.js": "app-shell",
  "observer_analysis_research.js": "app-shell",
  "observer_analysis_resources.js": "app-shell",
  "observer_analysis_rows.js": "app-shell",
  "observer_analysis_signatures.js": "app-shell",
  "floating_panel_positioner.js": "app-shell",
  "live_pause_overlay.js": "app-shell",
  "replay_controls.js": "app-shell",
  "replay_seek_notice.js": "app-shell",
  "replay_seek_overlay.js": "app-shell",
  "room_time_panel.js": "app-shell",
  "replay_viewer.js": "app-shell",
  "lab_control_policy.js": "app-shell",
  "control_policy_projection.js": "app-shell",
  "room_capabilities.js": "app-shell",
  "visual_profiles.js": "app-shell",
  "camera_view_selection.js": "app-shell",
  "default_zoom_control.js": "ui",
  "chat_size_control.js": "ui",
  "launch_url.js": "app-shell",
  "interact_bridge.js": "app-shell",
  "interact_game_bridge.js": "app-shell",
  "interact_selection.js": "app-shell",
  "clean_presentation.js": "app-shell",
  "map_editor_app.js": "app-shell",
  "map_editor_minimap_preview.js": "app-shell",
  "map_editor_interact_bridge.js": "app-shell",
  "map_editor_viewport.js": "app-shell",
  "map_editor_resource_patches.js": "app-shell",
  "map_editor_presentation.js": "app-shell",
  "map_editor_terrain_preview.js": "app-shell",
  "map_preview_bridge.js": "app-shell",

  "state.js": "model",
  "state_runtime_reset.js": "model",
  "state_auto_build.js": "model",
  "state_firing_reveal.js": "model",
  "state_control_groups.js": "model",
  "state_selection.js": "model",
  "state_queries.js": "model",
  "state_ground_decals.js": "model",
  "state_interpolation.js": "model",
  "state_vehicle_hits.js": "model",
  "state_visual_effects.js": "model",
  "weapon_recoil_cycle.js": "model",
  "apm_tracker.js": "model",
  "client_intent.js": "model",
  "command_interaction.js": "model",
  "command_budget.js": "model",
  "command_composer.js": "model",
  "prediction_controller.js": "model",
  "prediction_compatibility.js": "model",
  "prediction_frame.js": "model",
  "sim_wasm_adapter.js": "model",
  "prediction_settings.js": "platform",
  "preferred_color_settings.js": "platform",
  "preferred_color_control.js": "ui",
  "unit_range_settings.js": "platform",
  "health_bar_settings.js": "platform",
  "graphics_settings.js": "platform",
  "exclusive_fullscreen_settings.js": "platform",

  "net.js": "transport",
  "snapshot_stream_net.js": "transport",
  "protocol.js": "transport",
  "protocol_constants.js": "transport",
  "protocol_frame.js": "transport",
  "protocol_snapshot.js": "transport",
  "protocol_snapshot_delivery.js": "transport",
  "protocol_snapshot_events.js": "transport",
  "protocol_snapshot_trails.js": "transport",
  "protocol_snapshot_trenches.js": "transport",
  "protocol_snapshot_ability_state.js": "transport",
  "lab_client.js": "transport",
  "map_editor_handoff.js": "transport",
  "report_window_aggregate.js": "platform",

  "config.js": "rules-mirror",

  "hud.js": "ui",
  "hud_ability_affordance.js": "ui",
  "hud_ability_descriptor.js": "ui",
  "hud_command_dom.js": "ui",
  "hud_command_layout.js": "ui",
  "hud_command_card.js": "ui",
  "hud_inspection_card.js": "ui",
  "hud_command_card_contexts.js": "ui",
  "hud_train_card_helpers.js": "ui",
  "hud_shop_card.js": "ui",
  "hud_shop_tooltip.js": "ui",
  "hud_control_groups.js": "ui",
  "hud_resources.js": "ui",
  "hud_selection_panel.js": "ui",
  "hud_carried_items.js": "ui",
  "hud_unit_commands.js": "ui",
  "hud_worker_commands.js": "ui",
  "hotkey_editor.js": "ui",
  "hotkey_profiles.js": "ui",
  "lobby.js": "ui",
  "birthday_banner.js": "ui",
  "lobby_map_selector.js": "ui",
  "lobby_browser_view.js": "ui",
  "lobby_view.js": "ui",
  "match_history.js": "ui",
  "resource_icons.js": "ui",
  "status_badge.js": "ui",
  "minimap.js": "ui",
  "minimap_commands.js": "ui",
  "minimap_items.js": "ui",
  "minimap_point_preview.js": "ui",
  "minimap_capture.js": "ui",
  "minimap_icon_image.js": "ui",
  "minimap_unit_icons.js": "ui",
  "minimap_models.js": "ui",
  "minimap_model_frames.js": "ui",
  "minimap_road_layer.js": "ui",
  "minimap_forest_layer.js": "ui",
  "minimap_terrain.js": "ui",
  "minimap_alerts.js": "ui",
  "minimap_targeting.js": "ui",
  "minimap_formation.js": "ui",
  "branch_staging.js": "ui",
  "lab_catalog.js": "ui",
  "lab_spawn_catalog.js": "ui",
  "lab_scenario_authoring.js": "ui",
  "lab_scenario_authoring_flow.js": "ui",
  "lab_panel.js": "ui",
  "lab_tool_detail.js": "ui",
  "lab_panel_window.js": "ui",
  "map_editor_brush_controls.js": "ui",
  "map_editor_location_resources.js": "ui",
  "map_editor_panel.js": "ui",
  "map_editor_symmetry_picker.js": "ui",
  "map_editor_preview_button.js": "ui",
  "map_editor_panel_workflow.js": "ui",
  "map_editor_terrain_controls.js": "ui",
  "map_editor_terrain_palette.js": "ui",
  "map_editor_sun_controls.js": "ui",
  "map_editor_stalingrad_sun.js": "ui",
  "map_editor_elevation_controls.js": "ui",
  "map_editor_session.js": "ui",
  "map_editor_doodads.js": "ui",
  "panel_touch_activation.js": "ui",
  "settings_container.js": "ui",
  "settings_panels.js": "ui",
  "minimap_size_control.js": "ui",
  "tab_menu.js": "ui",
  "chat_overlay.js": "ui",
  "scoreboard.js": "ui",

  "replay_camera_input.js": "input",

  "bootstrap.js": "platform",
  "analytics_consent.js": "platform",
  "audio.js": "platform",
  "audio_spatial.js": "platform",
  "sound_manifest.js": "platform",
  "combat_audio.js": "platform",
  "alerts.js": "platform",
  "fog.js": "platform",
  "camera.js": "platform",
  "camera_projection.js": "platform",
  "camera_tilt.js": "platform",
  "map_editor_launch.js": "platform",
  "map_preview_launch.js": "platform",
  "stress_test_launch.js": "platform",
}));

const AREA_PREFIXES = [
  ["map_authoring/", "ui"],
  ["config/", "rules-mirror"],
  ["config_", "rules-mirror"],
  ["presentation/", "presentation"],
  ["renderer/", "renderer"],
  ["input/", "input"],
];

const ALLOWED_CROSS_AREA_IMPORTS = new Map(Object.entries({
  "minimap.js -> input/two_stage_target.js": "Viewport and minimap share two-stage target gesture state.",
  "minimap_commands.js -> input/two_stage_target.js": "Viewport and minimap share Vector Field command construction and direction validation.",
  "net.js -> report_window_aggregate.js": "Net Report Phase 1 shares bounded report-window aggregation with client perf and command diagnostics.",
  "prediction_controller.js -> report_window_aggregate.js": "Net Report Phase 2 reuses the bounded report-window helper for command milestone diagnostics.",
  "minimap_commands.js -> input/artillery_targeting.js": "Minimap command targeting shares the pure artillery target-lock predictor with viewport input so local feedback matches server locking.",
  "minimap.js -> input/support_weapon_setup_targeting.js": "Minimap and viewport setup targeting share the same pure AT-gun convergence, parallel, and fan curves so preview and issued facing agree.",
  "renderer/backend_bundle.js -> camera.js": "The selected Pixi bundle owns construction of its orthographic semantic camera.",
  "renderer/upright_unit_sprite.js -> camera_tilt.js": "Experimental body quads invert the same ground homography while retaining layer ownership.",
  "renderer/map_tilt.js -> camera_tilt.js": "The battlefield mesh and semantic picking share the same pure ground-plane homography.",
  "renderer/pixi_compatibility_adapter.js -> presentation/submission.js": "The Pixi backend returns the renderer-neutral asynchronous presentation lifecycle result.",
  "renderer/pixi_compatibility_adapter.js -> presentation/grid_snapshot.js": "The Pixi owner materializes cloneable revisioned grid records into private staging buffers.",
  "renderer/pixi_compatibility_adapter.js -> presentation/projection_record.js": "The Pixi owner reconstructs private orthographic queries from the plain RendererProjectionV2 record.",
  "renderer/worker_messages.js -> presentation/frame.js": "The future worker wire pins and validates the renderer-neutral presentation and static-map versions.",
  "renderer/worker_messages.js -> map_editor_presentation.js": "The worker host pins the detached Map Editor presentation version before cloning it across the boundary.",
  "renderer/map_editor_worker_renderer.js -> map_editor_presentation.js": "The worker-owned Pixi Map Editor renderer validates the detached editor record it consumes.",
  "renderer/forest_fit.js -> map_authoring/forests.js": "Tilted forest placement reuses the pure brush ownership check to preserve manually positioned trees.",
  "renderer/map_editor_worker_renderer.js -> map_authoring/layers.js": "The Map Editor worker consumes the pure shared UI/CLI layer vocabulary to classify presentation-only visibility without importing editor state.",
  "renderer/pixi_worker_host.js -> presentation/submission.js": "The sole main-thread Pixi host exposes the renderer-neutral asynchronous presentation lifecycle.",
  "renderer/rigs/animation.js -> weapon_recoil_cycle.js": "The visual rig samples the same pure recoil curve for the shorter hull cycle.",
  "presentation/projection_record.js -> camera_projection.js": "RendererProjectionV2 reconstruction reuses the pure projection math used by the semantic camera.",
}));

const ALLOWED_PROTOTYPE_GRAFTS = new Set([
  "input/index.js:Input",
  "renderer/index.js:Renderer",
]);

const FORBIDDEN_MATCH_LAB_IMPORTS = new Set([
  "lab_client.js",
  "lab_panel.js",
]);

const FORBIDDEN_PRESENTATION_IMPORT_AREAS = new Set(["transport", "ui", "renderer"]);
const PIXI_WORKER_PRIVATE_MODULES = new Set([
  "renderer/index.js",
  "renderer/pixi_compatibility_adapter.js",
  "renderer/map_editor_worker_renderer.js",
  "renderer/worker_environment.js",
]);
const forbiddenPresentationRuntimeRe = /\b(?:PIXI|WebSocket|GameState|ClientIntent)\b/;

// Phase 6 client-boundary ratchet: these are the cleanup-phase byte counts for
// the largest modules. Future growth should either extract a focused helper or
// update this table with the phase-specific reason.
const LARGE_FILE_BASELINES = new Map(Object.entries({
  // Tank Trap Phase 5 extends placement feedback to draw multi-site line previews.
  "renderer/feedback.js": 46994,
  // Lab MVP Phase 5 injects explicit lab control policy into command-card context.
  "hud.js": 44208,
  // Hotspot Cleanup Phase 6 extracted GameState query and visual-effect helpers.
  // Death decals add a narrow browser-local decal queue owned by GameState.
  // WASM display progress replaces the parallel JS calculator with sparse baseline-validated
  // progress patches composed at GameState's existing display-overlay seam.
  "state.js": 32107, // Prune visible hull hits and attach the sampled display value.
  // Lab MVP2 Phase 5 routes lab setup-tool cancellation through the input controller.
  // Shop delivery preview logic lives in a focused input collaborator.
  "input/index.js": 40954,
  // Visual Experimentation Phase 1 injects local lab visual profile state for renderer-only samples.
  // Interact Phase 6 adds only the public fixed-capture lifecycle seam; its state machine lives
  // in match_fixed_capture.js so Match retains renderer/rAF ownership without absorbing the logic.
  // Render3D Phase 4 replaces direct Pixi construction with one injected selected-backend bundle.
  // Windows exclusive fullscreen adds only the injected preference/autolock handoff at the Match
  // seam; native display-mode and raw-input ownership remain isolated in the Tauri shell.
  // WASM display progress keeps its runtime alive independently of the pose preference and
  // coordinates authoritative reconcile, pause freezing, and authoritative-only fallback.
  // Perspective decal swaps add only a narrow empty-repair completion callback; hydration and
  // surface ownership remain isolated in the renderer and decal sync modules.
  // Replay resource history adds one injected diagnostic listener and symmetric teardown.
  "match.js": 50983, // Inject renderer-authored minimap animation alongside its cached icon loader.
  // Artillery minimap markers add a compact visual-only firing event.
  "protocol.js": 45366,
  // Protocol cleanup split compact snapshot decoding behind protocol.js.
  // Entrenchment Phase 3 adds the occupiedTrenchId slot; Panzerfaust reserves compact events.
  // Append team-private chosenDao (slot 49) and accept compact v60.
  // Tournament Grounds appends its team-private entrant count and accepts compact v61.
  // Proven Grounds adds bounded team-private training plans at slot 51.
  // Dynamic Lab seat factions add a validated public identity projection.
  // v71 adds Shield cast-time HP/lifetime maxima to the existing ability-object decoder.
  "protocol_snapshot.js": 25247,
  // Lab MVP Phase 5 lets command descriptors ask the injected policy which owner is controllable.
  // Point adds a tank hotkey catalog sample and delegates its descriptor to hud_unit_commands.
  // Proven Grounds dispatches its descriptors to the separate training card module.
  // Shop submenu composition stays here; its layout and eligibility live in hud_shop_card.js.
  // Passive projection lives in hud_inspection_card.js; keep research status in shared layout.
  "hud_command_card.js": 30000,
  // Interact Phase 6 centralizes renderer visual-clock fallback so extracted draw modules
  // share the injected clock without each growing its own compatibility expression.
  "renderer/shared.js": 28217,
  // Render Lag Phase 3 lets the observer Army Value tab consume frame-local entity views.
  "observer_analysis_overlay.js": 28009,
  "audio.js": 27339,
}));

const FORBIDDEN_GAMESTATE_INTENT_SHIMS = [
  "commandTarget",
  "placement",
  "commandCardMode",
  "attackTargetPreview",
  "resourceMiningPreview",
  "antiTankGunSetupPreview",
  "abilityTargetPreview",
  "liveCommandFeedback",
  "activeLabTool",
  "openWorkerBuildMenu",
  "closeCommandCardMenu",
  "beginPlacement",
  "updatePlacement",
  "endPlacement",
  "beginCommandTarget",
  "endCommandTarget",
  "holdCommandTarget",
  "issueCommandTarget",
  "releaseCommandTargetKey",
  "releaseCommandTargetShift",
  "beginLabTool",
  "cancelLabTool",
  "updateResourceMiningPreview",
  "updateAttackTargetPreview",
  "updateAntiTankGunSetupPreview",
  "updateAbilityTargetPreview",
];

// Render3D Phase 1.75 raw-camera ratchet. Orthographic representation stays private to the
// camera and named Pixi adapters; shared consumers use only semantic camera operations.
const PRIVATE_RAW_CAMERA_ADAPTERS = new Set([
  "camera.js",
  "camera_projection.js",
  "map_editor_viewport.js",
  "map_editor_presentation.js",
  "renderer/index.js",
  "renderer/map_editor_presentation_adapter.js",
  "renderer/map_editor_worker_renderer.js",
]);

const rawCameraRepresentationRe = /\b(?:(?:this|match)\.)?(?:camera|cam)(?:\?\.|\.)(?:x|y|zoom|viewW|viewH|worldW|worldH|centerOn|setZoom|setView|setBounds)\b/g;

const importRe = /\bimport\s+(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g;
const prototypeGraftRe = /\bObject\.assign\s*\(\s*([A-Za-z_$][\w$]*)\.prototype\s*,/g;

const failures = [];
const warnings = [];

const files = listJsFiles(clientSrc);
const fileSet = new Set(files);
const modules = new Map();

for (const file of files) {
  const abs = path.join(clientSrc, file);
  const source = fs.readFileSync(abs, "utf8");
  const area = classify(file);
  if (!area) {
    failures.push(`${file}: missing client architecture area classification`);
  }
  modules.set(file, {
    file,
    area,
    bytes: Buffer.byteLength(source, "utf8"),
    imports: parseImports(source, file),
    prototypeGrafts: parsePrototypeGrafts(source, file),
    fanIn: 0,
  });
  checkLargeFileBaseline(file, source);
  checkForbiddenGameStateIntentShims(file, source);
  checkForbiddenGameStateControlPolicy(file, source);
  checkRawCameraRepresentation(file, source);
  checkRoomCapabilityParser(file, source);
  checkRigOnlyUnitVisuals(file, source);
  checkPresentationBoundary(file, source);
  checkMatchRendererSeam(file, source);
  checkPixiWorkerOwnership(file, source);
}

const clientIndexSource = fs.readFileSync(path.join(repoRoot, "client/index.html"), "utf8");
if (/pixi(?:\.min)?\.js/i.test(clientIndexSource)) {
  failures.push("client/index.html: Pixi must load only inside the module render worker");
}

for (const mod of modules.values()) {
  for (const specifier of mod.imports) {
    if (!specifier.startsWith(".")) continue;
    const resolved = resolveImport(mod.file, specifier);
    if (!resolved) {
      failures.push(`${mod.file}: cannot resolve import ${JSON.stringify(specifier)}`);
      continue;
    }
    if (!fileSet.has(resolved)) {
      failures.push(`${mod.file}: import ${JSON.stringify(specifier)} resolves outside client/src JS modules (${resolved})`);
      continue;
    }
    modules.get(resolved).fanIn += 1;
    checkImport(mod.file, resolved);
  }

  for (const className of mod.prototypeGrafts) {
    const key = `${mod.file}:${className}`;
    if (!ALLOWED_PROTOTYPE_GRAFTS.has(key)) {
      failures.push(`${mod.file}: unexpected Object.assign(${className}.prototype, ...) facade graft`);
    }
  }
}

emitMetrics();

if (warnings.length > 0) {
  console.warn("\nclient architecture warnings:");
  for (const warning of warnings) console.warn(`  - ${warning}`);
}

if (failures.length > 0) {
  console.error("\nclient architecture check failed:");
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log("\nclient architecture check passed");

function classify(file) {
  for (const [prefix, area] of AREA_PREFIXES) {
    if (file.startsWith(prefix)) return area;
  }
  return AREA_BY_FILE.get(file) ?? null;
}

function listJsFiles(dir) {
  const out = [];
  walk(dir, "");
  return out.sort();

  function walk(absDir, relDir) {
    for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
      const abs = path.join(absDir, entry.name);
      if (entry.isDirectory()) {
        walk(abs, rel);
      } else if (entry.isFile() && entry.name.endsWith(".js")) {
        out.push(rel);
      }
    }
  }
}

function parseImports(source) {
  const imports = [];
  for (const match of source.matchAll(importRe)) {
    imports.push(match[1]);
  }
  return imports;
}

function parsePrototypeGrafts(source) {
  const grafts = [];
  for (const match of source.matchAll(prototypeGraftRe)) {
    grafts.push(match[1]);
  }
  return grafts;
}

function checkLargeFileBaseline(file, source) {
  const baseline = LARGE_FILE_BASELINES.get(file);
  if (baseline == null) return;
  const bytes = Buffer.byteLength(source, "utf8");
  if (bytes > baseline) {
    failures.push(`${file}: ${bytes} bytes exceeds large-file baseline ${baseline}; extract a focused helper or update the ratchet with a reason`);
  }
}

function checkForbiddenGameStateIntentShims(file, source) {
  for (const name of FORBIDDEN_GAMESTATE_INTENT_SHIMS) {
    const directStateRe = new RegExp(`(?:\\bstate|\\bthis\\.state)(?:\\.${name}\\b|\\?\\.${name}\\b)`);
    if (directStateRe.test(source)) {
      failures.push(`${file}: forbidden GameState intent shim reference ${name}; use injected ClientIntent or a narrow view model`);
    }
  }
}

function checkForbiddenGameStateControlPolicy(file, source) {
  if (/(?:\bstate|\bthis\.state)(?:\.controlPolicy\b|\?\.controlPolicy\b)/.test(source)) {
    failures.push(
      `${file}: forbidden GameState controlPolicy discovery; inject the read-only policy projection explicitly`,
    );
  }
}

function checkRawCameraRepresentation(file, source) {
  const references = [...source.matchAll(rawCameraRepresentationRe)].map((match) => match[0]);
  if (references.length === 0) return;
  if (PRIVATE_RAW_CAMERA_ADAPTERS.has(file)) return;
  failures.push(
    `${file}: raw camera representation ${[...new Set(references)].join(", ")}; use semantic camera operations`,
  );
}

function checkRoomCapabilityParser(file, source) {
  if (file !== "room_capabilities.js") return;
  const forbidden = [
    ["devWatch", "dev-watch route identity"],
    ["replayViewer", "replay-viewer shell identity"],
    ["startPayload?.replay", "replay start metadata"],
    ["startPayload.replay", "replay start metadata"],
    ["debugMode", "legacy debug-mode flag"],
  ];
  for (const [needle, label] of forbidden) {
    if (source.includes(needle)) {
      failures.push(`${file}: room capabilities must read startPayload.capabilities/diagnostics, not ${label}`);
    }
  }
}

function checkRigOnlyUnitVisuals(file, source) {
  if (file === "renderer/units.js") {
    const forbidden = [
      ["new PIXI.Graphics", "direct Pixi graphics allocation"],
      ["PIXI.Graphics", "direct Pixi graphics access"],
      ["drawPolygon", "procedural polygon drawing"],
      ["drawCircle", "procedural circle drawing"],
      ["drawRect", "procedural rectangle drawing"],
      ["beginFill", "procedural fill drawing"],
      ["lineStyle", "procedural stroke drawing"],
      ["_slot(", "direct renderer graphics pool access"],
      ["renderRigLegacyComparison", "legacy comparison renderer"],
      ["createLegacyUnitPartCapture", "legacy part capture"],
      ["LEGACY_PARTS", "legacy part metadata"],
      ["partCapture", "migration part-capture hook"],
      ["skipLiveRig", "live rig bypass flag"],
      ["skipRigComparison", "comparison bypass flag"],
    ];
    for (const [needle, label] of forbidden) {
      if (source.includes(needle)) {
        failures.push(`${file}: unit visuals must route through SVG rigs, found ${label}`);
      }
    }
  }

  if (file === "renderer/rigs/runtime.js") {
    const forbidden = [
      ["renderRigLegacyComparison", "legacy comparison renderer"],
      ["_rigComparisonPool", "legacy comparison pool"],
      ["skipRigComparison", "comparison bypass flag"],
    ];
    for (const [needle, label] of forbidden) {
      if (source.includes(needle)) {
        failures.push(`${file}: rig runtime must not keep migration comparison plumbing, found ${label}`);
      }
    }
  }
}

function checkPresentationBoundary(file, source) {
  if (!file.startsWith("presentation/")) return;
  const match = source.match(forbiddenPresentationRuntimeRe);
  if (match) {
    failures.push(`${file}: presentation boundary must not reference mutable/runtime internal ${match[0]}`);
  }
}

function checkMatchRendererSeam(file, source) {
  if (file === "frame_recovery.js") {
    const calls = source.match(/match\.renderer\.render\([^\n]*/g) || [];
    if (calls.length !== 1 || calls[0] !== "match.renderer.render(presentationFrame));") {
      failures.push(`${file}: Match frame orchestration must have exactly one backend render(presentationFrame) seam`);
    }
    if (source.includes("consumePendingGroundDecals")) {
      failures.push(`${file}: frame orchestration must reconcile decal queues before assembly, not use the legacy renderer consumer`);
    }
  }
  if (file === "match.js") {
    for (const forbidden of ["this.renderer.drawSelectionBox", "this.renderer.buildStaticMap"]) {
      if (source.includes(forbidden)) failures.push(`${file}: backend operation ${forbidden} bypasses render(frame)`);
    }
  }
}

function checkPixiWorkerOwnership(file, source) {
  const workerOwned = file === "renderer/pixi_render_worker.js" || file === "renderer/index.js";
  if (source.includes("Renderer.create(") && !["renderer/pixi_render_worker.js", "renderer/index.js"].includes(file)) {
    failures.push(`${file}: only the module render worker may construct the Pixi Renderer`);
  }
  if (source.includes("new PIXI.Application") && file !== "renderer/index.js") {
    failures.push(`${file}: Pixi Application allocation must stay in the worker-owned renderer module`);
  }
  if ((source.includes("WebGPU") || source.includes("webgpu")) && file.startsWith("renderer/pixi")) {
    failures.push(`${file}: Pixi worker path must not initialize, probe, or fall back to WebGPU`);
  }
  if (file === "renderer/backend_bundle.js" && !source.includes("pixi_worker_host.js")) {
    failures.push(`${file}: default Pixi backend must be the sole module-worker host`);
  }
  if (file === "renderer/pixi_compatibility_adapter.js" && source.includes("static async create")) {
    failures.push(`${file}: compatibility adapter must not retain a main-thread construction path`);
  }
  if (workerOwned && source.includes('preference: "webgpu"')) {
    failures.push(`${file}: worker-owned Pixi renderer must force WebGL`);
  }
}

function resolveImport(fromFile, specifier) {
  const fromDir = path.dirname(fromFile);
  let resolved = path.normalize(path.join(fromDir, specifier)).split(path.sep).join("/");
  if (!resolved.endsWith(".js")) resolved = `${resolved}.js`;
  if (resolved.startsWith("../") || path.isAbsolute(resolved)) return null;
  return resolved;
}

function checkImport(fromFile, toFile) {
  if (fromFile === "match.js" && FORBIDDEN_MATCH_LAB_IMPORTS.has(toFile)) {
    failures.push(`${fromFile} -> ${toFile}: Match must receive lab UI/services through app-shell dependency injection`);
    return;
  }
  if (PIXI_WORKER_PRIVATE_MODULES.has(toFile) && fromFile !== "renderer/pixi_render_worker.js") {
    failures.push(`${fromFile} -> ${toFile}: Pixi runtime modules are private to the module render worker`);
    return;
  }

  const from = modules.get(fromFile);
  const to = modules.get(toFile);
  if (!from?.area || !to?.area) return;
  if (from.area === "presentation" && FORBIDDEN_PRESENTATION_IMPORT_AREAS.has(to.area)) {
    failures.push(`${fromFile} -> ${toFile}: presentation may not import ${to.area} internals`);
    return;
  }
  if (toFile === "protocol.js" || toFile === "config.js") return;
  if (from.area === "app-shell") return;
  if (from.area === to.area) return;

  const key = `${fromFile} -> ${toFile}`;
  const reason = ALLOWED_CROSS_AREA_IMPORTS.get(key);
  if (!reason) {
    failures.push(`${key}: ${from.area} may not import ${to.area} without an allowlist reason`);
    return;
  }
  if (from.area === "model" && to.area === "input") {
    warnings.push(`${key}: grandfathered model -> input dependency: ${reason}`);
  }
}

function emitMetrics() {
  const rows = [...modules.values()]
    .map((mod) => ({
      file: mod.file,
      area: mod.area ?? "unclassified",
      bytes: mod.bytes,
      fanIn: mod.fanIn,
      fanOut: mod.imports.filter((specifier) => specifier.startsWith(".")).length,
    }))
    .sort((a, b) => b.bytes - a.bytes || a.file.localeCompare(b.file));

  console.log("client architecture baseline:");
  console.log("  largest files:");
  for (const row of rows.slice(0, 10)) {
    console.log(`    ${row.file.padEnd(28)} ${String(row.bytes).padStart(6)} bytes  fan-in ${String(row.fanIn).padStart(2)}  fan-out ${String(row.fanOut).padStart(2)}  ${row.area}`);
  }

  console.log("  highest fan-in:");
  for (const row of [...rows].sort((a, b) => b.fanIn - a.fanIn || a.file.localeCompare(b.file)).slice(0, 10)) {
    console.log(`    ${row.file.padEnd(28)} fan-in ${String(row.fanIn).padStart(2)}  fan-out ${String(row.fanOut).padStart(2)}  ${row.area}`);
  }

  console.log("  highest fan-out:");
  for (const row of [...rows].sort((a, b) => b.fanOut - a.fanOut || a.file.localeCompare(b.file)).slice(0, 10)) {
    console.log(`    ${row.file.padEnd(28)} fan-out ${String(row.fanOut).padStart(2)}  fan-in ${String(row.fanIn).padStart(2)}  ${row.area}`);
  }
}
