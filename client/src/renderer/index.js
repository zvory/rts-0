import { GrassFires } from "./grass_fires.js";
import { feedbackMesh } from "./feedback_mesh.js";
import { installWorldProjection } from "./world_projection.js";
import { resetUnitModels, destroyUnitModels } from "./unit_model_loader.js";
import { configureOverlayBatching } from "./frame_batching.js";
import { HealthIcons } from "./health_icons.js";
import { HpBarBatch, healthBarWorldScale } from "./hp_bar_batch.js";
import { destroyCliffLoam } from "./cliff_loam.js";
import { TrenchSpriteLayer } from "./trench_sprites.js";
import { updateSwordDiscipleReadyTargets } from './rigs/sword_disciple_ready_pose.js';
import { ensureGraphicsAssets } from "./graphics_assets.js";
import { tankTrapReady } from "./rigs/building_png.js";
import { VehicleExhaust } from "./vehicle_exhaust.js";
import {uprightWorldPoint as rocketUprightWorldPoint} from './upright_unit_sprite.js';
import { frameStripShadowOverrides } from "./frame_strip_shadow_overrides.js";
import { presentBattlefield } from "./map_tilt.js";
import { destroyTeamPaintTextures } from "./rigs/team_paint.js";
import { drawChargeStreaks } from "./charge_streaks.js";
import { reconcileShorelineLayer } from "./shoreline.js";
import { beginWeatherFrame, updateRain } from "./weather_cycle.js";
import { reconcileGrassLayer, updateTerrainMaterials } from "./grass.js";
import { drawTankPointPreview } from "./tank_point_preview.js";
import { ThrowSwordVisuals } from "./throw_sword_visuals.js";
import { RocketTruckVisuals } from "./rocket_truck_visuals.js";
import { gfxNoFill, gfxRect, gfxReset, gfxFill, gfxStroke } from "./native_graphics.js";
// Renderer — PixiJS scene graph + per-frame drawing. See docs/design/client-ui.md §4.1 / §4.2.
//
// Owns a single PIXI.Application whose stage holds one `world` container that is
// positioned/scaled from the Camera each frame, plus a screen-space overlay layer
// for the drag selection box. Layers are drawn back-to-front in this order:
//
//   terrain → decals → trenches → visual-samples → doodad-understory → resources → ground-feedback → building-shadows → buildings
//   → building-overlays → unit-shadows → trench-occupant-shadows → trench-occupant-lips
//   → selection-rings → world-Y-sorted units/tree-canopies
//   → forest-unit-outlines → smokes → hp-bars → fog → concealment-unit-outlines → visual-sample-labels
//   → shot-reveal-shadows → shot-reveals → above-fog-hp-bars
//   → feedback/miss-toasts → placement-ghost → drag-box
//
// Snapshot-backed ground decals and classic trenches stamp into persistent textures.
// Each frame marks pooled graphics by entity ID, then hides unseen objects.
//
// PixiJS v8.19.0 is installed as `globalThis.PIXI` by the render worker entry.
// This module is worker-owned production code; main-thread client modules must not import it.

import { COLORS } from "../config.js";
import { _infantryFrameStrip, _vehicleFrameStrip } from "./directional_strips.js";
import { collectPintleShots } from "./pintle.js";
import { KIND, isUnit, isBuilding, isResource } from "../protocol.js";
import { _drawBuilding } from "./buildings.js";
import {
  _drawAboveFogHp,
  _drawSelectionAndHp,
  _hpBar,
  _hpBarSlot,
  _ownerColors,
  _queueLabel,
  _ringRadius,
  _shadow,
  _slot,
  _staticSlot,
  _tintFor,
  _vehicleShadow,
} from "./entities.js";
import {
  _drawAbilityTargetPreview,
  _drawAbilityObjects,
  _drawBreakthroughAuras,
  _drawArtilleryImpacts,
  _drawArtilleryLaunches,
  _drawArtilleryTargets,
  _drawAntiTankGunSetupPreview,
  _drawAttackTargetPreview,
  _drawCommandFeedback,
  _drawDebugPathOverlay,
  _drawMuzzleFlashes,
  _drawMortarImpacts,
  _drawMortarLaunches,
  _drawMortarShells,
  _drawMortarTargets,
  _drawOrderPlan,
  _drawPlacement,
  _drawRallyPoints,
  _drawResourceMiningPreview,
  _drawSmokeCanisters,
  _drawSmokes,
  drawSelectionBox,
} from "./feedback.js";
import { _drawPanzerfaustImpacts, _drawPanzerfaustShots } from "./panzerfaust_feedback.js";
import { _drawMissToasts } from "./miss_toasts.js";
import { _drawSelectedMortarRanges, _drawSelectedUnitRanges } from "./unit_ranges.js";
import { _drawFog, _fogLevel } from "./fog.js";
import { buildRendererFeedbackView } from "./feedback_view_model.js";
import { LabRulerOverlay } from "./lab_ruler_overlay.js";
import { createEntityPools, createWorldLayers, _sweep } from "./layers.js";
import { unitFallsFor } from "./unit_falls.js";
import { GroundDecalLayer, _drawGroundDecals, _initGroundDecalsForMap } from "./decals.js";
import {
  TrenchDecalLayer,
  normalizedTrenches,
  _drawOccupiedTrenches,
  _drawTrenches,
  _initTrenchesForMap,
  trenchDiagnostics,
} from "./trenches.js";
import { VisualSampleLayer, _drawVisualSamples } from "./visual_samples.js";
import { createLiveRigDefinitions, liveRigKeyForEntity } from "./rigs/live_routing.js";
import { compileVisualUnitRigCandidates } from "./rigs/visual_override_rigs.js";
import {
  publishVisualUnitOverrideDiagnostics,
  resolveVisualUnitOverrides,
} from "./visual_unit_overrides.js";
import { loadPngRigAtlasTexture } from "./rigs/png_routing.js";
import { createMasterFrameStrips, loadFrameStripTexture, liveFrameStripTextureKey } from "./rigs/frame_strip_routing.js";
import { createBuildingRigDefinitions } from "./rigs/building_routing.js";
import {
  createBuildingPngRigAtlases,
  createBuildingPngRigDefinitions,
} from "./rigs/building_png.js";
import { ResourceModels } from "./resource_models.js";
import { _drawResource, resourceViewBounds } from "./resources.js";
import { DoodadLayer } from "./doodad_layer.js";
import { createUnitOutlineFilter, UnitHover } from "./unit_outline_filter.js";
import {
  _attachForestUnitOutline,
  _destroyForestUnitOutlineGroup,
  _drawConcealmentUnitOutlines,
  _drawConcealmentTileUnitOutlines,
} from "./tree_unit_occlusion.js";
import { applyWorldYDepth } from "./world_y_depth.js";
import {
  buildStaticMap as buildStaticTerrainMap,
  destroyTerrainMaterials,
  previewStaticTerrain,
  shouldBakeLongTerrainShadows,
  updateStaticTerrainTiles,
} from "./terrain.js";
import {
  _deployedWeaponSetupVisual,
  _drawShotRevealUnit,
  _drawUnit,
  _frameStripMovementVisual,
  _rigRenderContextFor,
  _sweepFrameStripMotion,
  _sweepSetupVisuals,
  _sweepTankMotion,
  _tankMotionVisual,
} from "./units.js";
import { UnifiedGpuShadowLayer } from "./unified_gpu_shadows.js";
import { AsyncGpuTimerQueries } from "./gpu_timer_queries.js";
import { CompactImpacts } from "./compact_impacts.js";
import { DiscipleProjectileVisuals } from "./disciple_projectiles.js";

const RENDER_ERROR_LOG_INTERVAL_MS = 5000;
const MISSING_TEXTURE_SIZE_PX = 26;
const MISSING_TEXTURE_MAGENTA = 0xff00ff;
const MISSING_TEXTURE_DARK = 0x141018;

function applicationOptions(canvasParent, options = {}) {
  return {
    autoStart: false,
    antialias: false,
    resolution: options.resolution || globalThis.devicePixelRatio || 1,
    autoDensity: options.autoDensity ?? true,
    backgroundColor: COLORS.bgVoid,
    width: options.width || canvasParent.clientWidth || globalThis.innerWidth || 1,
    height: options.height || canvasParent.clientHeight || globalThis.innerHeight || 1,
    preference: "webgl",
    roundPixels: false,
    ...(options.canvas ? { canvas: options.canvas } : {}),
  };
}

