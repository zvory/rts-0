import assert from 'node:assert/strict';
import { Renderer } from '../../client/src/renderer/index.js';
import { Camera } from '../../client/src/camera.js';
import { prepareCountdownBattlefield, battlefieldMatches, abortable } from '../../client/src/countdown_battlefield.js';
import { claimCountdownBattlefield, createMatchBehindCountdown, prepareAppCountdown, releaseAppCountdown } from '../../client/src/countdown_preparation.js';
import { RendererPreparationSlot } from '../../client/src/renderer/preparation_slot.js';
import { msg } from '../../client/src/protocol.js';

assert.deepEqual(msg.matchLoadReady(4), { t: 'matchLoadReady', countdownId: 4, ready: true });
assert.equal(msg.matchLoadReady(4, false).ready, false);
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
{
  const acknowledgements = [], timers = [];
  let destroyed = 0;
  const gate = deferred();
  const slot = new RendererPreparationSlot({
    onCountdownReady: id => acknowledgements.push(id),
    setTimer: (_fn, delay) => { timers.push(delay); return 1; }, clearTimer() {},
  });
  const state = slot.warm(async () => ({ destroy() { destroyed++; } }), { compatibilityKey: 'pixi' });
  slot.prepareCountdown(async () => gate.promise, 17, 3000);
  await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(acknowledgements, [], 'generic worker readiness cannot acknowledge a battlefield upgrade');
  assert.equal(timers.at(-1), 30000, 'the client retains valid slow preparations beyond eight seconds');
  gate.resolve(); await state.promise;
  assert.deepEqual(acknowledgements, [17]);
  const preparation = await slot.settleForStart({ reuse: true, compatibilityKey: 'pixi' });
  assert.equal(destroyed, 0); preparation.destroy(); assert.equal(destroyed, 1);
}
{
  const acknowledgements = [];
  let cancelled = false, destroyed = 0;
  const entered = deferred();
  const slot = new RendererPreparationSlot({ onCountdownReady: id => acknowledgements.push(id), setTimer() {}, clearTimer() {} });
  const state = slot.warm(async () => ({ destroy() { destroyed++; } }));
  slot.prepareCountdown(async (_preparation, signal) => {
    entered.resolve();
    try { await abortable(new Promise(() => {}), signal); } finally { cancelled = true; }
  }, 18, 3000);
  await entered.promise;
  slot.releaseCountdown();
  await state.promise;
  assert(cancelled, 'authoritative cancellation interrupts preparation without waiting for its assets');
  assert.equal(destroyed, 1); assert.equal(slot.current, null);
  assert.deepEqual(acknowledgements, [], 'cancelled preparation cannot send a stale ready ack');
}
{
  const acknowledged = [], failures = [], entered = deferred();
  let destroyed = 0;
  const slot = new RendererPreparationSlot({ onCountdownReady: id => acknowledged.push(id),
    onFailure: error => failures.push(error), setTimer() {}, clearTimer() {} });
  const state = slot.warm(async () => ({ destroy() { destroyed++; } }));
  slot.prepareCountdown(async (_owner, signal) => {
    entered.resolve();
    await abortable(new Promise(() => {}), signal);
  }, 19, 3000);
  await entered.promise;
  const newer = deferred();
  slot.prepareCountdown(async () => newer.promise, 19, 3000);
  await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(acknowledged, [], 'a superseded upgrade never acknowledges the newer dimensions');
  assert.equal(destroyed, 0, 'a superseded catch cannot destroy the retained renderer');
  newer.resolve(); await state.promise;
  assert.deepEqual(acknowledged, [19]); assert.deepEqual(failures, []);
  slot.discard(); assert.equal(destroyed, 1);
}
const start = {
  matchRunId: 'countdown-test', playerId: 1, spectator: false,
  players: [{ id: 1, teamId: 1, color: '#ff0000', startTileX: 1, startTileY: 1 }],
  map: { width: 4, height: 4, tileSize: 32, terrain: Array(16).fill(0), resources: [], doodads: [] },
};
const snapshot = { tick: 0, entities: [], visibleTiles: Array(16).fill(1), exploredTiles: Array(16).fill(1) };
const surface = { clientWidth: 640, clientHeight: 480, ownerDocument: { createElement() { throw Error('empty starting roster needs no minimap raster'); } } };
const options = { };
const frames = [];
let fenced = false, mounted = null;
const renderer = {
  resize(w, h) { assert.equal(w, 640); assert.equal(h, 480); },
  render(frame) {
    frames.push(frame);
    return { settled: Promise.resolve({ status: 'presented', frameId: frame.frameId, generation: frame.generation }) };
  },
  captureReadiness() { return { ready: frames.length > 1, pendingAssets: frames.length > 1 ? [] : [{ id: 'loading' }], failedAssets: [], renderErrors: [] }; },
  async readPresentedPixels(frameId) { assert.equal(frameId, frames.at(-1).frameId); fenced = true; return {}; },
};
const preparation = { renderer, attach(context) { this.source = context; }, mount(parent) { mounted = parent; } };
const world = await prepareCountdownBattlefield(preparation, { start, snapshot }, {
  options, surface, backendBundle: { createCamera: settings => new Camera(0, 0, settings) },
});
assert.equal(world.state.tick, 0); assert.equal(world.renderClock.now(), 0); assert(world.ready && fenced);
assert.equal(frames.length, 3, 'two consecutive fully ready presentations follow the pending frame');
assert(frames.every(frame => frame.visualTimeMs === 0), 'preparation advances presentation IDs, never world time');
assert.equal(preparation.source, world); assert.equal(preparation.battlefield, world);
assert.equal(world.presentationAssembler.staticMap.revision, frames.at(-1).staticMapRevision);
assert(battlefieldMatches(world, { ...start, t: 'start' }, options), 'nested untagged start and normal start share identity');
assert(!battlefieldMatches(world, { ...start, matchRunId: 'other' }, options));
assert(!battlefieldMatches(world, start, { lowGraphics: { enabled: true } }),
  "a countdown frame with different shadow and AA settings cannot be adopted");
