import { HpBarBatch, healthBarWorldScale } from "../../client/src/renderer/hp_bar_batch.js";
import { KIND, SETUP } from "../../client/src/protocol.js";
import {
  _drawAboveFogHp,
  _drawSelectionAndHp,
  _hpBar,
  _hpBarSlot,
} from "../../client/src/renderer/entities.js";
import { buildingProgressStatus } from "../../client/src/renderer/entity_state.js";
import { assert } from "./assertions.mjs";
import { installFakePixi } from "./pixi_fakes.mjs";
import {renderFrameStripUnit} from '../../client/src/renderer/rigs/frame_strip_runtime.js';
import {STRIP as mortarPrototype} from '../../client/src/renderer/rigs/mortar_prototype_metadata.js';
import {createInspectionPngPixiFactory,FakeContainer} from '../helpers/rig_inspection_pixi.mjs';
import { projectRendererWorldPoint, uprightWorldPoint } from '../../client/src/renderer/upright_unit_sprite.js';
import { infantryModelHelmetHeight } from "../../client/src/renderer/rigs/infantry_ground_alignment.js";
import { _infantryFrameStrip } from '../../client/src/renderer/directional_strips.js';

const restorePixi = installFakePixi();
try {
  const constructionStatus = buildingProgressStatus({
    kind: KIND.STEEL_MINE,
    hp: 5,
    maxHp: 50,
    buildProgress: 0.5,
  });
  assert(
    constructionStatus?.fraction === 0.5,
    "construction status bars follow authoritative build progress instead of scaffold HP",
  );
  const makeBar = () => {
    return _hpBarSlot.call({
      _pools: { hpBars: new Map() },
      _seen: { hpBars: new Set() },
      layers: { hpBars: new PIXI.Container() },
    }, 1);
  };
  {
    const layers = { hpBars: new PIXI.Container() };
    const batch = new HpBarBatch({
      ...PIXI, BufferUsage: { VERTEX: 1, COPY_DST: 2 },
      Buffer: class {
        setDataWithSize(data, count) { this.upload = data.slice(0, count); }
      },
    }, layers.hpBars);
    const pool = new Map(), seen = new Set();
    const renderer = { _hpBatch: batch, _pools: { hpBars: pool }, _seen: { hpBars: seen }, layers };
    const unit = { kind: KIND.RIFLEMAN, x: 120, y: 210, hp: 60, maxHp: 120 };
    batch.active = batch.canBatch([unit]);
    assert(batch.active && !batch.canBatch([{ kind: KIND.WAR_ADEPT }]), "Dao overlays stay interleaved");
    const draw = (id, x) => {
      const slot = _hpBarSlot.call(renderer, id);
      _hpBar.call(renderer, slot, { ...unit, x }, null, 0xff0000);
      return slot;
    };
    const first = draw(1, 120);
    for (let i = 2; i <= 130; i++) draw(i, i);
    batch.flush(pool, seen);
    const rows = batch.buffer.upload;
    assert(!first.renderable && batch.mesh.geometry.instanceCount === 130 * 9,
      "ordinary bars upload a background, a fill and all dividers, growing as needed");
    assert(rows[8] === Math.fround(120 - first.rtsHalfWidth) && rows[10] === Math.fround(first.rtsHalfWidth) && rows[12] === 255,
      "half health fills half the width with the owner tint");
    assert(rows[7] === 229.5 && rows[15] === 255 && rows[23] === 242.25,
      "alpha bytes retain fractional precision until the shader applies local tint");
    assert(rows[18] === 0.75 && rows[66] === 1.5, "minor and major dividers retain widths");
    seen.clear();
    draw(2, 90);
    draw(1, 170);
    batch.flush(pool, seen);
    assert(batch.mesh.geometry.instanceCount === 18 && batch.buffer.upload[8] === Math.fround(170 - first.rtsHalfWidth),
      "only visible bars upload, retaining pool order across moves");
    const normalScale = healthBarWorldScale(1);
    assert(normalScale === 1.25, "health bars are 25% larger at standard zoom");
    const zoom = 0.4;
    const scale = renderer._healthBarScale = healthBarWorldScale(zoom);
    draw(1, 170);
    batch.flush(pool, seen, scale);
    assert(Math.abs(batch.buffer.upload[10] * zoom / (first.rtsHalfWidth * normalScale) - 0.88) < 0.001,
      "zoomed-out batched fills retain 88% of their normal screen width");
    const batchedY = batch.buffer.upload[9];
    assert(Math.abs(batch.buffer.upload[11] - first.rtsBarHeight * scale) < 0.001,
      "batched fill height follows the same scale as width");
    batch.active = false;
    draw(1, 220);
    batch.flush(pool, seen, scale);
    assert(!batch.mesh.visible && first.renderable && first.rtsFill.visible, "fallback restores the graphics");
    assert(first.scaleX === scale && first.scaleY === scale && Math.abs(first.y - batchedY) < 0.001,
      "fallback bars use the same scale and vertical anchor as the batch");
    batch.destroy();
    assert(batch.mesh.destroyed && batch.mesh.geometry.destroyed && batch.mesh.shader.destroyed, "batch teardown");
  }
  const directDisciple = {id: 4, x: 60, y: 100, kind: KIND.WARRIOR, hp: 50, maxHp: 100};
  const directDiscipleBar = makeBar();
  const model = { modelSize: 192, visualTopY: 50 };
  const scene = { _liveRigPools: { liveUnitRigs: new Map([[4, model]]) } };
  _hpBar.call(scene, directDiscipleBar, directDisciple);
  assert(directDiscipleBar.y === 44, "direct models retain the authored disciple clearance");
  model.strip = { uprightBillboard: true };
  _hpBar.call(scene, directDiscipleBar, directDisciple);
  assert(directDiscipleBar.y === 44, "item glow preserves the same HP height");
  const bar = makeBar();
  const towerBar = makeBar();
  _hpBar.call({ _map: { tileSize: 32 } }, towerBar, {
    kind: KIND.OBSERVATION_POST, owner: 1, x: 100, y: 200, hp: 100, maxHp: 100,
  });
  assert(towerBar.y < 80, "Observation Post health bar clears the tall canvas, not its ground footprint");
  const tower = { kind: KIND.OBSERVATION_POST, owner: 1, x: 100, y: 200, hp: 100, maxHp: 100 };
  const flatTop = towerBar.y;
  const tiltedRenderer = {
    _map: { tileSize: 32 }, _mapTiltDegrees: 45,
    app: { renderer: { screen: { width: 800, height: 600 } } },
    world: { scale: { x: 1 }, x: 400, y: 300 },
  };
  _hpBar.call(tiltedRenderer, towerBar, tower);
  const uprightTop = uprightWorldPoint(tiltedRenderer, tower, { x: tower.x, y: flatTop });
  assert(towerBar.y === uprightTop.y && towerBar.y !== flatTop,
    "the renderer prewarps the tower bar with its upright sprite");
  const rifleman = { id: 42, kind: KIND.RIFLEMAN, x: 85, y: 120, hp: 20, maxHp: 40 };
  const groundAnchor = { x: rifleman.x, y: rifleman.y + 10 };
  const helmet = { x: groundAnchor.x, y: groundAnchor.y - infantryModelHelmetHeight(false, false, 0, 0) };
  const soldier = { rawRifleman3d: true, modelSize: 80, visualTopY: helmet.y, groundAnchor };
  const infantryBar = makeBar();
  for (const zoom of [0.4, 1, 2, 8]) {
    for (const tilt of [0, 35]) {
      const renderer = {
        ...tiltedRenderer, _mapTiltDegrees: tilt,
        _liveRigPools: { liveUnitRigs: new Map([[rifleman.id, soldier]]) },
        _infantryFrameStrip,
        _healthBarScale: healthBarWorldScale(zoom),
        world: { ...tiltedRenderer.world, scale: { x: zoom } },
      };
      _hpBar.call(renderer, infantryBar, rifleman);
      const uprightHelmet = uprightWorldPoint(renderer, groundAnchor, helmet);
      const head = projectRendererWorldPoint(renderer, uprightHelmet);
      const bottom = projectRendererWorldPoint(renderer, {
        x: infantryBar.x, y: infantryBar.y + 5 * infantryBar.scaleY,
      });
      assert(Math.abs(bottom.x - head.x) < 1e-8 && Math.abs(head.y - bottom.y - 3) < 1e-8,
        "the infantry bar's lower edge stays three screen pixels above the model helmet");
      const idleY = infantryBar.y;
      _hpBar.call(renderer, infantryBar, { ...rifleman, state: "move", facing: 2 });
      assert(infantryBar.y === idleY, "the 3D rifleman bar ignores sprite-frame selection");
    }
  }
  const packedHeight = infantryModelHelmetHeight(true, false, 0, Math.PI);
  const setupHeight = infantryModelHelmetHeight(true, false, 0.5, Math.PI);
  const deployedHeight = infantryModelHelmetHeight(true, false, 1, Math.PI);
  assert(packedHeight > setupHeight && setupHeight > deployedHeight,
    "the machine gunner's helmet anchor lowers through deployment");
  assert(infantryModelHelmetHeight(true, true, 0, 0) === infantryModelHelmetHeight(true, true, 1, Math.PI),
    "the trench anchor stays steady through deployment and turning");

  // A static Lab override has no infantry/setup animation flags, but its bar
  // must still clear the authored tube rather than use the legacy body radius.
  const mortar={id:77,kind:KIND.MORTAR_TEAM,x:100,y:120,hp:75,maxHp:75,facing:Math.PI/2,weaponFacing:Math.PI/3};
  const mortarHarness={_liveRigPools:{liveUnitRigs:new Map()},_seen:{liveUnitRigs:new Set()},
    layers:{units:new FakeContainer()},_rigPixiFactory:createInspectionPngPixiFactory()};
  const mortarInstance=renderFrameStripUnit(mortarHarness,mortar,mortarPrototype,{},
    {poolName:'liveUnitRigs',layerName:'units',renderContext:{now:0}});
  const mortarBar=makeBar();
  _hpBar.call(mortarHarness,mortarBar,mortar);
  const tubeTop=mortar.y+(mortarPrototype.poseGeometry.frameBounds[0].y
    -mortarPrototype.frameOrigins[0][1])*mortarPrototype.worldScale;
  assert(mortarInstance.visualTopY===tubeTop,'static frame publishes its authored visible top');
  assert(mortarInstance.container.rotation===0,'upright NE candidate stays fixed at nonzero bearings');
  mortarInstance.update({...mortar,setupState:SETUP.DEPLOYED,facing:Math.PI,weaponFacing:-Math.PI/2});
  assert(mortarInstance.container.rotation===0,'deployed upright candidate keeps its authored orientation');
  assert(mortarBar.y===tubeTop-8,'static mortar HP bar clears the tube by eight world pixels');
  mortarInstance.destroy();

  const gunner = { id: 78, kind: KIND.MACHINE_GUNNER, x: 100, y: 120, hp: 50, maxHp: 50,
    occupiedTrenchId: 1, setupState: SETUP.DEPLOYED, facing: 0, weaponFacing: -3 * Math.PI / 4 };
  const trenchContext = { occupiedTrench: true, frameStripMoving: true };
  const infantryHarness = {
    ...mortarHarness,
    _liveRigPools: { liveUnitRigs: new Map() },
    _unitRenderContexts: new Map([[gunner.id, trenchContext]]),

    _visualFrameStripTextureFor: () => ({}),
    _infantryFrameStrip,
  };
  const texture = {};
  const { strip } = _infantryFrameStrip.call(infantryHarness, gunner, trenchContext);
  const gunnerBar = makeBar();
  _hpBar.call(infantryHarness, gunnerBar, gunner);
  const fallbackY = gunnerBar.y;
  assert(gunnerBar.x === gunner.x + 2, "fallback HP respects the NW trench translation");
  const gunnerInstance = renderFrameStripUnit(infantryHarness, gunner, strip, texture,
    { poolName: "liveUnitRigs", layerName: "units", renderContext: trenchContext });
  _hpBar.call(infantryHarness, gunnerBar, gunner);
  assert(gunnerBar.x === gunner.x + 2 && gunnerBar.y === gunnerInstance.visualTopY - 8,
    "live HP follows the sprite translation and clears its scaled top");
  assert(fallbackY === gunnerBar.y, "fallback and live HP agree for the same pose");
  gunnerInstance.destroy();

  _hpBar.call({ _map: { tileSize: 32 } }, bar, {
    kind: KIND.RIFLEMAN,
    owner: 1,
    x: 100,
    y: 120,
    hp: 20,
    maxHp: 40,
  }, null, 0x4878c8);
  assert(bar.rtsFill.tint === 0x4878c8, "health bar fill uses the owning player's color");
  assert(bar.rtsFill.scaleX === 0.5, "health bar fill retains authoritative HP fraction");
  assert(bar.children.length === 3 && !bar.rtsInsight,
    "ordinary health bars allocate no Disciple overlay graphics");
  assert(
    bar.rtsTicks.calls.filter((call) => call[0] === "drawRect").length === 2,
    "40 HP health bar rounds to three whole 15 HP segments",
  );
  assert(
    bar.rtsTicks.calls.filter((call) => call[0] === "drawRect").every((call) => call[3] === 0.75),
    "ordinary 15 HP dividers stay visible with three-quarter-pixel marks",
  );

  // Cultivator health/Insight geometry stays independent of world-center item overlays.
  for (const [kind, dao] of [[KIND.WIND_ADEPT,"wind"], [KIND.WAR_ADEPT,"war"], [KIND.MAGIC_ADEPT,"magic"]]) {
    const unit = { kind, dao, x: 100, y: 120, hp: 100, maxHp: 150, insight: 30 };
    const b = makeBar();
    _hpBar.call({}, b, unit);
    const rects = b.rtsInsight.calls.filter((call) => call[0] === "drawRect");
    assert(rects[0][2] === 5 && rects[0][4] === 2.5,
      "half-height Insight backing touches the HP background at y=5");
    assert(rects[1][2] === 5.5 && rects[1][4] === 1.5,
      "Insight fill is half-height within its backing");
    assert(b.rtsFill.calls.find((call) => call[0] === "drawRect")[4] === 4,
      "lowering the bar preserves its four-pixel HP fill height");
  }
  const worker = { kind: KIND.WORKER, x: 100, y: 120, hp: 40, maxHp: 40 };
  const serfBar = makeBar(), workerBar = makeBar();
  _hpBar.call({}, serfBar, worker, null, null, true, "cultivators");
  _hpBar.call({}, workerBar, worker, null, null, true, "kriegsia");
  assert(serfBar.y === workerBar.y + 2, "shared worker kind lowers only for the Cultivator faction");

  const presentedBars = { _pools: { hpBars: new Map() }, _seen: { hpBars: new Set() },
    layers: { hpBars: new PIXI.Container() }, _hpBarSlot, _hpBar };
  const presentedWorker = { ...worker, id: 88, factionId: "cultivators" };
  _drawSelectionAndHp.call(presentedBars, presentedWorker, new Set(), { showHealthBarsAlwaysEnabled: true });
  assert(presentedBars._pools.hpBars.get(88).y === serfBar.y,
    "faction identity on the detached presentation entity reaches worker HP geometry");

  const highHpBar = makeBar();
  _hpBar.call({ _map: { tileSize: 32 } }, highHpBar, {
    kind: KIND.RIFLEMAN,
    owner: 1,
    x: 100,
    y: 120,
    hp: 250,
    maxHp: 250,
  }, null, 0x4878c8);
  const highHpDividers = highHpBar.rtsTicks.calls.filter((call) => call[0] === "drawRect");
  const majorDividers = highHpDividers.filter((call) => call[3] === 1.5);
  assert(
    highHpDividers.length === 16 && majorDividers.length === 2,
    "250 HP health bar thickens two existing dividers without adding marks",
  );
  const halfWidth = -highHpBar.rtsFill.position.x;
  assert(
    Math.abs((majorDividers[0][1] + majorDividers[0][3] / 2) - (-halfWidth + 2 * halfWidth * 7 / 17)) < 0.001
      && Math.abs((majorDividers[1][1] + majorDividers[1][3] / 2) - (-halfWidth + 2 * halfWidth * 14 / 17)) < 0.001,
    "every seventh health-cell divider is heavier",
  );

  let barsDrawn = 0;
  const renderer = {
    _hpBarSlot() {
      barsDrawn += 1;
      return bar;
    },
    _hpBar() {},
  };
  const fullHealthRifleman = {
    id: 7,
    kind: KIND.RIFLEMAN,
    owner: 1,
    x: 100,
    y: 120,
    hp: 40,
    maxHp: 40,
  };
  _drawSelectionAndHp.call(renderer, fullHealthRifleman, new Set(), {
    showHealthBarsAlwaysEnabled: false,
  });
  assert(barsDrawn === 0, "full-health unselected units hide HP bars by default");
  _drawSelectionAndHp.call(renderer, fullHealthRifleman, new Set(), {
    showHealthBarsAlwaysEnabled: true,
  });
  assert(barsDrawn === 1, "always-show preference reveals full-health unit HP bars");

  for (const kind of [KIND.STEEL, KIND.OIL]) {
    _drawSelectionAndHp.call(renderer, {
      id: kind === KIND.STEEL ? 8 : 9,
      kind,
      owner: 0,
      x: 100,
      y: 120,
      hp: 1,
      maxHp: 1,
    }, new Set(), { showHealthBarsAlwaysEnabled: true });
  }
  assert(barsDrawn === 1, "always-show preference excludes underlying steel and oil patch HP");

  for (const kind of [KIND.STEEL_MINE, KIND.PUMP_JACK]) {
    _drawSelectionAndHp.call(renderer, {
      id: kind === KIND.STEEL_MINE ? 10 : 11,
      kind,
      owner: 1,
      x: 100,
      y: 120,
      hp: 100,
      maxHp: 100,
    }, new Set(), { showHealthBarsAlwaysEnabled: true });
  }
  assert(barsDrawn === 3, "always-show preference keeps extractor building HP visible");

  _drawAboveFogHp.call(renderer, {
    id: 12,
    kind: KIND.STEEL,
    owner: 0,
    x: 100,
    y: 120,
    hp: 1,
    maxHp: 2,
    aboveFogReveal: true,
  }, { showHealthBarsAlwaysEnabled: true });
  assert(barsDrawn === 3, "above-fog rendering also excludes raw resource HP bars");

  _drawAboveFogHp.call(renderer, {
    id: 13,
    kind: KIND.STEEL_MINE,
    owner: 1,
    x: 100,
    y: 120,
    hp: 100,
    maxHp: 100,
    aboveFogReveal: true,
  }, { showHealthBarsAlwaysEnabled: true });
  assert(barsDrawn === 4, "above-fog rendering keeps extractor building HP visible");

  const disciple = {
    id: 14, kind: KIND.WARRIOR, owner: 1, x: 100, y: 120,
    hp: 135, maxHp: 135, insight: 30, aboveFogReveal: true,
  };
  _drawSelectionAndHp.call(renderer, disciple, new Set(), {});
  _drawAboveFogHp.call(renderer, disciple, {});
  assert(barsDrawn === 6, "full-health Disciples retain insight overlays both below and above fog");

  const enemyDisciple = { ...disciple, id: 15, owner: 2 };
  _drawSelectionAndHp.call(renderer, enemyDisciple, new Set(), {});
  assert(barsDrawn === 7, "full-health enemy Disciples retain public insight overlays without selection");

  const discipleBar = makeBar();
  for (const dao of [null, "wind", "war", "magic"]) {
    _hpBar.call({ _map: { tileSize: 32 } }, discipleBar, { ...enemyDisciple, dao });
    const iconCalls = discipleBar.rtsDao.calls;
    const lastClear = iconCalls.findLastIndex((call) => call[0] === "clear");
    const iconDrawing = iconCalls.slice(lastClear + 1).filter((call) =>
      ["drawPolygon", "drawCircle", "moveTo", "lineTo"].includes(call[0]));
    assert(iconDrawing.length === 0, "Dao silhouettes replace all legacy glyphs");
    const rects = discipleBar.rtsInsight.calls.filter((call) => call[0] === "drawRect");
    if (dao) assert(rects.at(-1)[3] === (rects.at(-2)[3] - 2) * (30 / 200), "Adept insight uses the 200 cap");
    else assert(!rects.length, "Novices have no insight bar");
  }
  assert(discipleBar.children.length === 6 && discipleBar.children[0] === discipleBar.rtsRadiance,
    "Disciple overlays are allocated once with radiance behind the health bar");
  _hpBar.call({ _map: { tileSize: 32 } }, discipleBar, { ...disciple, kind: KIND.RIFLEMAN });
  assert(!discipleBar.rtsInsight.visible && !discipleBar.rtsDao.visible && !discipleBar.rtsRadiance.visible,
    "reused bars hide Disciple overlays when the entity kind changes");
  _hpBar.call({ _map: { tileSize: 32 } }, discipleBar, { ...disciple, kind: KIND.MAGIC_ADEPT, dao: "magic" });
  assert(discipleBar.children.length === 6 && discipleBar.rtsInsight.visible && discipleBar.rtsDao.visible,
    "returning Disciples reuse and reveal their existing overlays");
} finally {
  restorePixi();
}

console.log("health_bar_renderer_contracts: ok");