export class Renderer {
  static async create(canvasParent, options = {}) {
    const app = new PIXI.Application();
    try {
      await app.init(applicationOptions(canvasParent, options));
      if (app.renderer?.type !== PIXI.RendererType?.WEBGL) {
        throw new Error("Pixi render worker requires the WebGL backend.");
      }
      return new Renderer(canvasParent, { ...options, app });
    } catch (error) {
      // init() may have allocated a canvas or renderer before rejecting. Cleanup is
      // best-effort because partially initialized Pixi applications can also throw here.
      try {
        app.destroy({ removeView: true }, { children: true, texture: true, textureSource: true });
      } catch {
        // Preserve the initialization error, which is the actionable failure.
      }
      throw error;
    }
  }

  /**
   * @param {HTMLElement} canvasParent element the Pixi canvas is appended to
   */
  constructor(canvasParent, {
    renderClock = null,
    app = null,
    gpuShadowTiming = false,
    gpuCompletePresentations = false,
    castShadowsEnabled = true,
  } = {}) {
    this._parent = canvasParent;
    this._renderClock = renderClock;

    /** The PIXI.Application. Exposed for the render loop / ticker. */
    if (!app) throw new TypeError("Renderer.create() must initialize Pixi before construction.");
    this.app = app;
    this._gpuShadowTimer = gpuShadowTiming === true
      ? new AsyncGpuTimerQueries(this.app.renderer.gl, { maxPending: 8, maxSamples: 128 })
      : null;
    this._gpuCompletePresentations = gpuCompletePresentations === true;
    if (this._gpuCompletePresentations && typeof this.app.renderer.gl?.finish !== "function") {
      throw new Error("GPU-complete presentation benchmarking requires WebGL finish().");
    }
    this._lowGraphics = false;
    this._castShadowsAllowed = castShadowsEnabled !== false;
    this._castShadowsEnabled = this._castShadowsAllowed;
    PIXI.TextureStyle.defaultOptions.scaleMode = "nearest";
    // Keep interpolated entity positions fractional. Nearest scaling preserves
    // the low-res look without snapping smooth server-snapshot interpolation.
    if (this.app.canvas.style) this.app.canvas.style.imageRendering = "pixelated";
    canvasParent.appendChild?.(this.app.canvas);

    // World container — moved/scaled by the camera every frame.
    this.world = new PIXI.Container();
    this.world.sortableChildren = false;
    // Keep the projection offset outside camera state and screen-space overlays.
    this._projectionOrigin = new PIXI.Container();
    this._projectionOrigin.addChild(this.world);
    this.app.stage.addChild(this._projectionOrigin);
    if (app.renderer.shader) this._worldProjection = installWorldProjection(app);

    this.layers = createWorldLayers(PIXI, this.world);
    configureOverlayBatching(this);
    this.layers.units.sortableChildren = true;
    this.layers.forestUnitOutlines.sortableChildren = true;
    this._unitHover = new UnitHover();
    if (typeof Path2D === "function") this._healthIcons = new HealthIcons(PIXI);
    this._forestUnitOutlineGroups = new Map();
    this._concealmentUnitOutlineFilter = createUnitOutlineFilter(PIXI);
    this.layers.concealmentUnitOutlines.filters = [this._concealmentUnitOutlineFilter];
    this._assetReadiness = new Map();
    this._doodads = new DoodadLayer({
      pixi: PIXI,
      understoryLayer: this.layers.doodadUnderstory,
      canopyLayer: this.layers.units,
      trackAsset: (id, promise, metadata) => this._trackVisualAsset(id, promise, metadata),
    });
    this._groundDecals = new GroundDecalLayer({
      layer: this.layers.decals,
      falls: unitFallsFor(this),
      pixi: PIXI,
      recordDiagnostic: (label, amount) => this._recordRenderDiagnostic(label, amount),
    });
    this._trenchDecals = new TrenchDecalLayer({
      layer: this.layers.trenches,
      pixi: PIXI,
      recordDiagnostic: (label, amount) => this._recordRenderDiagnostic(label, amount),
    });
    this._trenchSprites = new TrenchSpriteLayer({ renderer: this, pixi: PIXI, normalize: normalizedTrenches });
    this._projectedUnitShadows = this._createShadowLayer();
    this._visualSamples = new VisualSampleLayer({
      sampleLayer: this.layers.visualSamples,
      labelLayer: this.layers.visualSampleLabels,
      pixi: PIXI,
      recordDiagnostic: (label, amount) => this._recordRenderDiagnostic(label, amount),
      recordError: (label, err) => this._recordRenderError(label, err),
    });
    this._visualUnitRigCandidates = null;
    this._visualUnitOverrideDiagnostics = {
      rules: 0,
      activeOverrides: 0,
      errors: 0,
      candidateCount: 0,
    };

    // Long-lived single Graphics for the bulk overlays / per-frame vector draws.
    this._terrainSprite = null; // PIXI.Sprite of the cached terrain RenderTexture
    this._fogGfx = new PIXI.Graphics();
    this.layers.fog.addChild(this._fogGfx);
    this._grassFires = new GrassFires(PIXI, this.layers.groundFeedback);
    this._groundFeedbackGfx = new PIXI.Graphics();
    this.layers.groundFeedback.addChild(this._groundFeedbackGfx);
    this._feedbackGfx = feedbackMesh(PIXI);
    this.layers.feedback.addChild(this._feedbackGfx);
    this._resourceModels = new ResourceModels(PIXI, this);
    this._compactImpacts = new CompactImpacts(PIXI, this);
    this._discipleProjectiles = new DiscipleProjectileVisuals({
      pixi: PIXI, layer: this.layers.feedback,
      trackAsset: (id, promise, metadata) => this._trackVisualAsset(id, promise, metadata),
    });
    this._rocketTruckVisuals = new RocketTruckVisuals({
      pixi: PIXI, unitLayer: this.layers.units, projectileLayer: this.layers.feedback,
      trackAsset: (id, promise, metadata) => this._trackVisualAsset(id, promise, metadata),
    });
    this._missToastPool = new Map();
    this._vehicleExhaust = new VehicleExhaust(PIXI, this.layers.smokes, app.renderer);
    this._smokeGfx = feedbackMesh(PIXI);
    this.layers.smokes.addChild(this._smokeGfx);
    this._abilityObjectGfx = new PIXI.Graphics();
    this.layers.smokes.addChild(this._abilityObjectGfx);
    this._lineProjectileTrails = new Map();
    this._throwSwordVisuals = new ThrowSwordVisuals({
      pixi: PIXI, layer: this.layers.smokes,
      trackAsset: (id, promise, metadata) => this._trackVisualAsset(id, promise, metadata),
    });
    this._placementGfx = new PIXI.Graphics();
    this.layers.placement.addChild(this._placementGfx);
    this._labRulerOverlay = new LabRulerOverlay({
      layer: this.layers.placement,
      pixi: PIXI,
    });

    // Drag selection box lives in screen space (not affected by the camera).
    this._dragGfx = new PIXI.Graphics();
    this.app.stage.addChild(this._dragGfx);

    // Pools of reusable Graphics keyed by entity id, one per visual layer that
    // hosts per-entity objects. Reconciled by id each frame (see _reconcile).
    this._pools = createEntityPools();
    // Ids touched this frame, per pool, so we can hide stale entries afterwards.
    this._seen = {};
    for (const key of Object.keys(this._pools)) this._seen[key] = new Set();
    // Consecutive-frames-unseen counter per id across all pools, so we
    // hide briefly but evict after a grace period — server ids are never reused.
    this._unseen = new Map();
    // Local animation state for deployed-weapon setup / teardown visuals.
    this._setupVisuals = new Map();
    // Local visual-only track phase for tanks. The server owns movement; this
    // just turns interpolated distance/facing deltas into tread offsets.
    this._tankMotion = new Map();
    // Local frame-strip motion state. Sprite strips animate only when their
    // authoritative or predicted render position is actually changing.
    this._frameStripMotion = new Map();
    this._unitRenderContexts = new Map();
    // Unit rig metadata is routed per kind. Raster units have no vector-art fallback;
    // invalid definitions or missing PNG textures fail through the missing-texture guard.
    this._liveRigDefinitionsByKind = createLiveRigDefinitions();
    this._missingTextureEntityIds = new Set();
    this._renderFrameCount = 0;
    this._lastRenderErrorFrame = -1;
    this._renderAttemptHadError = false;
    this._liveFrameStripsByKind = createMasterFrameStrips();
    this._liveFrameStripTextures = new Map();
    this._visualFrameStripTextures = new Map();
    this._visualFrameStripTextureLoads = new Map();
    this._buildingRigDefinitions = createBuildingRigDefinitions();
    this._buildingPngRigDefinitions = createBuildingPngRigDefinitions();
    this._buildingPngRigAtlasesByKind = createBuildingPngRigAtlases();
    this._buildingPngRigAtlasTextures = new Map();
    this._liveRigPools = {
      liveUnitRigShadows: new Map(),
      liveUnitRigs: new Map(),
      liveUnitRigOverlays: new Map(),
      liveUnitRigEffects: new Map(),
      liveShotRevealRigShadows: new Map(),
      liveShotRevealRigs: new Map(),
      liveShotRevealRigOverlays: new Map(),
      liveShotRevealRigEffects: new Map(),
      forestUnitOutlineRigs: new Map(),
      forestUnitOutlineRigOverlays: new Map(),
      concealmentUnitOutlineRigs: new Map(),
      concealmentUnitOutlineRigOverlays: new Map(),
      buildingPngShadows: new Map(),
      buildingRigs: new Map(),
    };
    this._liveRigRoutes = {
      liveUnitRigShadows: { poolName: "liveUnitRigShadows", layerName: "unitShadows" },
      liveUnitRigs: { poolName: "liveUnitRigs", layerName: "units" },
      liveUnitRigOverlays: { poolName: "liveUnitRigOverlays", layerName: "units" },
      liveUnitRigEffects: { poolName: "liveUnitRigEffects", layerName: "units" },
      liveShotRevealRigShadows: { poolName: "liveShotRevealRigShadows", layerName: "shotRevealShadows" },
      liveShotRevealRigs: { poolName: "liveShotRevealRigs", layerName: "shotReveals" },
      liveShotRevealRigOverlays: { poolName: "liveShotRevealRigOverlays", layerName: "shotReveals" },
      liveShotRevealRigEffects: { poolName: "liveShotRevealRigEffects", layerName: "shotReveals" },
      forestUnitOutlineRigs: { poolName: "forestUnitOutlineRigs", layerName: "forestUnitOutlines" },
      forestUnitOutlineRigOverlays: { poolName: "forestUnitOutlineRigOverlays", layerName: "forestUnitOutlines" },
      concealmentUnitOutlineRigs: { poolName: "concealmentUnitOutlineRigs", layerName: "concealmentUnitOutlines" },
      concealmentUnitOutlineRigOverlays: { poolName: "concealmentUnitOutlineRigOverlays", layerName: "concealmentUnitOutlines" },
      buildingPngShadows: { poolName: "buildingPngShadows", layerName: "buildingShadows" },
      buildingRigs: { poolName: "buildingRigs", layerName: "buildings" },
    };
    for (const key of Object.keys(this._liveRigPools)) this._seen[key] = new Set();

    this._renderErrors = new Map();
    this._fogRenderFog = null;
    this._fogRenderKey = null;
    this._fogRenderMap = null;

    /** Map metadata captured by buildStaticMap (tileSize, width, height in tiles). */
    this._map = null;
  }

