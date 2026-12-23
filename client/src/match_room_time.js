import { syncRenderClockToRoomTime } from "./visual_clock.js";

export function applyRoomTimeState(match, state) {
  match.roomTimeControls?.applyRoomTimeState(state);
  syncRenderClockToRoomTime(match.renderClock, state);
  const speed = Number(state?.speed);
  const ended = state?.ended === true;
  // The final snapshot can arrive before the end signal, while still interpolating.
  if (ended) match.state?.finishInterpolation?.();
  if (state?.paused === true || (Number.isFinite(speed) && speed <= 0) || ended) {
    match.combatAudio?.updateWorldCombatBed(false);
    match.combatAudio?.updateThrowSwordSounds?.();
    match.combatAudio?.abilityAudio?.stop();
  }
}
