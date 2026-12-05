import { Camera } from "../camera.js";
import { PixiWorkerPresentationAdapter } from "./pixi_worker_host.js";
import { liveUnitIconMarkupFor } from "./rigs/unit_icon_sources.js";

export function createPixiBackendBundle() {
  return Object.freeze({
    id: "pixi",
    unitIconMarkupForKind: liveUnitIconMarkupFor,
    createCamera(options = {}) {
      return new Camera(0, 0, {
        ...options, mapTilt: new URLSearchParams(globalThis.location?.search || "").get("rtsMapTilt"),
      });
    },
    async createRenderer(canvasParent, sources, options = {}) {
      return PixiWorkerPresentationAdapter.create(canvasParent, sources, {
        experimentalGraphicsEnabled: options.experimentalGraphicsEnabled === true,
        allowFrozenPreparation: options.allowFrozenPreparation === true,
        gpuShadowTiming: globalThis.__rtsGpuShadowTiming === true,
        gpuCompletePresentations: globalThis.__rtsGpuCompletePresentations === true,
        castShadowsEnabled: globalThis.__rtsCastShadowsEnabled !== false,
      });
    },
  });
}