  _createShadowLayer() {
    if (!this._castShadowsEnabled) return null;
    const layer = new UnifiedGpuShadowLayer({
      pixi: PIXI,
      renderer: this.app.renderer,
      layer: this.layers.decals,
      recordDiagnostic: (label, amount) => this._recordRenderDiagnostic(label, amount),
      gpuTimer: this._gpuShadowTimer,
    });
    // Restoring shadows mid-match must keep them below existing ground marks.
    if (layer.mesh) this.layers.decals.setChildIndex(layer.mesh, 0);
    return layer;
  }

  setLowGraphics(enabled) {
    if (enabled === this._lowGraphics) return;
    this._lowGraphics = enabled;
    this._directModels?.clearTargets();
    this._castShadowsEnabled = this._castShadowsAllowed && !enabled;
    this._projectedUnitShadows?.destroy();
    this._projectedUnitShadows = this._createShadowLayer();
    if (this._map) this._projectedUnitShadows?.setMap(this._map);
  }

  setRenderClock(renderClock) {
    if (!renderClock || typeof renderClock.now !== "function") throw new TypeError("Renderer requires a render clock.");
    this._renderClock = renderClock;
  }

  enterFixedCapture(renderClock) {
    this.setRenderClock(renderClock);
  }

  exitFixedCapture(renderClock) {
    this.setRenderClock(renderClock);
  }

  present(nowMs = this.visualNow()) {
    if (this._destroyed) throw new Error("Cannot present a destroyed Pixi renderer.");
    if (this._night) this._night.now = nowMs;
    updateTerrainMaterials(this, nowMs);
    this._sandLayer?.update(nowMs);
    updateRain(this, nowMs);
    const present = () => presentBattlefield(this);
    if (this._gpuShadowTimer) {
      this._gpuShadowTimer.measure("renderer.present.total", present);
      this._gpuShadowTimer.poll();
    } else {
      present();
    }
    if (this._gpuCompletePresentations) {
      this.app.renderer.gl.finish();
      this._gpuShadowTimer?.poll?.();
    }
    this._renderFrameCount += 1;
    if (this._renderAttemptHadError) this._lastRenderErrorFrame = this._renderFrameCount;
    this._renderAttemptHadError = false;
  }

  gpuShadowTimingSummary() {
    const timing = this._gpuShadowTimer?.summary?.();
    return timing ? {
      ...timing,
      staticTerrain: this._projectedUnitShadows?.staticTerrainSummary?.() || null,
    } : null;
  }

  resetGpuShadowTiming() {
    this._gpuShadowTimer?.reset?.();
  }

  visualNow() {
    return this._renderClock?.now?.() ?? performance.now();
  }

  _loadLiveFrameStrips() {
    for (const [kind, strip] of this._liveFrameStripsByKind || []) {
      for (const [index, page] of (strip.directionalStrips || [strip]).entries()) {
        const key = liveFrameStripTextureKey(kind, page, index);
        if (this._assetReadiness.has(`live-frame-strip:${key}`)) continue;
        this._trackVisualAsset(`live-frame-strip:${key}`, loadFrameStripTexture(PIXI, page)
          .then(texture => this._storeLoadedTexture(this._liveFrameStripTextures, key, texture))
          .catch(err => {
            if (this._destroyed) return;
            console.warn(`RTS frame strip disabled for ${key}: ${err?.message || err}`);
            throw err;
          }), { kind: page.unit || kind, source: "liveFrameStrip" });
      }
    }
  }

  _loadBuildingPngRigAtlases() {
    for (const [kind, atlas] of this._buildingPngRigAtlasesByKind || []) {
      if (this._assetReadiness.has(`building-png:${kind}`)) continue;
      this._trackVisualAsset(`building-png:${kind}`, loadPngRigAtlasTexture(PIXI, atlas)
        .then((texture) => {
          return this._storeLoadedTexture(this._buildingPngRigAtlasTextures, kind, texture);
        })
        .catch((err) => {
          if (this._destroyed) return;
          console.warn(`RTS building PNG atlas disabled for ${kind}: ${err?.message || err}`);
          throw err;
        }), { kind: atlas.unit, source: "buildingPngAtlas", required: false });
    }
  }

  _trackVisualAsset(id, promise, { kind = "", source = "asset", required = true } = {}) {
    const record = { id, kind, source, required, status: "pending", message: "" };
    this._assetReadiness.set(id, record);
    record.promise = Promise.resolve(promise).then(
      (value) => {
        record.status = value ? "ready" : "failed";
        if (!value) record.message = `${source} did not produce a texture.`;
        return value;
      },
      (error) => {
        record.status = "failed";
        record.message = error?.message || String(error);
        return null;
      },
    );
    return record.promise;
  }

  startupAssetReadiness() {
    const assets = [...this._assetReadiness.values()];
    const pendingAssets = assets.filter((asset) => asset.status === "pending");
    const failedAssets = assets.filter((asset) => asset.required && asset.status === "failed");
    return {
      ready: pendingAssets.length === 0 && failedAssets.length === 0,
      failedAssets,
      fallbackAssets: assets.filter((asset) => !asset.required && asset.status === "failed"),
      pendingAssets,
    };
  }

