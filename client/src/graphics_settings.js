const LOW_GRAPHICS_KEY = "rts.graphics.low";

// The lobby, countdown and live match share one app-owned preference. The
// worker receives just its value, even when browser storage is unavailable.
export function createLowGraphicsSetting(storage = undefined) {
  let enabled = false;
  try {
    if (storage === undefined) storage = globalThis.localStorage;
    enabled = storage?.getItem(LOW_GRAPHICS_KEY) === "1";
  } catch {
    // Storage may be blocked.
  }
  return {
    get enabled() { return enabled; },
    toggle() {
      enabled = !enabled;
      try {
        if (enabled) storage?.setItem(LOW_GRAPHICS_KEY, "1");
        else storage?.removeItem(LOW_GRAPHICS_KEY);
      } catch {
        // Keep the session preference.
      }
    },
  };
}
