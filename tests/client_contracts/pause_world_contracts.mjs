import assert from "node:assert/strict";
import { GameState } from "../../client/src/state.js";
import { RenderClock } from "../../client/src/visual_clock.js";
import { EVENT, KIND, WEAPON_KIND } from "../../client/src/protocol.js";

export function checkPausedWorld(Match) {
  const saved = globalThis.performance;
  let wall = 100;
  globalThis.performance = { now: () => wall };
  try {
    for (const live of [true, false]) {
      const renderClock = new RenderClock(0);
      const state = new GameState({ playerId: 1, map: { tileSize: 32 } }, { renderClock });
      const match = Object.assign(Object.create(Match.prototype), {
        state, renderClock, livePauseState: { paused: false },
        syncLivePauseUi() {}, publishPredictionDebug() {},
      });
      const pause = (paused) => live
        ? match.applyLivePauseState({ paused })
        : match.applyRoomTimeState({ paused, speed: 2 });
      const units = x => [{ id: 1, owner: 1, kind: KIND.RIFLEMAN, x, y: 20 }];
      const position = () => state.entitiesInterpolated(match.computeAlpha())[0].x;
      state.applySnapshot({ tick: 1, entities: units(20) });
      wall += 40;
      state.applySnapshot({ tick: 2, entities: units(40), events: [
        { e: EVENT.MORTAR_LAUNCH, fromX: 0, fromY: 0, toX: 200, toY: 80, delayTicks: 30 },
        { e: EVENT.ATTACK, from: 1, to: 2, weaponKind: WEAPON_KIND.RIFLEMAN_RIFLE },
      ] });
      wall += 40;
      pause(true);
      const alpha = match.computeAlpha();
      assert(alpha > 0 && alpha < 1);
      const x = position();
      assert(x > 20 && x < 40);
      wall += 3000;
      pause(true);
      wall += 7000;
      assert.equal(match.computeAlpha(), alpha);
      assert.equal(position(), x);
      assert.equal(state.visualNow(), 80);
      assert.equal(state.liveMortarShells(state.visualNow()).length, 1);
      assert.equal(state.liveMuzzleFlashes(state.visualNow()).length, 1);
      pause(false);
      assert.equal(match.computeAlpha(), alpha);
      wall += 10;
      assert(match.computeAlpha() > alpha);
      assert.equal(state.visualNow(), live ? 90 : 100);
      wall += 1200;
      assert.equal(state.liveMortarShells(state.visualNow()).length, 0);
      assert.equal(state.liveMuzzleFlashes(state.visualNow()).length, 0);
      pause(true);
      state.applySnapshot({ tick: 3, entities: units(60) });
      assert.equal(position(), 60, "a paused step shows the replacement snapshot");
      pause(false);
      assert.equal(match.computeAlpha(), 1, "resume never rewinds a step");

      wall += 40;
      if (live) {
        match.applyRoomTimeState({ speed: 2 });
        pause(true);
        match.applyRoomTimeState({ speed: 3 });
        assert.equal(renderClock.rate, 0, "a speed update cannot override live pause");
        pause(false);
        assert.equal(renderClock.rate, 3, "resume uses the latest room speed");
      } else {
        state.applySnapshot({ tick: 4, entities: units(80) });
        match.applyRoomTimeState({ paused: false, speed: 1, ended: true });
        assert.equal(position(), 80, "ending after the final snapshot settles its pose");
        state.applySnapshot({ tick: 5, entities: units(100) });
        assert.equal(position(), 100, "a final snapshot arriving after end also settles");
      }
    }
  } finally {
    globalThis.performance = saved;
  }
}