  captureReadiness({ subjectIds = [], subjectKinds = [] } = {}) {
    const ids = new Set(subjectIds.filter(Number.isInteger));
    const kinds = new Set(subjectKinds.filter((kind) => typeof kind === "string" && kind));
    const assets = [...this._assetReadiness.values()]
      .filter((asset) => !asset.kind || kinds.size === 0 || kinds.has(asset.kind))
      .map((asset) => ({
        id: asset.id,
        kind: asset.kind || null,
        source: asset.source,
        required: asset.required,
        status: asset.status,
        message: asset.message || null,
      }));
    const renderErrors = this._lastRenderErrorFrame === this._renderFrameCount
      ? [...this._renderErrors.entries()].map(([label, value]) => ({
        label,
        count: value.count,
        message: value.lastMessage || "",
      }))
      : [];
    const missingTextureSubjectIds = [...this._missingTextureEntityIds].filter((id) => ids.has(id));
    return {
      frame: this._renderFrameCount,
      assets,
      ready: assets.every((asset) => asset.status === "ready" || asset.status === "idle"),
      launchReady: assets.every(asset => asset.status === "ready" || asset.status === "idle"
        || (asset.status === "failed" && asset.required === false)),
      failedAssets: assets.filter((asset) => asset.status === "failed"),
      pendingAssets: assets.filter((asset) => asset.status === "pending"),
      renderErrors,
      missingTextureSubjectIds,
    };
  }

  doodadReadiness() {
    const assetIds = this._doodads?.assetIds || new Set();
    const assets = [...this._assetReadiness.values()]
      .filter((asset) => assetIds.has(asset.id))
      .map((asset) => ({
        id: asset.id,
        kind: asset.kind || null,
        source: asset.source,
        status: asset.status,
        message: asset.message || null,
      }));
    return {
      assets,
      ready: assets.length === assetIds.size && assets.every((asset) => asset.status === "ready"),
      failedAssets: assets.filter((asset) => asset.status === "failed"),
      pendingAssets: assets.filter((asset) => asset.status === "pending"),
    };
  }

  waitForDoodadAssets() {
    return this._doodads?.ready?.() || Promise.resolve(true);
  }

  _storeLoadedTexture(map, key, texture) {
    if (this._destroyed) {
      destroyRendererOwnedTexture(texture);
      return null;
    }
    if (texture) map?.set?.(key, texture);
    return texture || null;
  }

  /**
   * Resize the renderer and any full-screen overlays.
   * @param {number} w width in screen px
   * @param {number} h height in screen px
   */
  resize(w, h, resolution = this.app.renderer.resolution) {
    if (Number.isFinite(resolution) && resolution > 0) this.app.renderer.resolution = resolution;
    this.app.renderer.resize(w, h);
    configureOverlayBatching(this);
  }

