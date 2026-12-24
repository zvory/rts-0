import assert from "node:assert/strict";
import { GpuFrameQueue } from "../../client/src/renderer/gpu_frame_queue.js";

const live = new Set();
let submitted = 0, polls = 0, flushes = 0, timeouts = 0;
const queue = new GpuFrameQueue({
  SYNC_GPU_COMMANDS_COMPLETE: 1, TIMEOUT_EXPIRED: 2,
  fenceSync(condition, flags) {
    assert.deepEqual([condition, flags], [1, 0]);
    live.add(++submitted);
    return submitted;
  },
  flush() { flushes++; },
  clientWaitSync(fence, flags, timeout) {
    assert.deepEqual([fence, flags, timeout], [live.values().next().value, 0, 0]);
    polls++;
    return timeouts-- > 0 ? 2 : 3;
  },
  deleteSync(fence) { assert(live.delete(fence)); },
});
for (let i = 0; i < 6; i++) {
  await queue.beforeFrame();
  queue.submitted();
}
assert.equal(polls, 0);
assert.equal(flushes, 6);
await queue.beforeFrame();
assert.equal(polls, 1);
assert.equal(live.has(1), false);
queue.submitted();
timeouts = 1;
await queue.beforeFrame();
assert.equal(polls, 3);
assert.equal(live.has(2), false);
queue.submitted();
timeouts = Infinity;
await queue.beforeFrame();
assert.equal(live.size, 5, "an unresponsive fence cannot prevent the next frame");
queue.submitted();
const waiting = queue.beforeFrame();
queue.clear();
await waiting;
queue.clear();
assert.equal(live.size, 0);
