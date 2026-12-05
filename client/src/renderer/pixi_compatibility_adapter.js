import { KIND, WEAPON_KIND, isResource } from "../protocol.js";
import { PRESENTATION_OUTCOME, immediatePresentationSubmission } from "../presentation/submission.js";
import { copyGridSnapshotInto } from "../presentation/grid_snapshot.js";
import { createRendererProjectionQueries } from "../presentation/projection_record.js";

export const PIXI_LEGACY_READ_ALLOWLIST = Object.freeze([
  Object.freeze({ id: "state.resources.oil", reviewTrigger: "a Pixi DTO closure needs the low-oil cue" }),
  Object.freeze({ id: "state._curById", reviewTrigger: "a pose DTO or effect needs normalized current poses" }),
  Object.freeze({ id: "state._prevById", reviewTrigger: "a pose DTO or effect needs normalized previous poses" }),
  Object.freeze({ id: "state.weaponRecoil", reviewTrigger: "an effect needs normalized recoil data" }),
  Object.freeze({ id: "state.weaponRecoilPhase", reviewTrigger: "an effect needs normalized recoil data" }),
  Object.freeze({ id: "state.weaponRecoilKind", reviewTrigger: "authored recoil art is weapon-specific" }),
  Object.freeze({ id: "match.renderClock", reviewTrigger: "the existing Pixi capture path changes" }),
  Object.freeze({ id: "match.frameProfiler", reviewTrigger: "measurement needs backend-neutral metrics" }),
  Object.freeze({ id: "match.visualProfile.unitOverrides", reviewTrigger: "a playtest needs representative visuals" }),
  Object.freeze({ id: "match.visualProfile.frameStripOverrides", reviewTrigger: "a playtest needs representative visuals" }),
  Object.freeze({ id: "match.visualProfile.shorelineTechnique", reviewTrigger: "a Lab shoreline study compares transition materials" }),
  Object.freeze({ id: "match.visualProfile.grassTechnique", reviewTrigger: "a Lab grass survey needs animated material comparison" }),
  Object.freeze({ id: "match.visualProfile.terrainPreviewReveal", reviewTrigger: "a terrain matrix needs fog-free material review" }),
  Object.freeze({ id: "match.presentationAssembler.staticMap", reviewTrigger: "A detached static-map consumer needs a shared DTO" }),
]);

const FEEDBACK_ARRAY_TYPES = Object.freeze({
  command: "commandFeedback",
  escapeTrail: "escapeTrails",
  smokeCanister: "smokeCanisters",
  mortarLaunch: "mortarLaunches",
  mortarShell: "mortarShells",
  mortarTarget: "mortarTargets",
  mortarImpact: "mortarImpacts",
  artilleryTarget: "artilleryTargets",
  artilleryLaunch: "artilleryLaunches",
  artilleryImpact: "artilleryImpacts",
  panzerfaustShot: "panzerfaustShots",
  panzerfaustImpact: "panzerfaustImpacts",
  muzzleFlash: "muzzleFlashes",
  missToast: "missToasts",
  enemyAntiTankGunThreat: "enemyAntiTankGunThreats",
});

const FEEDBACK_SINGLETON_TYPES = Object.freeze({
  placement: "placement",
  formationMovePreview: "formationMovePreview",
  labToolPreview: "labToolPreview",
  labRuler: "labRuler",
  attackTargetPreview: "attackTargetPreview",
  supportWeaponSetupPreview: "antiTankGunSetupPreview",
  pointTargetPreview: "pointTargetPreview",
  abilityTargetPreview: "abilityTargetPreview",
  resourceMiningPreview: "resourceMiningPreview",
  shopDeliveryPreview: "shopDeliveryPreview",
});

/**
 * Pixi-only bridge from PresentationFrameV2 to the existing Pixi drawing helpers.
 * Match knows only render(frame); the mutable legacy sources below are sampled once
 * for each new immutable frame and are never exposed to another backend.
 */