  /**
   * Per-frame draw. Positions the world container from the camera, then draws all
   * interpolated entities, fog, selection state and the placement ghost.
   * @param {import("./state.js").GameState} state
   * @param {import("./camera.js").Camera} camera
   * @param {import("./fog.js").Fog} fog
   * @param {number} alpha interpolation factor 0..1 between the two latest snapshots
   */
  render(state, camera, fog, alpha, {
    clientIntent = null,
    frameViews = null,
    profiler = null,
    visualSamples = null,
    visualUnitOverrides = null,
    visualFrameStripOverrides = null,
    visualGrassTechnique = 0, visualShorelineTechnique = 0,
    feedbackView: preparedFeedbackView = null,
    reconciledGroundDecals = null,
    onGroundDecalsStaged = null,
  } = {}) {
    this._beginRenderFrame();
    beginWeatherFrame(this, state.tick);
    reconcileGrassLayer(this, visualGrassTechnique);
    reconcileShorelineLayer(this, visualShorelineTechnique);
    this._profiler = profiler || null;
    const time = (label, fn) => profiler ? profiler.time(label, fn) : fn();
    // Drive the world container from the camera (single transform for all layers).
    this._mapTiltDegrees = camera.mapTilt || 0;
    this.world.position.set(-camera.x * camera.zoom, -camera.y * camera.zoom);
    this.world.scale.set(camera.zoom);
    this._healthBarScale = healthBarWorldScale(camera.zoom);
    time("renderer.doodads", () => this._doodads?.updateVisibility(camera, this));
    for (const key of Object.keys(this._seen)) this._seen[key].clear();
    let entities = [];
    this._modelOutlines = new Map();
    let regularEntities = [];
    let shotReveals = [];
    let selection = new Set();
    let colorByOwner = new Map();
    const liveIds = new Set();
    time("renderer.entityPrep", () => {
      this._recordRenderDiagnostic(
        Array.isArray(frameViews?.interpolatedEntities)
          ? "entityViews.cache.hit.renderer.interpolated"
          : "entityViews.uncached.renderer.interpolated",
      );
      entities = Array.isArray(frameViews?.interpolatedEntities)
        ? frameViews.interpolatedEntities
        : state.entitiesInterpolated(alpha) || [];
      regularEntities = entities.filter((e) => !e.shotReveal && !e.aboveFogReveal);
      this._infantryFrame = { tick: state.tick, units: regularEntities, map: state.map };
      updateSwordDiscipleReadyTargets(this._swordReadyTargets ??= new Map(), regularEntities);
      shotReveals = entities.filter((e) => e.shotReveal || e.aboveFogReveal);
      selection = state.selection || new Set();
      colorByOwner = this._ownerColors(state);
      profiler?.setContext({
        entityCount: entities.length,
        regularEntityCount: regularEntities.length,
        shotRevealCount: shotReveals.length,
        rememberedBuildingCount: Array.isArray(state?.rememberedBuildings) ? state.rememberedBuildings.length : 0,
        selectedCount: typeof state?.selection?.size === "number" ? state.selection.size : 0,
      });
      this._recordRenderDiagnostic("renderer.entities.total", entities.length);
      this._recordRenderDiagnostic("renderer.entities.regular", regularEntities.length);
      this._recordRenderDiagnostic("renderer.entities.shotReveal", shotReveals.length);
    });
    if (this._grassLayer?.matting) time("renderer.grassMatting", () => this._grassLayer.matting.update(regularEntities));
    const feedbackView = preparedFeedbackView || time(
      "renderer.feedbackView",
      () => buildRendererFeedbackView(state, {
        clientIntent,
        entities,
        selectedEntities: frameViews?.selectedEntities,
        now: this.visualNow(),
      }),
    );
    if (this._rain) this._rain.cursor = feedbackView.weatherCursor;
    collectPintleShots(this._pintleShots ??= new Map(), feedbackView, this.visualNow());
    time("renderer.groundDecals", () => {
      let stagedGroundDecals = false;
      this._drawSafely(
        "groundDecals",
        () => {
          const count = this._drawGroundDecals(
            Array.isArray(reconciledGroundDecals) ? reconciledGroundDecals : state,
            { fog },
          );
          this._groundDecals?.stampLiveTankTreads?.(entities, fog);
          stagedGroundDecals = Array.isArray(reconciledGroundDecals)
            && reconciledGroundDecals.length > 0
            && count === reconciledGroundDecals.length;
        },
      );
      if (stagedGroundDecals) onGroundDecalsStaged?.();
    });
    time("renderer.trenches", () => {
      this._drawSafely("trenches", () => this._drawTrenches(state));
    });
    time("renderer.visualSamples", () => {
      this._drawSafely("visualSamples", () => this._drawVisualSamples(visualSamples, { state, camera }));
    });
    let visualUnitOverrideMap = new Map();
    time("renderer.visualUnitOverrides", () => {
      visualUnitOverrideMap = this._resolveVisualUnitOverridesSafely(visualUnitOverrides, entities).overrides;
    });
    let visualFrameStripOverrideMap = new Map();
    time("renderer.visualFrameStripOverrides", () => {
      visualFrameStripOverrideMap = this._resolveVisualFrameStripOverrides(visualFrameStripOverrides);
    });
    time("renderer.trenchOccupants", () => {
      this._drawSafely("trenchOccupants", () => this._drawOccupiedTrenches(regularEntities, state));
    });
    time("renderer.projectedUnitShadows", () => {
      this._drawSafely(
        "projectedUnitShadows",
        () => this._projectedUnitShadows?.update(regularEntities, {
          impacts: feedbackView.liveMortarImpacts(this.visualNow()),
          now: this.visualNow(),
          x: camera?.x,
          y: camera?.y,
          zoom: camera?.zoom,
          viewportWidth: camera?.viewW ?? this.app.renderer.screen?.width,
          viewportHeight: camera?.viewH ?? this.app.renderer.screen?.height,
          frameStripShadowOverrides: frameStripShadowOverrides(this, regularEntities, visualFrameStripOverrideMap, state, colorByOwner),
          tankTrapReady: tankTrapReady(this),
          tankStripReady: Boolean(this._vehicleFrameStrip?.()),
          scoutStripReady: Boolean(this._vehicleFrameStrip?.({kind:KIND.SCOUT_CAR})),
          proneMachineGunnerIds: new Set(regularEntities.filter(e=>e.kind===KIND.MACHINE_GUNNER && !(Number(e.occupiedTrenchId)>0) && this._deployedWeaponSetupVisual(e).frameProgress>=.6).map(e=>e.id)),
        }),
      );
    });

    // Nodes currently being mined: any worker latched to them. Used by
    // _drawResource to overlay an X marker.
    this._miningNodes = new Set();
    time("renderer.miningPrep", () => {
      for (const e of regularEntities) {
        if (e.latchedNode) this._miningNodes.add(e.latchedNode);
      }
    });

    // Draw resources and buildings beneath units. Rings and HP bars use separate layers.
    // Reuse the admitted unit and tower lists for the outline passes.
    // Remembered buildings are drawn separately and must never occlude.
    const units = [], visionOnlyUnits = [], posts = [];
    const resourceBounds = resourceViewBounds(this);
    this._groundDecals?.updateCraterVisibility(resourceBounds);
    time("renderer.resourcesBuildings", () => {
      for (const e of regularEntities) {
        liveIds.add(e.id);
        if (isUnit(e.kind)) {
          (e.visionOnly ? visionOnlyUnits : units).push(e);
        } else if (isResource(e.kind)) {
          this._drawEntitySafely("resource", e, "resources", () => this._drawResource(e, fog, resourceBounds));
        } else if (isBuilding(e.kind)) {
          if (e.kind === KIND.OBSERVATION_POST) posts.push(e);
          this._drawEntitySafely("building", e, "buildings", () => this._drawBuilding(e, colorByOwner, state, resourceBounds, { live: true }));
        }
      }
      for (const e of state.rememberedBuildings || []) {
        this._drawEntitySafely("rememberedBuilding", e, "buildings", () => {
          this._drawBuilding(e, colorByOwner, state, resourceBounds);
        });
      }
    });
    time("renderer.units", () => {
      this._unitRenderContexts.clear();
      for (const e of units) {
        this._drawEntitySafely("unit", e, "units", () => {
          if (e.chargeActive) {
            drawChargeStreaks(this._slot("chargeStreaks", e.id), e, this._renderClock?.now?.() ?? performance.now());
          }
          this._drawUnit(e, colorByOwner, state, {
            visualOverride: visualUnitOverrideMap.get(e.id) || null,
            visualFrameStrip: visualFrameStripOverrideMap.get(e.kind) || visualFrameStripOverrideMap.get(liveRigKeyForEntity(e)) || null,
            projectedShadow: this._projectedUnitShadows?.hasShadowFor(e.id),
            rememberRenderContext: true,
          });
        });
      }
    });
    this._drawSafely("unitHover", () => this._unitHover?.update(units, this._liveRigPools.liveUnitRigs, feedbackView.hoverUnitId));
    this._drawSafely("unitFalls", () => this._groundDecals?.falls?.draw(this.visualNow()));
    this._drawSafely("modelShadows", () => this._projectedUnitShadows?.flushModelShadows());
    time("renderer.forestUnitOutlines", () => {
      this._drawSafely(
        "forestUnitOutlines",
        () => this._drawConcealmentTileUnitOutlines(units, state, colorByOwner, {
          posts,
          renderContexts: this._unitRenderContexts,
          visualUnitOverrides: visualUnitOverrideMap,
          visualFrameStripOverrides: visualFrameStripOverrideMap,
        }),
      );
    });
    time("renderer.concealmentUnitOutlines", () => {
      this._drawSafely(
        "concealmentUnitOutlines",
        () => this._drawConcealmentUnitOutlines(visionOnlyUnits, state, colorByOwner, {
          visualUnitOverrides: visualUnitOverrideMap,
          visualFrameStripOverrides: visualFrameStripOverrideMap,
        }),
      );
    });
    // Selection rings are in a layer below units, so selected units stay readable
    // while the ring remains visible around the silhouette. Forest outlines and HP
    // bars stay above the unit layer.
    time("renderer.selectionHp", () => {
      if (PIXI.BufferUsage) {
        this._hpBatch ??= new HpBarBatch(PIXI, this.layers.hpBars);
        this._hpBatch.active = this.layers.hpBars.rtsBatchEnabled && this._hpBatch.canBatch(regularEntities);
      }
      for (const e of regularEntities) {
        this._drawSafely(`selectionHp:${e.kind || "unknown"}`, () => {
          const ownerColor = this._tintFor(e.owner, colorByOwner);
          if (e.visionOnly) this._drawAboveFogHp(e, feedbackView, ownerColor);
          else this._drawSelectionAndHp(e, selection, feedbackView, ownerColor);
        });
      }
      this._hpBatch?.flush(this._pools.hpBars, this._seen.hpBars, this._healthBarScale);
    });
    time("renderer.shotReveals", () => {
      for (const e of shotReveals) {
        liveIds.add(e.id);
        this._drawEntitySafely("shotReveal", e, "shotReveals", () => {
          this._drawShotRevealUnit(e, colorByOwner, state, {
            visualOverride: visualUnitOverrideMap.get(e.id) || null,
            visualFrameStrip: visualFrameStripOverrideMap.get(e.kind) || visualFrameStripOverrideMap.get(liveRigKeyForEntity(e)) || null,
          });
          this._drawAboveFogHp(e, feedbackView, this._tintFor(e.owner, colorByOwner));
        });
      }
    });
    time("renderer.sweeps", () => {
      this._sweep();
      this._sweepSetupVisuals(liveIds);
      this._sweepTankMotion(liveIds);
      this._sweepFrameStripMotion(liveIds);
    });

    time("renderer.effectsOverlays", () => {
      this._recordRenderDiagnostic("renderer.graphics.clear.abilityObjects");
      gfxReset(this._abilityObjectGfx.clear());
      this._drawSafely("abilityObjects", () => this._drawAbilityObjects(feedbackView));
      this._recordRenderDiagnostic("renderer.graphics.clear.smokes");
      gfxReset(this._smokeGfx.clear());
      this._drawSafely("smokes", () => this._drawSmokes(feedbackView));
      this._smokeGfx.finish?.();
    });
    if (this._night) this._drawSafely("nightPrepare", () => this._night.prepare());
    time("renderer.directModels", () => this._directModels?.prepare());
    time("renderer.fogDraw", () => this._drawSafely("fog", () => this._drawFog(fog)));
    time("renderer.feedbackOverlays", () => {
      this._recordRenderDiagnostic("renderer.graphics.clear.groundFeedback");
      gfxReset(this._groundFeedbackGfx.clear());
      this._recordRenderDiagnostic("renderer.graphics.clear.feedback");
      gfxReset(this._feedbackGfx.clear());
      this._drawSafely("smokeCanisters", () => this._drawSmokeCanisters(feedbackView));
      this._drawSafely("commandFeedback", () => this._drawCommandFeedback(feedbackView));
      this._drawSafely("attackTargetPreview", () => this._drawAttackTargetPreview(feedbackView));
      this._drawSafely("mortarTargets", () => this._drawMortarTargets(feedbackView));
      this._drawSafely("mortarLaunches", () => this._drawMortarLaunches(feedbackView));
      this._drawSafely("mortarShells", () => this._drawMortarShells(feedbackView));
      const projectPoint = (anchor, point) => rocketUprightWorldPoint(this, anchor, point);
      const shells = feedbackView.liveMortarShells();
      this._drawSafely("grassFires", () => this._grassFires?.update(
        this._map, shells, reconciledGroundDecals, this.visualNow(), fog, resourceBounds, this._groundFeedbackGfx,
      ));
      this._drawSafely("vehicleExhaust", () => this._vehicleExhaust.update(regularEntities, shells, this.visualNow(), projectPoint));
      this._drawSafely("rocketTruckVisuals", () => this._rocketTruckVisuals.update(
        [], shells, colorByOwner, this.visualNow(), this._feedbackGfx, { directionalRacks: true, projectPoint, night: this._night },
      ));
      this._drawSafely("mortarImpacts", () => this._drawMortarImpacts(feedbackView));
      this._drawSafely("artilleryLaunches", () => this._drawArtilleryLaunches(feedbackView));
      this._drawSafely("artilleryTargets", () => this._drawArtilleryTargets(feedbackView));
      this._drawSafely("artilleryImpacts", () => this._drawArtilleryImpacts(feedbackView));
      this._drawSafely("panzerfaustShots", () => this._drawPanzerfaustShots(feedbackView));
      this._drawSafely("panzerfaustImpacts", () => this._drawPanzerfaustImpacts(feedbackView));
      this._drawSafely("selectedUnitRanges", () => this._drawSelectedUnitRanges(feedbackView));
      this._drawSafely("breakthroughAuras", () => this._drawBreakthroughAuras(feedbackView, regularEntities));
      this._drawSafely("abilityTargetPreview", () => this._drawAbilityTargetPreview(feedbackView));
      this._drawSafely("pointTargetPreview", () => drawTankPointPreview(this._groundFeedbackGfx, feedbackView.pointTargetPreview));
      this._drawSafely("antiTankGunSetupPreview", () => this._drawAntiTankGunSetupPreview(feedbackView));
      this._drawSafely("orderPlan", () => this._drawOrderPlan(feedbackView));
      this._drawSafely("debugPathOverlay", () => this._drawDebugPathOverlay(feedbackView, regularEntities));
      this._drawSafely("rallyPoints", () => this._drawRallyPoints(feedbackView));
      this._drawSafely("resourceMiningPreview", () => this._drawResourceMiningPreview(feedbackView));
      this._drawSafely("muzzleFlashes", () => this._drawMuzzleFlashes(feedbackView, colorByOwner));
      this._feedbackGfx.finish?.();
      this._drawSafely("missToasts", () => this._drawMissToasts(feedbackView));
    });
    time("renderer.placement", () => {
      this._drawSafely("placement", () => this._drawPlacement(feedbackView, fog));
      this._drawSafely("labRuler", () => this._labRulerOverlay.render(feedbackView?.labRuler, {
        tileSize: this._map?.tileSize,
        zoom: camera?.zoom,
      }));
    });
  }
  _beginRenderFrame() {
    resetUnitModels(this);
    // Capture readiness is a property of the current rendered frame. A texture can
    // legitimately be unavailable while an atlas is loading, then render normally
    // once it resolves; do not keep that transient fallback pinned forever.
    this._renderAttemptHadError = false;
    this._missingTextureEntityIds.clear();
  }
  _drawSafely(label, draw) {
    const safeLabel = this._profiler && diagnosticSegment(label);
    if (safeLabel) this._recordRenderDiagnostic(`renderer.redraw.attempt.${safeLabel}`);
    try {
      draw();
      if (safeLabel) this._recordRenderDiagnostic(`renderer.redraw.completed.${safeLabel}`);
      return true;
    } catch (err) {
      if (safeLabel) this._recordRenderDiagnostic(`renderer.redraw.failed.${safeLabel}`);
      this._recordRenderError(label, err);
      return false;
    }
  }

