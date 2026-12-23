import path from "node:path";

export function buildClientPerfWorkloads(env = process.env) {
  const incidentReplaySource = env.RTS_CLIENT_PERF_INCIDENT_REPLAY
    ? path.resolve(env.RTS_CLIENT_PERF_INCIDENT_REPLAY)
    : null;
  const requestedShadowMode = String(env.RTS_CLIENT_PERF_SHADOW_MODE || "").toLowerCase();
  const validShadowModes = ["none", "terrain", "full"];
  if (requestedShadowMode && !validShadowModes.includes(requestedShadowMode)) {
    throw new Error(`RTS_CLIENT_PERF_SHADOW_MODE must be one of ${validShadowModes.join(", ")}.`);
  }
  const shadowMode = requestedShadowMode
    || (env.RTS_CLIENT_PERF_DETAILED_SHADOWS === "1" ? "full" : "terrain");
  const uncappedPresentationsEnabled = env.RTS_CLIENT_PERF_UNCAPPED === "1";
  const gpuCompletePresentationsEnabled = env.RTS_CLIENT_PERF_GPU_COMPLETE === "1";
  const experimentalGraphicsQuery = env.RTS_CLIENT_PERF_EXPERIMENTAL_GRAPHICS === "1" ? "&rtsExperimentalGraphics=1" : "";
  if (gpuCompletePresentationsEnabled && !uncappedPresentationsEnabled) {
    throw new Error("RTS_CLIENT_PERF_GPU_COMPLETE requires RTS_CLIENT_PERF_UNCAPPED=1.");
  }

  return Object.freeze([
    {
      id: "vehicle-wall-stress",
      description: "No-fog dev scenario with 15 tanks moving through a wall chokepoint.",
      kind: "devScenario",
      url: "/dev/scenarios?id=scout_car_wall_chokepoint&unit=tank&count=15",
    },
    {
      id: "selected-unit-hud-stress",
      description: "No-fog dev scenario with four selected tanks to exercise HUD and selection overlays.",
      kind: "devScenario",
      url: "/dev/scenarios?id=scout_car_snaking_corridor&unit=tank&count=4",
      setup: {
        selectFirstEntities: 4,
        minSelectedCount: 1,
      },
    },
    {
      id: "fixed-roster-hellhole-stream",
      description: "Client-only playback of Player 1's 2v2 Hellhole projection at the authored 30 Hz cadence.",
      kind: "snapshotStream",
      url: `/?snapshotStream=fixed-roster-hellhole${experimentalGraphicsQuery}`,
      setup: {
        snapshotStreamId: "fixed-roster-hellhole",
        snapshotStreamFrameCount: 900,
        snapshotStreamPlayerId: 1,
        snapshotStreamSpectator: false,
        snapshotStreamTeamIds: Object.freeze([1, 2, 1, 2]),
        snapshotStreamVisibilityTileCount: 126 * 126,
        shadowMode,
        castShadowsEnabled: shadowMode !== "none",
        projectedUnitShadowsEnabled: shadowMode === "full",
        gpuShadowTimingEnabled: env.RTS_CLIENT_PERF_GPU_TIMING === "1",
        uncappedPresentationsEnabled,
        gpuCompletePresentationsEnabled,
        waitForMinEntities: 392,
        resetPerfAfterSetup: true,
      },
    },
    {
      id: "fixed-roster-hellhole-integrated",
      description: "Opt-in live Lab view with the authoritative Hellhole server and Pixi client in tandem.",
      kind: "labScenario",
      defaultEnabled: false,
      url: "/lab?room=client-perf-hellhole&map=Classic&scenario=fixed-roster-hellhole",
      setup: {
        liveLabScenario: {
          scenarioId: "fixed-roster-hellhole",
          mapWidth: 126,
          mapHeight: 126,
          projectedEntityCount: 484,
          // 480 initial entities plus up to four planes. Two 900-tick legs dip to 469 before respawns.
          minimumProjectedEntityCount: 469,
        },
        waitForMinEntities: 469,
        resetPerfAfterSetup: true,
      },
    },
    ...(incidentReplaySource ? [{
      id: "incident-120-commander-endgame",
      description: "Paused Commander-perspective replay at the 244-entity late-game render incident.",
      kind: "replayArtifact",
      source: incidentReplaySource,
      replayName: "incident-120-commander-endgame",
      url: "/?replayArtifact=incident-120-commander-endgame",
      setup: {
        visionSelectionPlayerId: 8,
        setRoomTimeSpeed: 8,
        waitRoomTimeTo: 29643,
        roomTimeWaitTimeoutMs: 90000,
        setRoomTimeSpeedAfterWait: 0,
        waitForMinEntities: 240,
        entityWaitTimeoutMs: 30000,
        resetPerfAfterSetup: true,
      },
    }] : []),
  ]);
}

export function defaultClientPerfWorkloads(workloads = buildClientPerfWorkloads()) {
  return Object.freeze(workloads.filter((workload) => workload.defaultEnabled !== false));
}
