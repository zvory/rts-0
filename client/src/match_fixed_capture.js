import { runMatchCaptureFrame } from "./frame_recovery.js";
import { CaptureRenderClock, RenderClock, syncRenderClockToRoomTime } from "./visual_clock.js";

export function createMatchRenderClock() {
  return { renderClock: new RenderClock(), captureClock: null, captureRafWasRunning: false };
}

export function enterFixedCapture(match) {
  if (match.captureClock) throw new Error("Fixed capture is already active.");
  match.captureRafWasRunning = match.running && match.rafId !== undefined;
  if (match.rafId !== undefined) cancelAnimationFrame(match.rafId);
  match.rafId = undefined;
  match.captureClock = new CaptureRenderClock(match.renderClock.now());
  match.renderClock = match.captureClock;
  match.state.setRenderClock(match.captureClock);
  match.renderer.enterFixedCapture(match.captureClock);
  match.lastFrame = match.captureClock.now();
  return { visualStartMs: match.captureClock.now() };
}

export async function renderFixedCaptureFrame(match, visualTimeMs) {
  if (!match.captureClock) throw new Error("Fixed capture is not active.");
  match.captureClock.advanceTo(visualTimeMs);
  const outcome = await runMatchCaptureFrame(match, visualTimeMs);
  if (outcome?.status !== "presented") {
    const detail = outcome?.error?.message || outcome?.status || "missing outcome";
    throw new Error(`Fixed capture frame was not presented: ${detail}.`);
  }
  return {
    visualTimeMs,
    tick: match.state.tick,
    rendererGeneration: outcome.generation,
    rendererFrame: outcome.frameId,
  };
}

export function exitFixedCapture(match) {
  if (!match.captureClock) return { resumed: false };
  const resumed = match.captureRafWasRunning && match.running;
  match.renderClock = new RenderClock(match.captureClock.now());
  syncRenderClockToRoomTime(match.renderClock, match.roomTimeControls?.roomTimeState);
  match.renderClock.setLivePaused(match.livePauseState?.paused === true);
  match.state.setRenderClock(match.renderClock);
  match.renderer.exitFixedCapture(match.renderClock);
  // Offline capture also advances the coordinator, outside the live badge clock.
  match.health?.resetPresentationRates();
  match.captureClock = null;
  match.lastFrame = performance.now();
  match.captureRafWasRunning = false;
  if (resumed) match.rafId = requestAnimationFrame(match.tickFn);
  return { resumed };
}