export class PixiPresentationAdapter {
  constructor(canvasParent, sources, { renderer = null } = {}) {
    this.id = "pixi";
    this._sources = sources || {};
    if (!renderer) throw new TypeError("Pixi render worker must prepare the renderer.");
    this._renderer = renderer;
    this._lastFrame = null;
    this._lastView = null;
    this._fogFacade = null;
    this._fogVisible = null;
    this._fogExplored = null;
    this._staticMapRevision = null;
    this._decalFrameKey = null;
    this._retainedGroundDecalKey = null;
    this._lastTiming = Object.freeze({ workerUpdateMs: 0, workerPresentMs: 0 });
    this._destroyed = false;
  }

  get app() {
    return this._renderer.app;
  }

  get _renderFrameCount() {
    return this._renderer._renderFrameCount;
  }


  render(frame) {
    if (!frame || frame.version !== 2) throw new TypeError("Pixi requires PresentationFrameV2.");
    const identity = { generation: frame.generation, frameId: frame.frameId };
    if (this._destroyed) {
      return immediatePresentationSubmission({ ...identity, status: PRESENTATION_OUTCOME.DESTROYED });
    }
    const profiler = this._sources?.profiler?.() || null;
    const time = (label, fn) => profiler ? profiler.time(label, fn) : fn();
    let retainedRevision = 0;
    try {
      const updateStartedAt = performance.now();
      time("renderer.update", () => {
        this._ensureStaticMap(frame);
        const repeated = frame === this._lastFrame;
        const view = repeated ? this._lastView : this._buildView(frame);
        if (!repeated) {
          this._lastFrame = frame;
          this._lastView = view;
        }
        const frameKey = `${frame.generation}:${frame.frameId}`;
        const decalRevision = Number.isSafeInteger(frame.groundDecalRevision)
          ? frame.groundDecalRevision
          : 0;
        const decalKey = decalRevision > 0 ? `${frame.generation}:${decalRevision}` : null;
        const alreadyRetained = decalKey && decalKey === this._retainedGroundDecalKey;
        if (alreadyRetained) retainedRevision = decalRevision;
        const groundDecals = alreadyRetained || (decalRevision === 0 && frameKey === this._decalFrameKey)
          ? []
          : view.groundDecals;
        this._renderer.render(view.state, view.camera, view.fog, view.alpha, {
          frameViews: view.frameViews,
          profiler: view.profiler,
          visualSamples: view.visualSamples,
          visualUnitOverrides: view.visualUnitOverrides,
          visualFrameStripOverrides: view.visualFrameStripOverrides,
          visualGrassTechnique: view.visualGrassTechnique,
          visualShorelineTechnique: view.visualShorelineTechnique,
          feedbackView: view.feedback,
          reconciledGroundDecals: groundDecals,
          onGroundDecalsStaged: () => {
            if (decalKey) {
              this._retainedGroundDecalKey = decalKey;
              retainedRevision = decalRevision;
            }
          },
        });
        this._renderer.drawSelectionBox(view.marquee);
        this._decalFrameKey = frameKey;
      });
      const workerUpdateMs = performance.now() - updateStartedAt;
      const presentStartedAt = performance.now();
      time("renderer.present", () => this._present());
      this._lastTiming = Object.freeze({
        workerUpdateMs,
        workerPresentMs: performance.now() - presentStartedAt,
      });
      return immediatePresentationSubmission({
        ...identity,
        retainedRevision,
        status: PRESENTATION_OUTCOME.PRESENTED,
      });
    } catch (err) {
      this._renderer?._recordRenderError?.("pixiPresentationFrame", err);
      return immediatePresentationSubmission({
        ...identity,
        retainedRevision,
        status: PRESENTATION_OUTCOME.FAILED,
        error: err,
      });
    }
  }

  resize(widthCssPx, heightCssPx, dpr) {
    this._renderer.resize(widthCssPx, heightCssPx, dpr);
  }

  resetGroundDecals() {
    const staticMap = this._sources?.staticMap?.();
    if (staticMap) {
      this._renderer._groundDecals?.beginPerspectiveTransition?.(materializeStaticMap(staticMap));
    }
    this._decalFrameKey = null;
    this._retainedGroundDecalKey = null;
  }

  completeGroundDecalTransition() {
    this._renderer._groundDecals?.completePerspectiveTransition?.();
  }

  setRenderClock(renderClock) {
    this._renderer.setRenderClock(renderClock);
  }

  enterFixedCapture(renderClock) {
    this._renderer.enterFixedCapture(renderClock);
  }

  exitFixedCapture(renderClock) {
    this._renderer.exitFixedCapture(renderClock);
  }

