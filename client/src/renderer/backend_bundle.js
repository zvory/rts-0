import { Camera } from "../camera.js";
import { PixiWorkerPresentationAdapter } from "./pixi_worker_host.js";
import { commandPortrait } from "./rigs/command_portraits.js";
import { liveUnitIconMarkupFor } from "./rigs/unit_icon_sources.js";

export function createPixiBackendBundle() {
  return Object.freeze({
    id: "pixi",
    unitIconMarkupForKind(kind, options = {}) {
      // Masters still have distinct live sprite art. Other HUD surfaces share the model sheet.
      const portrait = !options.daoMaster && commandPortrait(kind, options.teamColor ?? "#0072b2");
      return portrait || liveUnitIconMarkupFor(kind, options);
    },
    createCamera(options = {}) {
      return new Camera(0, 0, options);
    },
    async createRenderer(canvasParent, sources) {
      return PixiWorkerPresentationAdapter.create(canvasParent, sources, {
        gpuShadowTiming: globalThis.__rtsGpuShadowTiming === true,
        gpuCompletePresentations: globalThis.__rtsGpuCompletePresentations === true,
        castShadowsEnabled: globalThis.__rtsCastShadowsEnabled !== false,
      });
    },
  });
}
