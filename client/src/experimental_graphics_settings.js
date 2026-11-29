const STORAGE_KEY = "rts.experimentalGraphics.v1";

export function readExperimentalGraphicsEnabled(storage = undefined) {
  try {
    if(storage===undefined){const override=experimentalGraphicsFromSearch(globalThis.location?.search);if(override!==null)return override;}
    return (storage === undefined ? globalThis.localStorage : storage)?.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeExperimentalGraphicsEnabled(enabled, storage = undefined) {
  try {
    const target = storage === undefined ? globalThis.localStorage : storage;
    if (enabled) target?.setItem(STORAGE_KEY, "1");
    else target?.removeItem(STORAGE_KEY);
  } catch {
    // A storage failure leaves the current session's choice usable.
  }
}

// Explicit preview-link opt-in applies to startup; the settings toggle still controls the match.
export function experimentalGraphicsFromSearch(search){
 const value=new URLSearchParams(search||"").get("rtsExperimentalGraphics");
 return value==="1"?true:value==="0"?false:null;
}
