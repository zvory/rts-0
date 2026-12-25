import { assert } from "./assertions.mjs";
import { KIND } from "../../client/src/protocol.js";
import { createDefaultControlPolicy } from "../../client/src/lab_control_policy.js";
import { createControlPolicyProjection } from "../../client/src/control_policy_projection.js";
import { _drawOrderPlan, _drawRallyPoints } from "../../client/src/renderer/feedback.js";
import { buildRendererFeedbackView } from "../../client/src/renderer/feedback_view_model.js";
import { RecordingGraphics } from "./pixi_fakes.mjs";

{
  const selected = [
    {
      id: 900,
      owner: 2,
      kind: KIND.RIFLEMAN,
      x: 64,
      y: 64,
      orderPlan: [{ kind: "move", x: 120, y: 120 }],
    },
    {
      id: 901,
      owner: 2,
      kind: KIND.RESOURCE_DEPOT,
      x: 96,
      y: 96,
      rallyPlan: [{ kind: "move", x: 180, y: 160 }],
    },
  ];
  const spectatorState = {
    playerId: 99,
    spectator: true,
    selectedEntities() { return selected; },
    isOwnOwner() { return false; },
  };
  const feedbackView = buildRendererFeedbackView(spectatorState, {
    controlPolicy: createControlPolicyProjection(createDefaultControlPolicy()),
    selectedEntities: selected,
  });
  const rallyGfx = new RecordingGraphics();

  _drawRallyPoints.call({ _groundFeedbackGfx: rallyGfx }, feedbackView);

  assert(
    rallyGfx.calls.some((call) => call[0] === "drawPolygon"),
    "passive omniscient spectators draw server-projected rally plans",
  );
  const orderGfx = new RecordingGraphics();
  _drawOrderPlan.call({ _groundFeedbackGfx: orderGfx }, feedbackView);
  assert(
    orderGfx.calls.some((call) => call[0] === "drawPolygon")
      && !orderGfx.calls.some((call) => call[0] === "lineTo"),
    "passive omniscient spectators see a single move's destination marker without a connector",
  );
}
