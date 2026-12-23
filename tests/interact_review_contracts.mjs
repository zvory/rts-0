import assert from "node:assert/strict";
import { createReview } from "../scripts/interact/review.ts";

const source = "media_" + "1".repeat(32);
const calls = [];
let fail;
const { withLab, finishVideo } = createReview(async ([namespace, name, json]) => {
  const input = JSON.parse(json);
  calls.push([name, input]);
  if (fail === name) return { ok: false, error: { code: "fixture", message: name, details: { blockers: [2] } } };
  if (name === "open") {
    assert.equal(input.exclusive, true);
    return { ok: true, result: { sessionId: "owned" } };
  }
  if (namespace === "lab") assert.equal(input.sessionId, "owned");
  if (name === "export") {
    assert.equal(input.artifactId, source);
    assert.equal(input.format, "webm");
    assert.equal(input.preset, "balanced");
    return { ok: true, result: { artifactId: "export" + input.speed } };
  }
  if (name === "publish") return { ok: true, result: {
    preview: input.artifactId === "export1" ? { url: "link" } : { localPath: "file" },
  } };
  return { ok: true, result: { artifactId: source } };
}, async (id, { frames }) => {
  assert.equal(id, source);
  assert.deepEqual(frames, [0, 20]);
  return "local.png";
});

const result = await withLab(async lab => {
  await lab.spawn([{ alias: "unit" }]);
  await lab.focus("unit", 40);
  await lab.attack("unit", "target");
  await lab.move("unit", 100, 200, 2);
  await lab.step(2);
  await lab.screenshot("detail", { sessionId: "foreign" });
  return lab.video("motion", { speeds: [1, 0.25], frames: [0, 20] });
}, { seed: 42, exclusive: false });
assert.deepEqual(calls.map(([name]) => name), [
  "open", "time", "catalog", "spawn", "camera", "order", "order", "time", "screenshot",
  "capture-fixed", "export", "publish", "export", "publish", "close",
]);
assert.equal(calls[0][1].seed, 42);
assert.equal(calls[1][1].control.action, "pause");
assert.deepEqual(calls[4][1].camera, { action: "focus", refs: ["unit"], padding: 40 });
assert.deepEqual(calls[5][1].command, { c: "attack", units: ["unit"], target: "target" });
assert.equal(calls[6][1].playerId, 2);
assert.equal(calls[9][1].frameCount, 90);
assert.deepEqual(result, { artifactId: source, review: "local.png", outputs: [
  { artifactId: "export1", speed: 1, url: "link" }, { artifactId: "export0.25", speed: 0.25, localPath: "file" },
] });

for (fail of ["open", "time", "catalog", "capture-fixed", "export", "publish", "close"]) {
  calls.length = 0;
  await assert.rejects(withLab(lab => lab.video("motion", { frames: [0, 20] })),
    { code: "fixture", details: { blockers: [2] } });
  assert.equal(calls.at(-1)[0], fail === "open" ? "open" : "close");
}
fail = undefined;
for (const speeds of [[], [1,1], [0], [9], [null], [1,2,3,4,5]]) {
  await assert.rejects(finishVideo(source, { speeds }), { code: "invalidInput" });
}
calls.length = 0;
await assert.rejects(withLab(lab => lab.video("bad", { speeds: [0] })), { code: "invalidInput" });
assert.ok(!calls.some(([name]) => name === "capture-fixed"));
await assert.rejects(withLab(lab => lab.video("bad", { seconds: 61 })), { code: "invalidInput" });
assert.equal(calls.at(-1)[0], "close");
console.log("Interact scripted review contracts passed");