  captureReadiness(query) {
    return this._renderer.captureReadiness(query);
  }

  groundDecalDiagnostics() {
    return this._renderer.groundDecalDiagnostics();
  }

  trenchDiagnostics() {
    return this._renderer.trenchDiagnostics();
  }

  visualSampleDiagnostics() {
    return this._renderer.visualSampleDiagnostics();
  }

  visualUnitOverrideDiagnostics() {
    return this._renderer.visualUnitOverrideDiagnostics();
  }

  get lastTiming() {
    return this._lastTiming;
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    this._lastFrame = null;
    this._lastView = null;
    this._fogFacade = null;
    this._fogVisible = null;
    this._fogExplored = null;
    this._retainedGroundDecalKey = null;
    this._sources = null;
    this._renderer.destroy();
  }

  _present() {
    this._renderer.present();
  }

  _ensureStaticMap(frame) {
    if (this._staticMapRevision === frame.staticMapRevision) return;
    const staticMap = this._sources?.staticMap?.();
    if (!staticMap || staticMap.revision !== frame.staticMapRevision) {
      throw new Error("Pixi static-map revision is unavailable for this presentation frame.");
    }
    this._renderer.buildStaticMap(materializeStaticMap(staticMap));
    this._staticMapRevision = staticMap.revision;
  }

  // The worker retains one grid snapshot object per revision, so unchanged grid objects mean
  // unchanged fog. Reusing the facade keeps the renderer's fog geometry cache valid instead
  // of re-copying both grids and re-tessellating identical fog every frame.
  _fogFacadeFor(frame) {
    if (this._fogFacade && this._fogVisible === frame.visible && this._fogExplored === frame.explored) {
      return this._fogFacade;
    }
    this._fogFacade = buildFogFacade(frame);
    this._fogVisible = frame.visible;
    this._fogExplored = frame.explored;
    return this._fogFacade;
  }

  _buildView(frame) {
    const layers = frame.layers;
    const visibleEntities = recordsOfType(layers.fogGatedWorld, "entity");
    const intelEntities = recordsOfType(layers.belowFogIntel, "intelEntity")
      .map((entity) => ({ ...entity, visionOnly: true }));
    const shotReveals = recordsOfType(layers.aboveFogReveal, "shotRevealEntity")
      .map((entity) => ({ ...entity, shotReveal: true }));
    const entities = [...visibleEntities, ...intelEntities, ...shotReveals];
    const rememberedBuildings = recordsOfType(layers.rememberedWorld, "rememberedBuilding");
    const trenches = recordsOfType(layers.persistentGroundMark, "trench");
    const groundDecals = recordsOfType(layers.persistentGroundMark, "groundDecal");
    const visualSamples = recordsOfType(layers.persistentGroundMark, "visualSample");
    const smokes = recordsOfType(layers.fogGatedWorld, "smoke");
    const abilityObjects = recordsOfType(layers.fogGatedWorld, "abilityObject");
    const feedback = buildFeedbackView(frame, entities, {
      smokes,
      abilityObjects,
      resourceSites: this._renderer._map?.resources || [],
    });
    const sourceState = this._sources?.state?.() || null;
    const profiler = this._sources?.profiler?.() || null;
    const visualProfile = this._sources?.visualProfile?.() || null;
    const legacy = frame.pixiCompatibility
      ? materializeLegacySnapshot(frame.pixiCompatibility)
      : snapshotLegacyState(sourceState, entities, frame.visualTimeMs, profiler);
    const map = this._renderer._map;
    const state = buildStateFacade(frame, entities, rememberedBuildings, trenches, feedback, legacy, map);
    return {
      state,
      camera: buildCameraFacade(frame.projection),
      fog: visualProfile?.terrainPreviewReveal ? null : this._fogFacadeFor(frame),
      alpha: frame.diagnosticsContext.interpolationAlpha,
      frameViews: Object.freeze({
        interpolatedEntities: entities,
        selectedEntities: feedback.selectedEntities(),
      }),
      profiler,
      visualSamples,
      visualUnitOverrides: visualProfile?.unitOverrides || null,
      visualFrameStripOverrides: visualProfile?.frameStripOverrides || null,
      visualGrassTechnique: visualProfile?.grassTechnique || 0,
      visualShorelineTechnique: visualProfile?.shorelineTechnique || 0,
      feedback,
      marquee: marqueeForFrame(layers.screenOverlay),
      groundDecals,
    };
  }
}