assert(!battlefieldMatches(world, start, { unitRangesEnabled: false }));
const viewport = { clientWidth: 640, clientHeight: 480 };
assert.equal(claimCountdownBattlefield(preparation, start, options, viewport), world);
assert.equal(mounted, viewport);
assert.equal(claimCountdownBattlefield(preparation, start, options, { clientWidth: 500, clientHeight: 480 }), false);
world.destroy();
{
  const assets = Object.assign(Object.create(Renderer.prototype), {
    _assetReadiness: new Map(), _missingTextureEntityIds: new Set(), _renderFrameCount: 1,
  });
  await assets._trackVisualAsset('wreckage', Promise.reject(new Error('404')), { required: false });
  const fallback = assets.captureReadiness();
  assert.equal(fallback.ready, false, 'captures still report missing optional art');
  assert.equal(fallback.failedAssets[0].message, '404');
  const owner = { ...preparation, renderer: { ...renderer, captureReadiness: () => assets.captureReadiness() } };
  const prepare = () => prepareCountdownBattlefield(owner, { start, snapshot }, {
    options, surface, backendBundle: { createCamera: settings => new Camera(0, 0, settings) },
  });
  const before = frames.length;
  const playable = await prepare();
  assert(playable.ready);
  assert.equal(frames.length - before, 2, 'optional fallback still requires two presentations');
  playable.destroy();
  await assets._trackVisualAsset('unit', Promise.reject(new Error('required texture failed')));
  await assert.rejects(prepare(), /required texture failed/, 'an optional failure cannot mask a required one');
  owner.battlefield.destroy();
}
{
  const gate = deferred(), gameScreen = { style: { visibility: '' }, inert: false, hidden: false };
  const lobbyScreen = { hidden: true }, app = { countdownBattlefieldPayload: {} };
  const creating = createMatchBehindCountdown(app, { gameScreen, lobbyScreen }, () => gate.promise);
  assert.equal(gameScreen.style.visibility, 'hidden'); assert(gameScreen.inert); assert.equal(lobbyScreen.hidden, false);
  const match = {}; gate.resolve(match); assert.equal(await creating, match);
  assert.equal(gameScreen.style.visibility, ''); assert.equal(gameScreen.inert, false); assert.equal(lobbyScreen.hidden, true);
}
{
  let cameras = 0, destroyed = 0, width = 640, height = 480, removed = 0;
  const listeners = new Set(), surfaces = [], revocations = [];
  let gate = null;
  const resizedRenderer = { ...renderer, resize() {}, render(frame) {
    const result = renderer.render(frame);
    return gate ? { settled: gate.promise.then(() => result.settled) } : result;
  } };
  const acknowledged = [], failures = [];
  const slot = new RendererPreparationSlot({
    onCountdownReady: id => acknowledged.push(id), onFailure: error => failures.push(error),
    setTimer() { return 1; }, clearTimer() {},
  });
  const backendBundle = { createCamera(settings) { cameras++; return new Camera(0, 0, settings); } };
  const owner = { renderer: resizedRenderer, backendBundle, attach() {}, mount() {}, destroy() { destroyed++; } };
  const doc = {
    defaultView: { addEventListener(_event, fn) { listeners.add(fn); }, removeEventListener(_event, fn) { listeners.delete(fn); } },
    createElement(tag) {
      assert.equal(tag, 'div', 'a building-only starting roster needs no minimap portrait');
      const surface = { get clientWidth() { return width; }, get clientHeight() { return height; }, ownerDocument: doc, style: {}, setAttribute() {}, remove() { removed++; } };
      surfaces.push(surface); return surface;
    },
  };
  const app = {
    rendererBackendBundle: null, rendererPreparationSlot: slot,
    net: { matchLoadReady(...args) { revocations.push(args); } },
    warmMatchRenderer: () => slot.warm(async () => owner, { compatibilityKey: 'pixi' }),
  };
  const framesBefore = frames.length;
  const payload = {
    countdownId: 24, durationMs: 3000,
    preparation: { start, snapshot: { ...snapshot, entities: [
      { id: 1, kind: 'resource_depot', owner: 1, x: 48, y: 48, hp: 100 },
    ] } },
  };
  const dom = { app: { get clientWidth() { return width; }, get clientHeight() { return height; }, appendChild() {} }, viewport: { ownerDocument: doc } };
  prepareAppCountdown(app, payload, dom);
  await slot.current.promise;
  assert.deepEqual(failures, []);
  assert.equal(cameras, 1, 'default App null backend uses the renderer preparation resolved backend');
  assert.deepEqual(acknowledged, [24]);
  assert.equal(frames.length - framesBefore, 4, 'admitted starting buildings receive a warm cluster pass before the final home pass');
  const state = slot.current, frozen = owner.battlefield;
  const icons = deferred(); frozen.initialIconsReady = icons.promise;
  width = 800; height = 600; gate = deferred();
  prepareAppCountdown(app, payload, dom);
  const pending = state.promise;
  assert.equal(slot.current, state); assert.equal(owner.battlefield, frozen);
  assert.equal(frozen.ready, false); assert.deepEqual(revocations, [[24, false]]);
  await Promise.resolve(); await Promise.resolve();
  width = 900; height = 650;
  prepareAppCountdown(app, payload, dom);
  assert.equal(slot.current, state, 'a resize burst retains the renderer even while previous dimensions are pending');
  assert.equal(destroyed, 0); assert.deepEqual(acknowledged, [24]);
  const held = gate; gate = null; held.resolve();
  await pending; await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(acknowledged, [24], 'pending initial portraits remain a readiness barrier after resize');
  icons.resolve(); await state.promise;
  assert.deepEqual(failures, []); assert.deepEqual(acknowledged, [24, 24]);
  assert.equal(cameras, 1); assert.equal(surfaces.length, 1); assert.equal(listeners.size, 1);
  assert.equal(owner.battlefield, frozen); assert.deepEqual(frozen.viewportSize, {width:900,height:650});
  assert.equal(frozen.state.tick, 0); assert.equal(frozen.renderClock.now(), 0); assert.equal(frozen.ready, true);
  releaseAppCountdown(app); assert.equal(destroyed, 1); assert.equal(removed, 1); assert.equal(listeners.size, 0);
}
console.log('Countdown battlefield ownership, frozen presentation, readiness barriers and hidden adoption passed');
