// Version 2 is the one-time default-on rollout. Older v1 choices are intentionally
// superseded once; explicit choices saved under v2 remain authoritative afterward.
const STORAGE_KEY = "rts.experimentalGraphics.v2";

export function readExperimentalGraphicsEnabled(storage = undefined) {
  try {
    if (storage === undefined) {
      const override = experimentalGraphicsFromSearch(globalThis.location?.search);
      if (override !== null) return override;
    }
    const target = storage === undefined ? globalThis.localStorage : storage;
    const saved = target?.getItem(STORAGE_KEY);
    if (saved === "0" || saved === "1") return saved === "1";
    target?.setItem(STORAGE_KEY, "1");
    return true;
  } catch {
    return true;
  }
}

export function writeExperimentalGraphicsEnabled(enabled, storage = undefined) {
  try {
    const target = storage === undefined ? globalThis.localStorage : storage;
    target?.setItem(STORAGE_KEY, enabled ? "1" : "0");
  } catch {
    // A storage failure leaves the current session's choice usable.
  }
}

// Explicit preview-link overrides apply to startup without changing the saved preference.
export function experimentalGraphicsFromSearch(search) {
  const value = new URLSearchParams(search || "").get("rtsExperimentalGraphics");
  return value === "1" ? true : value === "0" ? false : null;
}