  _drawEntitySafely(label, entity, fallbackPool, draw) {
    const safeLabel = this._profiler && diagnosticSegment(label);
    if (safeLabel) this._recordRenderDiagnostic(`renderer.redraw.attempt.${safeLabel}`);
    try {
      draw();
      if (safeLabel) this._recordRenderDiagnostic(`renderer.redraw.completed.${safeLabel}`);
      return true;
    } catch (err) {
      if (safeLabel) this._recordRenderDiagnostic(`renderer.redraw.failed.${safeLabel}`);
      this._recordRenderError(`${label}:${entity?.kind || "unknown"}`, err);
      try {
        this._drawMissingTexture(entity, fallbackPool);
      } catch (fallbackErr) {
        this._recordRenderError(`${label}:missingTexture`, fallbackErr);
      }
      return false;
    }
  }

  _recordRenderDiagnostic(label, amount = 1) {
    this._profiler?.recordDiagnosticCounter?.(label, amount);
  }

  _recordKnownRenderDiagnostics(labels, counts) {
    const profiler = this._profiler;
    if (!profiler) return;
    if (typeof profiler.recordKnownDiagnosticCounters === "function") {
      profiler.recordKnownDiagnosticCounters(labels, counts);
      return;
    }
    const length = Math.min(labels?.length || 0, counts?.length || 0);
    for (let i = 0; i < length; i += 1) {
      for (let remaining = Math.trunc(counts[i] || 0); remaining > 0; remaining -= 1) {
        profiler.recordDiagnosticCounter?.(labels[i], 1);
      }
    }
  }

  groundDecalDiagnostics() {
    return this._groundDecals?.diagnostics?.() || {
      totalStamped: 0,
      pendingDecals: 0,
      textureUpdateCount: 0,
      textureWidth: 0,
      textureHeight: 0,
      downsample: 0,
      layerChildCount: 0,
      assetStatus: "idle",
    };
  }

  visualSampleDiagnostics() {
    return this._visualSamples?.diagnostics?.() || {
      visibleSamples: 0,
      invalidSamples: 0,
      totalRendered: 0,
      sampleDisplayObjects: 0,
      labelDisplayObjects: 0,
      layerChildCount: 0,
    };
  }

  visualUnitOverrideDiagnostics() {
    return this._visualUnitOverrideDiagnostics || {
      rules: 0,
      activeOverrides: 0,
      errors: 0,
      candidateCount: 0,
    };
  }

  _visualUnitRigCandidateRegistry() {
    if (!this._visualUnitRigCandidates) {
      this._visualUnitRigCandidates = compileVisualUnitRigCandidates();
    }
    return this._visualUnitRigCandidates;
  }

  _resolveVisualUnitOverridesSafely(rules, entities) {
    try {
      return this._resolveVisualUnitOverrides(rules, entities);
    } catch (err) {
      const error = Object.freeze({
        reason: "resolver-error",
        ruleId: "renderer",
        index: -1,
        candidateId: "",
        message: `Visual unit override resolution failed: ${err?.message || String(err)}`,
      });
      const result = {
        overrides: new Map(),
        errors: [error],
        diagnostics: Object.freeze({
          rules: Array.isArray(rules) ? rules.length : 0,
          activeOverrides: 0,
          errors: 1,
        }),
      };
      this._visualUnitOverrideDiagnostics = {
        ...result.diagnostics,
        candidateCount: this._visualUnitRigCandidates?.definitions?.size || 0,
      };
      publishVisualUnitOverrideDiagnostics(result);
      this._recordRenderError("visualUnitOverrides", err);
      this._recordRenderDiagnostic("renderer.visualUnitOverrides.active", 0);
      this._recordRenderDiagnostic("renderer.visualUnitOverrides.invalid", 1);
      return result;
    }
  }

  _resolveVisualUnitOverrides(rules, entities) {
    if (!Array.isArray(rules) || rules.length === 0) {
      const empty = {
        overrides: new Map(),
        errors: [],
        diagnostics: { rules: 0, activeOverrides: 0, errors: 0 },
      };
      this._visualUnitOverrideDiagnostics = {
        ...empty.diagnostics,
        candidateCount: this._visualUnitRigCandidates?.definitions?.size || 0,
      };
      publishVisualUnitOverrideDiagnostics(empty);
      return empty;
    }
    const registry = this._visualUnitRigCandidateRegistry();
    const resolved = resolveVisualUnitOverrides(rules, entities, registry.definitions, {
      candidateErrors: registry.errors,
    });
    this._visualUnitOverrideDiagnostics = {
      ...resolved.diagnostics,
      candidateCount: registry.definitions.size,
    };
    publishVisualUnitOverrideDiagnostics(resolved);
    for (const error of resolved.errors) {
      this._recordRenderError(
        `visualUnitOverride:${error.ruleId}:${error.reason}`,
        new Error(error.message),
      );
    }
    this._recordRenderDiagnostic("renderer.visualUnitOverrides.active", resolved.overrides.size);
    this._recordRenderDiagnostic("renderer.visualUnitOverrides.invalid", resolved.errors.length);
    return resolved;
  }