function materializeStaticMap(staticMap) {
  const width = staticMap.terrain.width;
  const height = staticMap.terrain.height;
  const terrain = new Uint8Array(width * height);
  const elevation = new Uint8Array(width * height);
  copyGridSnapshotInto(staticMap.terrain, terrain);
  copyGridSnapshotInto(staticMap.elevation, elevation);
  return {
    width,
    height,
    tileSize: staticMap.tileSizePx,
    terrain,
    elevation,
    sun: staticMap.sun ? { ...staticMap.sun } : null,
    resources: staticMap.resourceSites.map((resource) => ({ ...resource })),
    doodads: (staticMap.doodads || []).map((doodad) => ({ ...doodad })),
    concealmentTiles: (staticMap.concealmentTiles || []).map((tile) => ({ ...tile })),
  };
}

function buildCameraFacade(projection) {
  const raw = projection.orthographic;
  const tilt = raw.mapTilt || 0;
  const source = tilt ? { ...projection, orthographic: { ...raw, mapTilt: 0,
    originX: raw.originX - raw.viewportWidthCssPx / (2 * raw.framingScale),
    originY: raw.originY - raw.viewportHeightCssPx / (2 * raw.framingScale),
    viewportWidthCssPx: raw.viewportWidthCssPx * 2,
    viewportHeightCssPx: raw.viewportHeightCssPx * 2,
  } } : projection;
  const queries = createRendererProjectionQueries(source);
  return Object.freeze({
    mapTilt: tilt,
    x: queries.state.x,
    y: queries.state.y,
    zoom: queries.state.zoom,
    viewW: queries.state.viewW,
    viewH: queries.state.viewH,
    snapshot: queries.snapshot,
    projectedExtent: queries.projectedExtent,
    containsProjected: queries.containsProjected,
  });
}

function buildFogFacade(frame) {
  const width = frame.visible.width;
  const height = frame.visible.height;
  const visible = new Uint8Array(width * height);
  const explored = new Uint8Array(width * height);
  copyGridSnapshotInto(frame.visible, visible);
  copyGridSnapshotInto(frame.explored, explored);
  return Object.freeze({
    width,
    height,
    revision: Math.max(frame.visible.revision, frame.explored.revision),
    visibleRevision: frame.visible.revision,
    exploredRevision: frame.explored.revision,
    revealAll: false,
    isVisible(tx, ty) {
      return gridValue(visible, width, height, tx, ty) === 1;
    },
    isExplored(tx, ty) {
      return gridValue(explored, width, height, tx, ty) === 1;
    },
  });
}

function buildFeedbackView(frame, entities, { smokes, abilityObjects, resourceSites }) {
  const arrays = Object.fromEntries(Object.values(FEEDBACK_ARRAY_TYPES).map((name) => [name, []]));
  const singletons = Object.fromEntries(Object.values(FEEDBACK_SINGLETON_TYPES).map((name) => [name, null]));
  let context = null;
  for (const record of frame.layers.tacticalFeedback) {
    const arrayName = FEEDBACK_ARRAY_TYPES[record.type];
    if (arrayName) arrays[arrayName].push(record);
    const singletonName = FEEDBACK_SINGLETON_TYPES[record.type];
    if (singletonName) singletons[singletonName] = record;
    if (record.type === "feedbackContext") context = record;
  }
  const entityLookup = new Map(entities.map((entity) => [entity.id, entity]));
  const selected = entities.filter((entity) => entity.selected);
  const resourceEntities = mergedResources(
    resourceSites,
    entities.filter((entity) => isResource(entity.kind)),
  );
  const feedbackOwnerIds = context?.feedbackOwnerIds || [];
  const feedbackOwnerSet = new Set(feedbackOwnerIds);
  const relationship = relationshipResolver(entities);
  const view = {
    ...arrays,
    ...singletons,
    playerId: context?.feedbackOwnerId ?? null,
    feedbackOwnerId: context?.feedbackOwnerId ?? null,
    feedbackOwnerIds,
    issueAsOwnerId: context?.issueAsOwnerId ?? null,
    showUnitRangesEnabled: context?.showUnitRangesEnabled !== false,
    showHealthBarsAlwaysEnabled: !!context?.showHealthBarsAlwaysEnabled,
    showAllUnitRangesEnabled: !!context?.showAllUnitRangesEnabled,
    showSelectedFieldOfFireEnabled: !!context?.showSelectedFieldOfFireEnabled,
    debugPathOverlaysEnabled: !!context?.debugPathOverlaysEnabled,
    showAllDebugPathOverlays: !!context?.showAllDebugPathOverlays,
    abilityObjects,
    smokes,
    map: { resources: resourceEntities },
    selectedEntities: () => selected,
    unitRangeEntities: () => entities,
    enemyAntiTankGunThreats: () => arrays.enemyAntiTankGunThreats,
    entityById: (id) => entityLookup.get(id),
    canControlOwner: (owner) => feedbackOwnerSet.has(Number(owner)),
    isFeedbackOwner: (owner) => feedbackOwnerSet.has(Number(owner)),
    isOwnOwner: (owner) => relationship(owner) === "own" || feedbackOwnerSet.has(Number(owner)),
    isAllyOwner: (owner) => relationship(owner) === "ally",
  };
  for (const name of Object.values(FEEDBACK_ARRAY_TYPES)) {
    const method = `live${name[0].toUpperCase()}${name.slice(1)}`;
    view[method] = () => arrays[name];
  }
  return Object.freeze(view);
}

