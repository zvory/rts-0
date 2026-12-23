import { runCli } from "./cli.ts";
import { mediaError, validateEncodingOptions, type MediaInput } from "./media_inputs.ts";
import { reviewSheet } from "./review_sheet.ts";

export { reviewSheet };
type Input = Record<string, unknown>;
type FinishOptions = Pick<MediaInput, "format" | "preset"> & { speeds?: number[]; frames?: number[] };
type VideoOptions = FinishOptions & { seconds?: number; viewport?: Input; visualStartMs?: number };
type Ref = string | number;

function exportPlans({ speeds = [1], format = "webm", preset = "balanced" }: FinishOptions) {
  if (!Array.isArray(speeds) || !speeds.length || speeds.length > 4 || new Set(speeds).size !== speeds.length) {
    throw mediaError("invalidInput", "Choose 1–4 distinct playback speeds.");
  }
  return Array.from(speeds, speed => {
    if (typeof speed !== "number") throw mediaError("invalidInput", "Playback speeds must be numbers.");
    const plan = { speed, format, preset };
    validateEncodingOptions(plan);
    return plan;
  });
}

// Keep scripts on the same command, validation and error paths as interactive CLI users.
export function createReview(run = runCli, sheet = reviewSheet) {
  async function command(namespace: string, name: string, input: Input) {
    const response = await run([namespace, name, JSON.stringify(input)]);
    if (!response.ok) {
      const error = "error" in response ? response.error : undefined;
      throw Object.assign(new Error(error?.message ?? `${namespace} ${name} failed`), error);
    }
    return response.result as Input;
  }

  async function finishVideo(artifactId: string, options: FinishOptions = {}) {
    return deliver(artifactId, options.frames, exportPlans(options));
  }

  async function deliver(artifactId: string, frames: number[] | undefined, plans: ReturnType<typeof exportPlans>) {
    const outputs = [];
    try {
      const review = await sheet(artifactId, { frames });
      for (const plan of plans) {
        const exported = await command("media", "export", { artifactId, ...plan });
        const published = await command("media", "publish", { artifactId: exported.artifactId });
        const { localPath, url } = published.preview as { localPath?: string; url?: string };
        outputs.push({ artifactId: exported.artifactId as string, speed: plan.speed, ...(localPath ? { localPath } : { url }) });
      }
      return { artifactId, review, outputs };
    } catch (error) {
      // Include the source in the printed error so a failed finish never requires a recapture.
      if (error instanceof Error) error.message += ` (source ${artifactId})`;
      throw error;
    }
  }

  function session(sessionId: string) {
    const call = (name: string, input: Input = {}) => command("lab", name, { ...input, sessionId });
    return {
      call,
      spawn: (spawns: Input[]) => call("spawn", { spawns }),
      focus: (refs: Ref | Ref[], padding?: number) =>
        call("camera", { camera: { action: "focus", refs: Array.isArray(refs) ? refs : [refs], padding } }),
      attack: (unit: Ref, target: Ref, playerId = 1) =>
        call("order", { playerId, command: { c: "attack", units: [unit], target } }),
      move: (unit: Ref, x: number, y: number, playerId = 1) =>
        call("order", { playerId, command: { c: "move", units: [unit], x, y } }),
      step: (ticks: number) => call("time", { control: { action: "step", ticks } }),
      screenshot: (name: string, options: Input = {}) => call("screenshot", { ...options, name }),
      async video(name: string, options: VideoOptions = {}) {
        const { seconds = 3, viewport, visualStartMs } = options;
        const frameCount = Math.round(seconds * 30);
        if (!Number.isFinite(seconds) || frameCount < 1 || seconds > 60) {
          throw mediaError("invalidInput", "Choose a duration of 1–1800 frames at 30 FPS.");
        }
        const plans = exportPlans(options);
        const capture = await call("capture-fixed", { name, fps: 30, frameCount, viewport, visualStartMs });
        return deliver(capture.artifactId as string, options.frames, plans);
      },
    };
  }

  async function withLab<T>(recipe: (lab: ReturnType<typeof session>) => Promise<T>, options: Input = {}) {
    const opened = await command("lab", "open", { ...options, exclusive: true });
    const lab = session(opened.sessionId as string);
    let failed = false;
    try {
      await lab.call("time", { control: { action: "pause" } });
      await lab.call("catalog", { categories: ["players", "units", "commands"] });
      return await recipe(lab);
    } catch (error) {
      failed = true;
      throw error;
    } finally {
      try { await lab.call("close"); }
      catch (error) { if (!failed) throw error; }
    }
  }
  return { withLab, finishVideo };
}

export const { withLab, finishVideo } = createReview();
