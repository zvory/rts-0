import { Match } from "./match.js";

export class ReplayViewer extends Match {
  constructor(net, payload, toast, devWatch, audio, statusBadge, diagnostics = null, options = {}) {
    super(net, payload, toast, devWatch, audio, statusBadge, diagnostics, {
      // Share every display preference and callback with live matches and Lab.
      ...options,
      replayViewer: true,
    });
  }
}
