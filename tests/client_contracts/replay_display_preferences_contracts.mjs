import { assert } from "./assertions.mjs";

export function assertReplayDisplayPreferences(ReplayViewer, Match) {
  {
    // Capture the actual super-constructor options without mounting a renderer.
    class MatchOptionsProbe {
      constructor(...args) { this.options = args.at(-1); }
    }
    Object.setPrototypeOf(ReplayViewer, MatchOptionsProbe);
    try {
      const options = {
        projectedUnitShadowsEnabled: false,
        preferredColor: "blue",
        replayViewer: false,
      };
      const viewer = new ReplayViewer(null, {}, null, false, null, null, null, options);
      assert(viewer.options.projectedUnitShadowsEnabled === false && viewer.options.preferredColor === "blue",
        "replays inherit shared display preferences without a separate allowlist");
      assert(viewer.options.replayViewer === true, "shared options cannot disable replay mode");
    } finally {
      Object.setPrototypeOf(ReplayViewer, Match);
    }
  }

}