  _resolveVisualFrameStripOverrides(entries) {
    const resolved = new Map();
    const list = Array.isArray(entries) ? entries : [];
    for (const entry of list) {
      const kind = typeof entry?.kind === "string" ? entry.kind : "";
      const rigKey = typeof entry?.rigKey === "string" && entry.rigKey ? entry.rigKey : kind;
      const strips=Array.isArray(entry?.directionalStrips)?entry.directionalStrips:[entry?.strip];
      if(!kind||!strips.length||strips.some(strip=>!strip?.enabled||!strip?.image))continue;
      const pages=strips.map(strip=>({strip,texture:this._visualFrameStripTextureFor(kind,strip)}));
      if(pages.every(page=>page.texture))resolved.set(rigKey,pages.length===1?pages[0]:{...pages[0],directionalPages:pages});
    }
    this._recordRenderDiagnostic("renderer.visualFrameStripOverrides.active", resolved.size);
    return resolved;
  }

  _visualFrameStripTextureFor(kind, strip) {
    const key = `${kind}:${strip.imageVersion || strip.image}`;
    if (this._visualFrameStripTextures.has(key)) {
      return this._visualFrameStripTextures.get(key);
    }
    if (!this._visualFrameStripTextureLoads.has(key)) {
      const load = this._trackVisualAsset(`visual-frame-strip:${key}`, loadFrameStripTexture(PIXI, strip)
        .then((texture) => {
          return this._storeLoadedTexture(this._visualFrameStripTextures, key, texture);
        })
        .catch((err) => {
          if (this._destroyed) return null;
          this._visualFrameStripTextures.set(key, null);
          console.warn(`RTS visual frame strip disabled for ${kind}: ${err?.message || err}`);
          throw err;
        }), { kind, source: "visualFrameStrip" });
      this._visualFrameStripTextureLoads.set(key, load);
    }
    return null;
  }

  _drawMissingTexture(entity, poolName) {
    if (!entity || entity.id == null || !this._pools?.[poolName]) return;
    if (Number.isInteger(entity.id)) this._missingTextureEntityIds.add(entity.id);
    const g = this._slot(poolName, entity.id);
    if (poolName === "units") applyWorldYDepth(g, entity);
    const x = Number.isFinite(entity.x) ? entity.x : 0;
    const y = Number.isFinite(entity.y) ? entity.y : 0;
    const size = MISSING_TEXTURE_SIZE_PX;
    const half = size / 2;
    const cell = size / 2;
    g.position.set(x, y);
    gfxStroke(g, 2, 0x0b0710, 0.95);
    gfxFill(g, MISSING_TEXTURE_MAGENTA, 1);
    gfxRect(g, -half, -half, cell, cell);
    gfxRect(g, 0, 0, cell, cell);
    gfxFill(g, MISSING_TEXTURE_DARK, 1);
    gfxRect(g, 0, -half, cell, cell);
    gfxRect(g, -half, 0, cell, cell);
    gfxNoFill(g);
    gfxStroke(g, 2, 0xffffff, 0.85);
    gfxRect(g, -half, -half, size, size);
  }

  _recordRenderError(label, err) {
    this._renderAttemptHadError = true;
    this._lastRenderErrorFrame = this._renderFrameCount;
    const now = typeof performance !== "undefined" && typeof performance.now === "function"
      ? performance.now()
      : Date.now();
    const record = this._renderErrors.get(label) || { count: 0, lastLogAt: -Infinity, lastMessage: "" };
    record.count += 1;
    record.lastMessage = err?.stack || err?.message || String(err);
    this._renderErrors.set(label, record);
    globalThis.__rtsRenderErrors = {
      total: Array.from(this._renderErrors.values()).reduce((sum, item) => sum + item.count, 0),
      labels: Object.fromEntries(
        Array.from(this._renderErrors.entries()).map(([key, value]) => [key, value.count]),
      ),
      latest: { label, message: record.lastMessage },
    };
    if (record.count <= 3 || now - record.lastLogAt >= RENDER_ERROR_LOG_INTERVAL_MS) {
      record.lastLogAt = now;
      console.error(`[RTS_RENDER] skipped ${label} after render error`, err);
    }
  }

  // --- Entity drawing ------------------------------------------------------

  /**
   * Resolve a per-owner tint table for this frame: own player uses their assigned
   * color, others use their own color from the players list, neutral falls back to
   * a muted grey (resources are drawn with their own palette, not the owner tint).
   * @private
   * @returns {Map<number, number>} owner id -> 0xRRGGBB
   */
  /**
   * @private
   * @returns {number} tint for an owned entity (grey for neutral / unknown owner)
   */
  /**
   * Resolve the current visual transition progress for a deployed weapon.
   * The server only sends the discrete setup state, so the client smooths the
   * transition locally between snapshots.
   * @private
   * @param {{id:number, setupState?:string}} e
   * @returns {{prongFactor:number, barrel:boolean}}
   */
  /**
   * Fetch (or lazily create) a pooled Graphics for `id` in `poolName`, mark it seen,
   * make it visible, and clear it ready for redraw.
   * @private
   * @returns {PIXI.Graphics}
   */
  /** Soft circular drop shadow at (cx,cy) with the given radius. @private */
  /**
   * Drop setup-animation state for entities that are no longer visible.
   * @private
   * @param {Set<number>} liveIds
   */
  /**
   * Drop track-animation state for tanks that are no longer visible.
   * @private
   * @param {Set<number>} liveIds
   */
  /**
   * Derive visual tread movement from actual interpolated tank movement.
   * @private
   * @param {{id:number,x:number,y:number,owner:number,state?:string}} e
   * @param {number} facing
   * @param {import("./state.js").GameState} state
   * @param {{halfLen:number,halfWidth:number}} body
   */
  /**
   * Low-poly PS1 silhouettes tinted by owner. The shapes are intentionally neutral:
   * no national insignia, flags, stars, crosses, eagles, or historical unit badges.
   * @private
   */
  /**
   * Draw a firing reveal on layers above fog. Event-backed `shotReveal` ghosts are visual-only;
   * snapshot-backed `aboveFogReveal` entities remain authoritative and interactive.
   * @private
   */
  /**
   * Blocky footprint tinted by owner, with a plain two-letter stencil. Under
   * construction (`buildProgress < 1`) → translucent body; construction and
   * deconstruction status use the HP bar layer. Producing (`prodProgress`) →
   * a top-edge progress bar.
   * @private
   */
  /**
   * Resource node: ore or oil seep. Size scales with `remaining`.
   * Dim explored nodes outside current vision.
   * @private
   */
  /**
   * Selection ring (own=green, enemy=red, neutral=yellow) for selected entities, and
   * one status bar above any entity that is damaged, selected, constructing, or
   * deconstructing.
   * @private
   */
  // --- Geometry helpers for rings / hp bars --------------------------------

  /**
   * Footprint-aware selection ring geometry (slightly flattened ellipse hugging the
   * base of the silhouette).
   * @private
   * @returns {{rx:number, ry:number, cy:number}}
   */
  /**
   * Draw a status bar centered above the entity. HP color steps from good→mid→low;
   * construction/deconstruction can supply their own progress fraction.
   * @private
   */
  /**
   * Show/hide the queued-unit count label for a building. Pooled by entity id.
   * @private
   */
  // --- Overlays ------------------------------------------------------------

