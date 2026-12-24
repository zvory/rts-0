// The worker can acknowledge draws faster than the GPU consumes them. A large
// backlog makes first-use WebGL queries wait for dozens of unrelated frames.
const MAX_FENCES = 6;
const MAX_YIELDS = 8;

export class GpuFrameQueue {
  constructor(gl) {
    this.gl = gl;
    this.fences = [];
  }

  submitted() {
    const gl = this.gl;
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!fence) return;
    this.fences.push(fence);
    gl.flush();
  }

  async beforeFrame() {
    if (this.fences.length < MAX_FENCES) return;
    const gl = this.gl;
    const oldest = this.fences[0];
    // WebGL polls use a zero timeout. Yield only under actual GPU pressure,
    // and never allow an unresponsive fence to strand the message queue.
    for (let i = 0; i < MAX_YIELDS; i++) {
      if (gl.clientWaitSync(oldest, 0, 0) !== gl.TIMEOUT_EXPIRED) break;
      await new Promise(resolve => setTimeout(resolve, 1));
      if (!this.fences.length) return; // Context lost during the yield.
    }
    gl.deleteSync(this.fences.shift());
  }

  clear() {
    for (const fence of this.fences) this.gl.deleteSync(fence);
    this.fences.length = 0;
  }
}
