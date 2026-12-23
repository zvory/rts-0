import assert from "node:assert/strict";
import { KIND, STATE } from "../client/src/protocol.js";
import { createLiveRigDefinitions } from "../client/src/renderer/rigs/live_routing.js";
import { createLivePngRigAtlases } from "../client/src/renderer/rigs/png_routing.js";
import { fakeAtlasTexture, makeRigRenderer } from "./helpers/rig_renderer_harness.mjs";

const renderer = makeRigRenderer();
renderer._liveRigDefinitionsByKind = createLiveRigDefinitions();
renderer._livePngRigAtlasesByKind = createLivePngRigAtlases();
renderer._livePngRigAtlasTextures = new Map([[KIND.TANK, fakeAtlasTexture()]]);
renderer._unitRenderContexts = new Map();
const entity = { id: 4, kind: KIND.TANK, owner: 1, x: 32, y: 44, facing: 0, state: STATE.IDLE };
const colors = new Map([[1, 0x336699]]);
const state = { weaponRecoil: () => 0 };
const createContext = renderer._rigRenderContextFor.bind(renderer);
let fresh;
renderer._rigRenderContextFor = (...args) => {
  fresh = createContext(...args);
  return fresh;
};

renderer._drawUnit(entity, colors, state, { rememberRenderContext: true });
assert.ok(fresh);
assert.equal(renderer._unitRenderContexts.get(entity.id), fresh);

const supplied = createContext(entity, colors, state);
assert.notEqual(supplied, fresh);
renderer._drawUnit(entity, colors, state, { rememberRenderContext: true, renderContext: supplied, alpha: 0.5 });
supplied.shotRevealAlpha = 1;
assert.equal(renderer._unitRenderContexts.get(entity.id).shotRevealAlpha, 0.5);
