import { ClientPerformanceWindow } from "./client_performance_window.js";

const LATENCY_ISSUE_MS = 180;
const JITTER_ISSUE_MS = 20;
const JITTER_WINDOW = 8;
const LIVE_FPS_WINDOW_MS = 1_000;
const MINUTE_FPS_WINDOW_MS = 60_000;
const COMMAND_BURST_BUCKET_MS = 250;

export class MatchHealth {
  constructor({ net, statusBadge, snapshotMs }) {
    this.net = net;
    this.statusBadge = statusBadge;
    this.snapshotMs = snapshotMs;
    this.lastLatencySampleAt = 0;
    this.snapshotJitterDeltas = [];
    this.lastSnapshotArrivedAt = null;
    this.lastSnapshotTickForCadence = null;
    this.snapshotsThisFrame = 0;
    this.commandIssueWindow = [];
    this.lastCommandIssuedAt = null;
    this.reportStartedAt = performance.now();
    this.reportStats = this.createReportStats();
    this.performanceWindow = new ClientPerformanceWindow();
    this.presentationSamples = [];
    this.liveStart = 0;
    this.health = {
      latencyMs: null,
      serverTickMs: null,
      serverLagMs: null,
      jitterMs: null,
      fps: null,
      fpsOneMinute: null,
      issues: {
        latency: { active: false, count: 0 },
        slowTick: { active: false, count: 0 },
        headOfLine: { active: false, count: 0 },
        jitter: { active: false, count: 0 },
      },
    };
  }

  createReportStats() {
    return {
      rttMaxMs: 0,
      badRttSamples: 0,
      snapshotGapMaxMs: 0,
      jitterSamples: 0,
      snapshots: 0,
      snapshotTickGapMax: 0,
      staleSnapshotCount: 0,
      duplicateSnapshotCount: 0,
      skippedSnapshotCount: 0,
      snapshotBurstCount: 0,
      snapshotBurstMax: 0,
      commandBurstBucketMs: COMMAND_BURST_BUCKET_MS,
      commandBurstMax: 0,
      commandBurstFrameGapMaxMs: 0,
      commandBurstWorstFramePhase: "",
      commandBurstWorstFramePhaseMs: 0,
      snapshotLateFrameCount: 0,
      predictedSnapshotLateFrameCount: 0,
      predictionActiveLateFrameCount: 0,
      frameGapMaxMs: 0,
      frameCount: 0,
      frameTotalMs: 0,
    };
  }

  resetReportStats(now = performance.now()) {
    this.reportStartedAt = now;
    this.reportStats = this.createReportStats();
    this.commandIssueWindow = [];
    this.lastCommandIssuedAt = null;
  }

  noteFrameGap(frameGapMs) {
    this.snapshotsThisFrame = 0;
    if (!Number.isFinite(frameGapMs) || frameGapMs < 0) return;
    this.performanceWindow.add(frameGapMs);
    this.reportStats.frameCount += 1;
    this.reportStats.frameTotalMs += frameGapMs;
    this.reportStats.frameGapMaxMs = Math.max(this.reportStats.frameGapMaxMs, frameGapMs);
  }

  noteCommandIssued(now = performance.now()) {
    if (!Number.isFinite(now) || now < 0) return;
    this.lastCommandIssuedAt = now;
    this.commandIssueWindow.push(now);
    this.pruneCommandIssueWindow(now);
    this.reportStats.commandBurstMax = Math.max(
      this.reportStats.commandBurstMax,
      this.commandIssueWindow.length,
    );
  }

  noteFrameSummary(summary, { predictedSnapshotPresent = false } = {}) {
    if (!summary || typeof summary !== "object") return;
    const now = finiteNumber(summary.at);
    if (now == null) return;

    if (this.lastCommandIssuedAt != null && now - this.lastCommandIssuedAt <= COMMAND_BURST_BUCKET_MS) {
      const frameGapMs = finiteNumber(summary.frameGapMs);
      if (frameGapMs != null) {
        this.reportStats.commandBurstFrameGapMaxMs = Math.max(
          this.reportStats.commandBurstFrameGapMaxMs,
          frameGapMs,
        );
      }
      const worstMs = finiteNumber(summary.worstPhaseMs);
      if (worstMs != null && worstMs >= this.reportStats.commandBurstWorstFramePhaseMs) {
        this.reportStats.commandBurstWorstFramePhaseMs = worstMs;
        this.reportStats.commandBurstWorstFramePhase = typeof summary.worstPhase === "string"
          ? summary.worstPhase
          : "";
      }
    }

    const documentHidden = summary.context?.hidden === true;
    if (
      !documentHidden &&
      this.lastSnapshotArrivedAt != null &&
      now - this.lastSnapshotArrivedAt >= this.snapshotMs + JITTER_ISSUE_MS
    ) {
      this.reportStats.snapshotLateFrameCount += 1;
      if (predictedSnapshotPresent) {
        this.reportStats.predictedSnapshotLateFrameCount += 1;
      }
      if (predictionModeIndicatesLocalReplay(summary.context?.predictionMode)) {
        this.reportStats.predictionActiveLateFrameCount += 1;
      }
    }
  }

  pruneCommandIssueWindow(now) {
    const cutoff = now - COMMAND_BURST_BUCKET_MS;
    let removeCount = 0;
    while (removeCount < this.commandIssueWindow.length && this.commandIssueWindow[removeCount] < cutoff) {
      removeCount += 1;
    }
    if (removeCount > 0) this.commandIssueWindow.splice(0, removeCount);
  }