  /**
   * Draw the fog overlay from the Fog grids: unexplored = heavily dimmed, explored =
   * dimmed at MAIN_MAP_FOG_EXPLORED_ALPHA, visible = clear. Rendered in world space over the
   * whole map; merged into horizontal runs per row to keep the rect count low.
   * @private
   */
  /**
   * @private
   * @returns {0|1|2|3} 0 visible, 1 explored (dim), 2 unexplored (dark), 3 unexplored impassable (light dim)
   */
  /**
   * Draw the build placement ghost from the feedback view: footprint-sized
   * rounded-rect tinted green (valid) or red (invalid), at the candidate tile.
   * @private
   */
  /** Draw short-lived local markers for issued move / attack commands. @private */
  /** Draw anti-tank gun setup and selected deployed field-of-fire wedges. @private */
  /** Draw selected own units' server-accepted active + queued order plan. @private */
  /**
   * Draw rally-point markers for selected own unit-producing buildings: a faint line from the
   * building to the rally point and a small flag at the point. Appends to the feedback graphics,
   * which `_drawCommandFeedback` clears earlier this frame.
   * @private
   */
  /** Draw the resource hover's nearest Resource Depot mining link. @private */
  /**
   * Draw a brief muzzle flash on the attacker plus a yellow tracer line to the
   * target.
   * Size scales by attacker kind (tank > anti-tank gun > MG > rifleman).
   * @private
   */
  /**
   * Tear down the whole renderer: destroy every pooled and long-lived display
   * object, the terrain texture, detach the canvas, and destroy the PIXI app
   * (and its WebGL context). Guards against being called twice. main.js's
   * Match.destroy() calls this on rematch so we don't leak a context per game.
   */
  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    destroyUnitModels(this);
    destroyCliffLoam(this, { releaseTexture: true });
    this._cliffs?.destroy();
    this._cliffs = null;
    this.app?.ticker?.stop?.();
    // Per-id pooled display objects across every layer. HP bars are containers
    // whose immutable Graphics children must be released with the pool entry.
    for (const key of Object.keys(this._pools)) {
      const pool = this._pools[key];
      for (const g of pool.values()) {
        g.destroy(key === "hpBars" || key === "aboveFogHpBars" ? { children: true } : undefined);
      }
      pool.clear();
    }
    if (this._queueLabelPool) {
      for (const t of this._queueLabelPool.values()) t.destroy();
      this._queueLabelPool.clear();
    }
    if (this._missToastPool) {
      for (const t of this._missToastPool.values()) t.destroy();
      this._missToastPool.clear();
    }
    this._healthIcons?.destroy();
    this._unitHover?.destroy();
    this._hpBatch?.destroy();
    this._unseen.clear();
    this._fogRenderFog = null;
    this._fogRenderKey = null;
    this._fogRenderMap = null;
    this._setupVisuals.clear();
    this._assetReadiness?.clear?.();
    this._missingTextureEntityIds?.clear?.();
    this._tankMotion.clear();
    this._unitRenderContexts.clear();
    this._swordReadyTargets?.clear();
    this._pintleShots?.clear();
    if (this._liveRigPools) {
      for (const pool of Object.values(this._liveRigPools)) {
        for (const instance of pool.values()) instance.destroy();
        pool.clear();
      }
    }
    for (const id of [...this._forestUnitOutlineGroups.keys()]) {
      this._destroyForestUnitOutlineGroup(id);
    }
    this.layers.concealmentUnitOutlines.filters = null;
    this._concealmentUnitOutlineFilter?.destroy?.();
    this._concealmentUnitOutlineFilter = null;
    destroyRendererTextureMap(this._buildingPngRigAtlasTextures);
    destroyRendererTextureMap(this._liveFrameStripTextures);
    destroyRendererTextureMap(this._visualFrameStripTextures);
    this._visualFrameStripTextureLoads?.clear?.();
    this._lineProjectileTrails.clear();

    this._fogGfx.destroy();
    this._vehicleExhaust?.destroy();
    this._rocketTruckVisuals?.destroy();
    this._throwSwordVisuals?.destroy();
    this._resourceModels?.destroy();
    this._compactImpacts?.destroy();
    this._discipleProjectiles?.destroy();
    this._groundFeedbackGfx.destroy();
    this._feedbackGfx.destroy();
    this._smokeGfx.destroy();
    this._abilityObjectGfx.destroy();
    this._placementGfx.destroy();
    this._labRulerOverlay.destroy();
    this._dragGfx.destroy();
    this._groundDecals?.wreckageAtlas?.close();
    this._groundDecals?.destroy();
    this._groundDecals?.wetSoil?.destroy();
    this._groundDecals = null;
    this._trenchSprites?.destroy();
    this._trenchDecals?.destroy();
    this._trenchDecals = null;
    this._visualSamples?.destroy();
    this._visualSamples = null;
    (this._cycleNight ?? this._night)?.destroy();
    this._night = this._cycleNight = null;
    this._projectedUnitShadows?.destroy();
    this._projectedUnitShadows = null;
    this._gpuShadowTimer?.destroy?.();
    this._gpuShadowTimer = null;
    this._doodads?.destroy();
    this._doodads = null;
    destroyTerrainMaterials(this);
    // Cached terrain sprite + its generated texture.
    if (this._terrainSprite) {
      this._terrainSprite.destroy(true);
      this._terrainSprite = null;
    }
    this._setupVisuals.clear();
    // Detach the canvas from the DOM, then destroy the app + WebGL context.
    const view = this.app.canvas;
    if (view && view.parentNode) view.parentNode.removeChild(view);
    this._mapTiltPresentation?.destroy();
    this.app.destroy({ removeView: true }, { children: true, texture: true, textureSource: true });
  }
}
function destroyRendererTextureMap(map) {
  if (!map) return;
  for (const texture of map.values()) destroyRendererOwnedTexture(texture);
  map.clear?.();
}

function destroyRendererOwnedTexture(texture) {
  destroyTeamPaintTextures(texture);
  if (!texture?.rtsRendererOwnedTexture) return;
  if (texture.destroyed) return;
  texture.destroy?.(true);
  texture.source?.destroy?.();
}

function buildStaticMapWithDoodads(map) {
  buildStaticTerrainMap.call(this, map, {
    bakeLongShadows: shouldBakeLongTerrainShadows(
      this._castShadowsEnabled,
      this._projectedUnitShadows?.supported,
    ),
  });
  this._projectedUnitShadows?.setMap(this._map);
  this._doodads?.replace(map?.doodads || []);
}

function replaceStaticDoodads(records) {
  return this._doodads?.replace(records) || 0;
}

function patchStaticDoodads(update) {
  return this._doodads?.patch(update) || 0;
}

function updateStaticDoodadVisibility(camera) {
  return this._doodads?.updateVisibility(camera, this) || 0;
}

Object.assign(Renderer.prototype, {
  ensureGraphicsAssets,
  _infantryFrameStrip,
  _vehicleFrameStrip,
  buildStaticMap: buildStaticMapWithDoodads,
  replaceStaticDoodads,
  patchStaticDoodads,
  updateStaticDoodadVisibility,
  previewStaticTerrain,
  updateStaticTerrainTiles,
  _initGroundDecalsForMap,
  _initTrenchesForMap,
  _drawGroundDecals,
  _drawTrenches,
  trenchDiagnostics,
  _drawOccupiedTrenches,
  _drawVisualSamples,
  _ownerColors,
  _tintFor,
  _deployedWeaponSetupVisual,
  _slot,
  _staticSlot,
  _shadow,
  _vehicleShadow,
  _sweepFrameStripMotion,
  _sweepSetupVisuals,
  _sweepTankMotion,
  _tankMotionVisual,
  _frameStripMovementVisual,
  _drawUnit,
  _attachForestUnitOutline,
  _destroyForestUnitOutlineGroup,
  _drawConcealmentUnitOutlines,
  _drawConcealmentTileUnitOutlines,
  _rigRenderContextFor,
  _drawShotRevealUnit,
  _drawAboveFogHp,
  _drawBuilding,
  _drawResource,
  _drawSelectionAndHp,
  _ringRadius,
  _hpBar,
  _hpBarSlot,
  _queueLabel,
  _drawFog,
  _fogLevel,
  _drawPlacement,
  _drawCommandFeedback,
  _drawAttackTargetPreview,
  _drawSmokeCanisters,
  _drawArtilleryLaunches,
  _drawArtilleryTargets,
  _drawArtilleryImpacts,
  _drawPanzerfaustShots,
  _drawPanzerfaustImpacts,
  _drawAbilityObjects,
  _drawAbilityTargetPreview,
  _drawBreakthroughAuras,
  _drawSelectedUnitRanges,
  _drawSelectedMortarRanges,
  _drawSmokes,
  _drawAntiTankGunSetupPreview,
  _drawOrderPlan,
  _drawDebugPathOverlay,
  _drawRallyPoints,
  _drawResourceMiningPreview,
  _drawMuzzleFlashes,
  _drawMissToasts,
  _drawMortarLaunches,
  _drawMortarTargets,
  _drawMortarShells,
  _drawMortarImpacts,
  drawSelectionBox,
  _sweep,
});

function diagnosticSegment(label) {
  return String(label || "unknown").replace(/[^A-Za-z0-9_.:-]/g, "_").slice(0, 48) || "unknown";
}