function mergedResources(staticResources, dynamicResources) {
  const byId = new Map();
  for (const resource of staticResources || []) byId.set(resource.id, resource);
  for (const resource of dynamicResources || []) byId.set(resource.id, resource);
  return [...byId.values()];
}

function buildStateFacade(frame, entities, rememberedBuildings, trenches, feedback, legacy, map) {
  const selection = new Set(entities.filter((entity) => entity.selected).map((entity) => entity.id));
  const relationship = relationshipResolver([...entities, ...rememberedBuildings]);
  const colors = new Map();
  for (const entity of [...entities, ...rememberedBuildings]) {
    if (Number.isInteger(Number(entity.owner)) && typeof entity.teamColor === "string") {
      colors.set(Number(entity.owner), entity.teamColor);
    }
  }
  const players = [...colors].map(([id, color]) => ({ id, color }));
  return {
    playerId: feedback.playerId,
    players,
    resources: { oil: legacy.oil },
    selection,
    rememberedBuildings,
    trenches,
    map,
    tick: frame.diagnosticsContext.sourceTick,
    _curById: legacy.currentById,
    _prevById: legacy.previousById,
    weaponRecoil: (id, kind, now, weaponKind) =>
      (weaponKind === WEAPON_KIND.TANK_COAX ? legacy.coaxRecoilById : legacy.recoilById).get(id) ?? 0,
    weaponRecoilPhase: (id, kind, now, weaponKind) => weaponKind === WEAPON_KIND.TANK_COAX
      ? legacy.coaxRecoilPhaseById.get(id) : legacy.recoilPhaseById.get(id) ?? 0,
    weaponRecoilKind: (id) => legacy.recoilKindById.get(id),
    isFeedbackOwner: feedback.isFeedbackOwner,
    isOwnOwner: (owner) => relationship(owner) === "own" || feedback.isFeedbackOwner(owner),
    isAllyOwner: (owner) => relationship(owner) === "ally",
    isNeutralOwner: (owner) => Number(owner) === 0,
  };
}

