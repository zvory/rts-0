// Times are fractions of the requested window, expressed as seconds on the
// default 15 s run. Targets are tile coordinates in the recorded map.
const FIGHT = [63, 63];
const ROUTE = [
  [0, "fight", FIGHT],
  [3, "pan", [85, 60]],
  [6, "westDepot", [6, 56]],
  [7.5, "fight", FIGHT],
  [9, "pan", [40, 73]],
  [12, "northDepot", [56, 6]],
  [13.5, "fight", FIGHT],
];

const round = (value) => Math.round(value * 100) / 100;

function distribution(samples) {
  const sorted = samples.slice().sort((a, b) => a - b);
  const percentile = (p) => sorted.length ? round(sorted[Math.ceil(sorted.length * p) - 1]) : null;
  return { p50: percentile(0.5), p95: percentile(0.95), max: percentile(1) };
}

// One instance per attempt. A phase belongs to the submitted projection, even
// if the worker acknowledges it while the next camera position is active.
export function startHellholeCamera(match, startMs, durationMs, stationary = false, clock = () => performance.now()) {
  const tile = match.state.map.tileSize;
  const startTick = match.state.tick;
  const groups = new Map();
  const legs = ROUTE.map(([time, name, target], index) => {
    const start = startMs + durationMs * time / 15;
    const end = startMs + durationMs * (ROUTE[index + 1]?.[0] ?? 15) / 15;
    const phase = name.endsWith("Depot") ? "depot" : name;
    const mode = stationary && phase !== "fight" ? phase + "Control" : phase;
    if (!groups.has(mode)) {
      groups.set(mode, { mode, durationMs: 0, submitted: 0, superseded: 0, ages: [], gaps: [] });
    }
    const group = groups.get(mode);
    group.durationMs += end - start;
    return { start, end, target, group, name, jump: !stationary && index > 0 && name !== "pan",
      requested: null, first: null, gap: null };
  });
  let index = 0;
  let lastCompleted = null;
  let previous = null;
  const controller = {
    update(camera, now) {
      while (index + 1 < legs.length && now >= legs[index].end) index++;
      const leg = legs[index];
      if (now >= leg.end) return null;
      const pan = !stationary && leg.name === "pan";
      const fraction = pan ? 1 - Math.abs(2 * (now - leg.start) / (leg.end - leg.start) - 1) : 1;
      const [x, y] = stationary ? FIGHT : leg.target;
      leg.requested ??= now;
      camera.focusAt({
        x: (FIGHT[0] + (x - FIGHT[0]) * fraction) * tile,
        y: (FIGHT[1] + (y - FIGHT[1]) * fraction) * tile,
      });
      return { leg, now };
    },
    observe({ leg, now }, presentation) {
      const group = leg.group;
      group.submitted++;
      presentation.then(({ status }) => {
        const completed = clock();
        if (completed > startMs + durationMs) return;
        if (status === "superseded") group.superseded++;
        if (status !== "presented") return;
        const gap = lastCompleted === null ? null : completed - lastCompleted;
        if (leg.first === null) {
          leg.first = completed;
          leg.gap = gap;
        }
        if (gap !== null && (previous === leg || !leg.jump)) group.gaps.push(gap);
        group.ages.push(completed - now);
        previous = leg;
        lastCompleted = completed;
      });
    },
    finish() {
      if (match.benchmarkCamera === controller) match.benchmarkCamera = null;
      return {
        startTick, endTick: match.state.tick,
        route: stationary ? "stationary-v1" : "hellhole-v1",
        phases: [...groups.values()].map(({ mode, durationMs, submitted, superseded, ages, gaps }) => ({
          mode, durationMs: round(durationMs), submitted, superseded, completed: ages.length,
          fps: round(1000 * ages.length / durationMs),
          acknowledgmentMs: distribution(ages), intervalMs: distribution(gaps),
          gapsOver30FpsBudget: gaps.filter((gap) => gap > 1000 / 30).length,
        })),
        jumps: legs.filter((leg) => leg.jump).map(({ name, start, requested, first, gap }) => ({
          destination: name, atMs: round(start - startMs),
          schedulingMs: requested === null ? null : round(requested - start),
          acknowledgmentMs: first === null ? null : round(first - requested),
          intervalMs: gap === null ? null : round(gap),
        })),
      };
    },
  };
  match.benchmarkCamera = controller;
  return controller;
}