  resetPresentationRates() {
    this.presentationSamples.length = 0;
    this.liveStart = 0;
    this.health.fps = null;
    this.health.fpsOneMinute = null;
  }

  // Sample the coordinator's lifetime count independently of rAF and profiling resets.
  // Keep the last count at or before each cutoff as the baseline for that window.
  notePresentations(count, now) {
    const samples = this.presentationSamples;
    const last = samples.at(-1);
    if (last && (now < last.at || count < last.count)) this.resetPresentationRates();
    if (!samples.length || count !== last.count) samples.push({ at: now, count });

    let expired = 0;
    while (samples[expired + 1]?.at <= now - MINUTE_FPS_WINDOW_MS) expired++;
    if (expired) {
      samples.splice(0, expired);
      this.liveStart = Math.max(0, this.liveStart - expired);
    }
    while (samples[this.liveStart + 1]?.at <= now - LIVE_FPS_WINDOW_MS) this.liveStart++;

    const elapsed = now - samples[0].at;
    this.health.fps = elapsed > 0
      ? (count - samples[this.liveStart].count) * 1000 / Math.min(elapsed, LIVE_FPS_WINDOW_MS)
      : null;
    this.health.fpsOneMinute = elapsed > 0
      ? (count - samples[0].count) * 1000 / Math.min(elapsed, MINUTE_FPS_WINDOW_MS)
      : null;
  }

  noteSnapshotArrival(now, documentHidden, tick = null) {
    this.reportStats.snapshots += 1;
    this.snapshotsThisFrame += 1;
    this.reportStats.snapshotBurstMax = Math.max(
      this.reportStats.snapshotBurstMax,
      this.snapshotsThisFrame,
    );
    if (this.snapshotsThisFrame === 2) this.reportStats.snapshotBurstCount += 1;
    this.noteSnapshotTick(tick);
    if (!documentHidden && this.lastSnapshotArrivedAt != null) {
      const gap = now - this.lastSnapshotArrivedAt;
      this.reportStats.snapshotGapMaxMs = Math.max(this.reportStats.snapshotGapMaxMs, gap);
      const delta = Math.abs(gap - this.snapshotMs);
      this.snapshotJitterDeltas.push(delta);
      if (this.snapshotJitterDeltas.length > JITTER_WINDOW) {
        this.snapshotJitterDeltas.splice(0, this.snapshotJitterDeltas.length - JITTER_WINDOW);
      }
      this.health.jitterMs = Math.max(...this.snapshotJitterDeltas, 0);
      const jitterActive = delta >= JITTER_ISSUE_MS;
      this.health.issues.jitter.active = jitterActive;
      if (jitterActive) {
        this.health.issues.jitter.count += 1;
        this.reportStats.jitterSamples += 1;
      }
    }
    this.lastSnapshotArrivedAt = now;
  }

  noteSnapshotTick(tick) {
    const current = finiteU32(tick);
    if (current == null) return;
    const previous = this.lastSnapshotTickForCadence;
    if (previous != null) {
      if (current < previous) {
        this.reportStats.staleSnapshotCount += 1;
        return;
      }
      const gap = current - previous;
      this.reportStats.snapshotTickGapMax = Math.max(this.reportStats.snapshotTickGapMax, gap);
      if (gap === 0) this.reportStats.duplicateSnapshotCount += 1;
      else if (gap > 1) this.reportStats.skippedSnapshotCount += 1;
    }
    this.lastSnapshotTickForCadence = current;
  }

  applyServerNetStatus(status) {
    if (!status) return;
    this.health.serverTickMs = status.tickMs;
    this.health.serverLagMs = status.serverLagMs;
    this.health.issues.slowTick.active = !!status.slowTick;
    this.health.issues.slowTick.count = status.slowTickCount || 0;
    this.health.issues.headOfLine.active = !!status.headOfLine;
    this.health.issues.headOfLine.count = status.headOfLineCount || 0;
  }

  refreshLatency() {
    if (this.net.latencyUpdatedAt === this.lastLatencySampleAt) return;
    this.lastLatencySampleAt = this.net.latencyUpdatedAt;
    this.health.latencyMs = this.net.latency;
    const latencyActive = Number.isFinite(this.net.latency) && this.net.latency >= LATENCY_ISSUE_MS;
    this.health.issues.latency.active = latencyActive;
    if (latencyActive) {
      this.health.issues.latency.count += 1;
      this.reportStats.badRttSamples += 1;
    }
    if (Number.isFinite(this.net.latency)) {
      this.reportStats.rttMaxMs = Math.max(this.reportStats.rttMaxMs, this.net.latency);
    }
  }

  publish(displayedFrameCount, now = performance.now()) {
    if (Number.isFinite(displayedFrameCount)) this.notePresentations(displayedFrameCount, now);
    this.statusBadge?.setMatchMetrics(this.metrics());
  }

  metrics() {
    return {
      latencyMs: this.health.latencyMs,
      serverTickMs: this.health.serverTickMs,
      serverLagMs: this.health.serverLagMs,
      jitterMs: this.health.jitterMs,
      fps: this.health.fps,
      fpsOneMinute: this.health.fpsOneMinute,
      issues: this.health.issues,
    };
  }
}

function finiteU32(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 0xffffffff) return null;
  return n;
}

function finiteNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function predictionModeIndicatesLocalReplay(mode) {
  return mode === "predicting" || mode === "resyncing";
}
