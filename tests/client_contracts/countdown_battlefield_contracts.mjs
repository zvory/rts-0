import assert from 'node:assert/strict';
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
const start = {
  matchRunId: 'countdown-test', playerId: 1, spectator: false,
  players: [{ id: 1, teamId: 1, color: '#ff0000', startTileX: 1, startTileY: 1 }],
  map: { width: 4, height: 4, tileSize: 32, terrain: Array(16).fill(0), resources: [], doodads: [] },
};
const snapshot = { tick: 0, entities: [], visibleTiles: Array(16).fill(1), exploredTiles: Array(16).fill(1) };
const surface = { clientWidth: 640, clientHeight: 480, ownerDocument: { createElement() { throw Error('empty starting roster needs no minimap raster'); } } };
const options = { experimentalGraphicsEnabled: true };
const frames = [];
let fenced = false, mounted = null;
const renderer = {
  resize(w, h) { assert.equal(w, 640); assert.equal(h, 480); },
  setProjectedUnitShadowsEnabled() {}, setExperimentalGraphicsEnabled() {},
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
assert(!battlefieldMatches(world, start, { experimentalGraphicsEnabled: false }));
const viewport = { clientWidth: 640, clientHeight: 480 };
assert.equal(claimCountdownBattlefield(preparation, start, options, viewport), world);
assert.equal(mounted, viewport);
assert.equal(claimCountdownBattlefield(preparation, start, options, { clientWidth: 500, clientHeight: 480 }), false);
world.destroy();
{
  const gate = deferred(), gameScreen = { style: { visibility: '' }, inert: false, hidden: false };
  const lobbyScreen = { hidden: true }, app = { countdownBattlefieldPayload: {} };
  const creating = createMatchBehindCountdown(app, { gameScreen, lobbyScreen }, () => gate.promise);
  assert.equal(gameScreen.style.visibility, 'hidden'); assert(gameScreen.inert); assert.equal(lobbyScreen.hidden, false);
  const match = {}; gate.resolve(match); assert.equal(await creating, match);
  assert.equal(gameScreen.style.visibility, ''); assert.equal(gameScreen.inert, false); assert.equal(lobbyScreen.hidden, true);
}
{
  let cameras = 0, destroyed = 0;
  const acknowledged = [], failures = [];
  const slot = new RendererPreparationSlot({
    onCountdownReady: id => acknowledged.push(id), onFailure: error => failures.push(error),
    setTimer() { return 1; }, clearTimer() {},
  });
  const backendBundle = { createCamera(settings) { cameras++; return new Camera(0, 0, settings); } };
  const owner = { renderer, backendBundle, attach() {}, mount() {}, destroy() { destroyed++; } };
  const doc = {
    defaultView: { addEventListener() {}, removeEventListener() {} },
    createElement(tag) {
      assert.equal(tag, 'div', 'a building-only starting roster needs no minimap portrait');
      return { clientWidth: 640, clientHeight: 480, ownerDocument: doc, style: {}, setAttribute() {}, remove() {} };
    },
  };
  const app = {
    rendererBackendBundle: null, rendererPreparationSlot: slot,
    net: { matchLoadReady() {} },
    warmMatchRenderer: () => slot.warm(async () => owner, { compatibilityKey: 'pixi' }),
  };
  const framesBefore = frames.length;
  prepareAppCountdown(app, {
    countdownId: 24, durationMs: 3000,
    preparation: { start, snapshot: { ...snapshot, entities: [
      { id: 1, kind: 'resource_depot', owner: 1, x: 48, y: 48, hp: 100 },
    ] } },
  }, {
    app: { clientWidth: 640, clientHeight: 480, appendChild() {} }, viewport: { ownerDocument: doc },
  });
  await slot.current.promise;
  assert.deepEqual(failures, []);
  assert.equal(cameras, 1, 'default App null backend uses the renderer preparation resolved backend');
  assert.deepEqual(acknowledged, [24]);
  assert.equal(frames.length - framesBefore, 4, 'admitted starting buildings receive a warm cluster pass before the final home pass');
  releaseAppCountdown(app); assert.equal(destroyed, 1);
}
console.log('Countdown battlefield ownership, frozen presentation, readiness barriers and hidden adoption passed');