function snapshotLegacyState(state, entities, now, profiler) {
  const currentById = new Map();
  const previousById = new Map();
  const recoilById = new Map();
  const coaxRecoilById = new Map();
  const coaxRecoilPhaseById = new Map();
  const recoilPhaseById = new Map();
  const recoilKindById = new Map();
  for (const entity of entities) {
    copyPose(currentById, entity.id, state?._curById?.get?.(entity.id));
    copyPose(previousById, entity.id, state?._prevById?.get?.(entity.id));
    try {
      let recoil = 0;
      if (typeof state?.weaponRecoil === "function") {
        recoil = finiteNumber(state.weaponRecoil(entity.id, entity.kind, now), 0);
        recoilById.set(entity.id, recoil);
        if (entity.kind === KIND.TANK) {
          coaxRecoilById.set(entity.id, finiteNumber(state.weaponRecoil(entity.id, entity.kind, now, WEAPON_KIND.TANK_COAX), 0));
        }
      }
      if (typeof state?.weaponRecoilPhase === "function") {
        recoilPhaseById.set(entity.id, finiteNumber(state.weaponRecoilPhase(entity.id, entity.kind, now), 0));
        if (entity.kind === KIND.TANK) {
          coaxRecoilPhaseById.set(entity.id, state.weaponRecoilPhase(entity.id, entity.kind, now, WEAPON_KIND.TANK_COAX));
        }
      }
      if (recoil > 0 && typeof state?.weaponRecoilKind === "function") {
        const weaponKind = state.weaponRecoilKind(entity.id);
        if (weaponKind) recoilKindById.set(entity.id, weaponKind);
      }
    } catch {
      profiler?.recordDiagnosticCounter?.("pixiCompatibility.legacyRead.failed", 1);
    }
  }
  return {
    oil: Number.isFinite(state?.resources?.oil) ? state.resources.oil : null,
    currentById,
    previousById,
    recoilById,
    coaxRecoilById,
    coaxRecoilPhaseById,
    recoilPhaseById,
    recoilKindById,
  };
}

function materializeLegacySnapshot(record) {
  const currentById = new Map();
  const previousById = new Map();
  const recoilById = new Map();
  const coaxRecoilById = new Map();
  const coaxRecoilPhaseById = new Map();
  const recoilPhaseById = new Map();
  const recoilKindById = new Map();
  for (const pose of record?.poses || []) {
    copyPose(currentById, pose.id, pose.current);
    copyPose(previousById, pose.id, pose.previous);
    if (Number.isFinite(pose.recoil)) recoilById.set(pose.id, pose.recoil);
    if (Number.isFinite(pose.coaxRecoil)) coaxRecoilById.set(pose.id, pose.coaxRecoil);
    if (Number.isFinite(pose.coaxRecoilPhase)) coaxRecoilPhaseById.set(pose.id, pose.coaxRecoilPhase);
    if (Number.isFinite(pose.recoilPhase)) recoilPhaseById.set(pose.id, pose.recoilPhase);
    if (pose.recoilKind) recoilKindById.set(pose.id, pose.recoilKind);
  }
  return {
    oil: Number.isFinite(record?.oil) ? record.oil : null,
    currentById,
    previousById,
    recoilById,
    coaxRecoilById,
    coaxRecoilPhaseById,
    recoilPhaseById,
    recoilKindById,
  };
}

function copyPose(target, id, pose) {
  if (!pose || !Number.isFinite(pose.x) || !Number.isFinite(pose.y)) return;
  target.set(id, Object.freeze({ x: pose.x, y: pose.y }));
}

function relationshipResolver(entities) {
  const byOwner = new Map();
  for (const entity of entities) {
    const owner = Number(entity?.owner);
    if (Number.isInteger(owner) && !byOwner.has(owner)) byOwner.set(owner, entity.relationship);
  }
  return (owner) => byOwner.get(Number(owner)) || (Number(owner) === 0 ? "neutral" : "enemy");
}

function recordsOfType(records, type) {
  return Array.isArray(records) ? records.filter((record) => record?.type === type) : [];
}

function recordOfType(records, type) {
  return Array.isArray(records) ? records.find((record) => record?.type === type) : null;
}

function marqueeForFrame(records) {
  const rect = recordOfType(records, "marquee")?.rect;
  if (!rect) return null;
  return {
    x: finiteNumber(rect.x, 0),
    y: finiteNumber(rect.y, 0),
    w: finiteNumber(rect.w ?? rect.width, 0),
    h: finiteNumber(rect.h ?? rect.height, 0),
  };
}

function gridValue(grid, width, height, tx, ty) {
  if (!Number.isInteger(tx) || !Number.isInteger(ty) || tx < 0 || ty < 0 || tx >= width || ty >= height) return 0;
  return grid[ty * width + tx];
}

function finiteNumber(value, fallback) {
  return Number.isFinite(Number(value)) ? Number(value) : fallback;
}

function positiveNumber(value, fallback) {
  const number = finiteNumber(value, fallback);
  return number > 0 ? number : fallback;
}
