import { playerAnalysisRows } from "./observer_analysis_rows.js";
import { resourceIconHtml, resourceValueElement } from "./resource_icons.js";
import { HARVEST_TICKS, OIL_LOAD, TICK_HZ } from "./config.js";

const SAMPLE_INTERVAL_TICKS = 30;
const HISTORY_METRICS = Object.freeze({
  collection: { label: "collection per second", fields: ["steel", "oil"], minExtent: true },
  alive: { label: "alive resources", fields: ["aliveSteel", "aliveOil"] },
  lost: { label: "resources lost", fields: ["lostSteel", "lostOil"] },
  units: { label: "current army value", fields: ["unitSteel", "unitOil"] },
});
const HISTORY_FIELDS = Object.values(HISTORY_METRICS).flatMap((metric) => metric.fields);
const SVG_NS = "http://www.w3.org/2000/svg";
export const RESOURCE_COLLECTION_WINDOW_SECONDS = 5;
const COLLECTION_RATE_WINDOW_SECONDS = 30;
const COLLECTION_WINDOW_TICKS = TICK_HZ * RESOURCE_COLLECTION_WINDOW_SECONDS;
const STEEL_LOAD = 2;
const STEEL_PATCHES_PER_BASE = 12;
const OIL_PATCHES_PER_BASE = 3;
const HARVESTS_PER_WINDOW = COLLECTION_WINDOW_TICKS / HARVEST_TICKS;
export const RESOURCE_ADVANTAGE_MIN_EXTENT = Object.freeze({
  steel: STEEL_PATCHES_PER_BASE * STEEL_LOAD * HARVESTS_PER_WINDOW,
  oil: OIL_PATCHES_PER_BASE * OIL_LOAD * HARVESTS_PER_WINDOW,
});

export class ResourceCollectionHistory {
  constructor() {
    this.samples = [];
    this.revision = 0;
  }

  applyReplaySamples(payload) {
    if (!Array.isArray(payload?.samples)) return;
    if (payload.replace) this.samples = [];
    for (const entry of payload.samples) {
      const tick = Number(entry?.tick);
      if (!Number.isSafeInteger(tick) || tick < 0) continue;
      const steel = Number(entry?.steel);
      const oil = Number(entry?.oil);
      if (!Number.isSafeInteger(steel) || !Number.isSafeInteger(oil)) continue;
      if (this.samples.length && this.samples.at(-1).tick >= tick) continue;
      const sample = { tick };
      for (const field of HISTORY_FIELDS) {
        const value = entry?.[field];
        sample[field] = Number.isSafeInteger(value) ? value : null;
      }
      sample.players = (Array.isArray(entry.players) ? entry.players : [])
        .filter((player) => Number.isSafeInteger(player?.id) && player.id > 0
          && HISTORY_FIELDS.every((field) => Number.isSafeInteger(player[field])))
        .map((player) => ({ ...player }));
      this.samples.push(sample);
    }
    this.revision += 1;
  }

  record(analysis) {
    const tick = Math.max(0, Math.trunc(Number(analysis?.tick) || 0));
    const players = Array.isArray(analysis?.players) ? analysis.players : [];
    if (players.length < 2 || players.length > 4) {
      if (this.samples.length) this.revision += 1;
      this.samples = [];
      return;
    }

    const ids = players.map((player) => player.id).sort((a, b) => a - b);
    const last = this.samples.at(-1);
    if (last && (last.playerIds?.length !== ids.length
      || ids.some((id, index) => last.playerIds[index] !== id))) {
      this.samples = [];
    } else if (last && tick < last.tick) {
      this.samples = this.samples.filter((sample) => sample.tick <= tick);
      this.revision += 1;
    }
    const current = this.samples.at(-1);
    if (current && tick - current.tick < SAMPLE_INTERVAL_TICKS) return;
    const targetTick = tick - COLLECTION_WINDOW_TICKS;
    const baseline = this.samples.findLast((sample) => sample.tick <= targetTick);
    const hasWindowBaseline = baseline && targetTick - baseline.tick <= SAMPLE_INTERVAL_TICKS;
    const series = [...players].sort((a, b) => a.id - b.id).map((player) => {
      const lifetimeSteel = player.resources?.lifetime?.steel || 0;
      const lifetimeOil = player.resources?.lifetime?.oil || 0;
      const prior = hasWindowBaseline && baseline.players.find((row) => row.id === player.id);
      const lostSteel = player.resourcesLost?.steel || 0;
      const lostOil = player.resourcesLost?.oil || 0;
      return {
        id: player.id, lifetimeSteel, lifetimeOil, lostSteel, lostOil,
        aliveSteel: lifetimeSteel - lostSteel,
        aliveOil: lifetimeOil - lostOil,
        unitSteel: unitValue(player, "steelValue"),
        unitOil: unitValue(player, "oilValue"),
        steel: prior ? lifetimeSteel - prior.lifetimeSteel : 0,
        oil: prior ? lifetimeOil - prior.lifetimeOil : 0,
      };
    });
    const sample = { tick, playerIds: ids, players: series };
    for (const field of HISTORY_FIELDS) sample[field] = series[0][field] - series[1][field];
    this.samples.push(sample);
    this.revision += 1;
  }
}

function unitValue(player, field) {
  return (player.units || []).reduce((total, unit) => total + (unit[field] || 0), 0);
}

export function normalizeResourceWindows(resources) {
  return {
    lifetime: normalizeResourceTotals(resources?.lifetime),
    last5s: normalizeResourceTotals(resources?.last5s),
    lastMinute: normalizeResourceTotals(resources?.lastMinute),
  };
}

export function renderResourcesMetric({ analysis, players, collectionHistory = [] }) {
  const wrap = document.createElement("div");
  wrap.className = "replay-analysis-metric replay-resources";
  const rows = playerAnalysisRows({ analysis, players });
  if (!analysis) {
    wrap.appendChild(renderEmptyMetric("Waiting for observer analysis"));
    return wrap;
  }
  if (!rows.length) {
    wrap.appendChild(renderEmptyMetric("No players"));
    return wrap;
  }

  wrap.appendChild(renderMetricAdvantage({
    rows,
    samples: collectionHistory,
    currentTick: analysis.tick,
  }));

  for (const window of RESOURCE_WINDOWS) {
    wrap.appendChild(renderResourceWindowGroup({
      label: window.label,
      resourceKey: window.resourceKey,
      players: rows,
    }));
  }
  return wrap;
}

export function collectionAdvantageAreaPoints(
  samples,
  resource,
  width = 420,
  height = 92,
  minExtent = 0,
  currentTick = null,
) {
  if (!Array.isArray(samples) || samples.length === 0) return [];
  const mid = height / 2;
  const extent = Math.max(
    1,
    Number(minExtent) || 0,
    ...samples.map((sample) => Math.abs(Number(sample?.[resource]) || 0)),
  );
  const lastSampleTick = Math.max(0, Number(samples[samples.length - 1]?.tick) || 0);
  const lastTick = Math.max(lastSampleTick, Number(currentTick) || 0);
  const tickSpan = Math.max(1, lastTick);
  return samples.map((sample) => ({
    x: Math.max(0, Math.min(1, (Number(sample?.tick) || 0) / tickSpan)) * width,
    y: mid - ((Number(sample?.[resource]) || 0) / extent) * (mid - 5),
  }));
}

export function renderAliveResourcesMetric({ analysis, players, collectionHistory = [] }) {
  const wrap = renderAnalysisMetric("replay-alive-resources", "Lifetime resources still alive");
  const note = document.createElement("div");
  note.className = "replay-analysis-note";
  note.textContent = "Lifetime mined resources minus destroyed unit and building value.";
  wrap.appendChild(note);

  const rows = playerAnalysisRows({ analysis, players });
  if (!analysis) {
    wrap.appendChild(renderEmptyMetric("Waiting for observer analysis"));
    return wrap;
  }
  if (!rows.length) {
    wrap.appendChild(renderEmptyMetric("No players"));
    return wrap;
  }

  wrap.appendChild(renderMetricAdvantage({
    rows,
    samples: collectionHistory,
    currentTick: analysis.tick,
    metric: "alive",
  }));

  for (const player of rows) {
    wrap.appendChild(renderAliveResourcesRow(player));
  }
  return wrap;
}

export function renderResourcesLostMetric({ analysis, players, collectionHistory = [], breakdown }) {
  const wrap = renderAnalysisMetric("replay-resources-lost", "Resources lost");
  wrap.title = "Destroyed unit and building value. Higher graph values mean more resources lost.";

  const rows = playerAnalysisRows({ analysis, players });
  if (!analysis) {
    wrap.appendChild(renderEmptyMetric("Waiting for observer analysis"));
    return wrap;
  }
  if (!rows.length) {
    wrap.appendChild(renderEmptyMetric("No players"));
    return wrap;
  }

  wrap.appendChild(renderMetricAdvantage({ rows, samples: collectionHistory, currentTick: analysis.tick, metric: "lost" }));

  const total = rows.reduce((acc, player) => {
    acc.steel += player.resourcesLost.steel;
    acc.oil += player.resourcesLost.oil;
    return acc;
  }, { steel: 0, oil: 0 });
  wrap.appendChild(renderResourceLostRow({
    className: "replay-resources-lost-row is-total",
    name: "Total",
    color: "#e7dfc5",
    steel: total.steel,
    oil: total.oil,
  }));

  for (const player of rows) {
    breakdown.appendChild(renderResourceLostRow({
      className: "replay-resources-lost-row",
      name: player.name,
      color: player.color,
      steel: player.resourcesLost.steel,
      oil: player.resourcesLost.oil,
    }));
  }
  return wrap;
}

const RESOURCE_WINDOWS = [
  { label: "Last 5s", resourceKey: "last5s" },
  { label: "Last 1m", resourceKey: "lastMinute" },
  { label: "Lifetime", resourceKey: "lifetime" },
];

function collectionRateSamples(samples) {
  let start = 0;
  return samples.map((sample, index) => {
    const cutoff = sample.tick - COLLECTION_RATE_WINDOW_SECONDS * TICK_HZ;
    while (samples[start].tick < cutoff) start += 1;
    const baseline = samples[start];
    const seconds = (sample.tick - baseline.tick) / TICK_HZ;
    const players = sample.players || [];
    const priorPlayers = baseline.players || [];
    // Older history may contain only the five-second collection totals.
    if (start === index || players.length < 2 || players.length !== priorPlayers.length
      || !players.every((player, slot) => player.id === priorPlayers[slot].id
        && [player, priorPlayers[slot]].every((row) =>
          Number.isSafeInteger(row.lifetimeSteel) && Number.isSafeInteger(row.lifetimeOil)))) {
      const perSecond = (row) => ({
        ...row,
        steel: row.steel / RESOURCE_COLLECTION_WINDOW_SECONDS,
        oil: row.oil / RESOURCE_COLLECTION_WINDOW_SECONDS,
      });
      return { ...perSecond(sample), players: players.map(perSecond) };
    }
    const rates = players.map((player, slot) => ({
      ...player,
      steel: (player.lifetimeSteel - priorPlayers[slot].lifetimeSteel) / seconds,
      oil: (player.lifetimeOil - priorPlayers[slot].lifetimeOil) / seconds,
    }));
    return { ...sample, players: rates, steel: rates[0].steel - rates[1].steel, oil: rates[0].oil - rates[1].oil };
  });
}

export function renderMetricAdvantage({ rows, samples, currentTick, metric = "collection" }) {
  const descriptor = HISTORY_METRICS[metric];
  const metricLabel = descriptor.label;
  const divisor = metric === "collection" ? RESOURCE_COLLECTION_WINDOW_SECONDS : 1;
  const unit = metric === "collection" ? " /s" : "";
  samples = (samples || []).filter((sample) => descriptor.fields.every((field) => Number.isSafeInteger(sample[field])));
  if (metric === "collection") samples = collectionRateSamples(samples);
  const section = document.createElement("section");
  section.className = "replay-resource-advantage";

  if (rows.length >= 1 && rows.length <= 4
    && (rows.length !== 2 || samples.some((sample) => sample.players?.length > 2))) {
    for (const [index, resource] of ["steel", "oil"].entries()) {
      section.appendChild(renderPlayerHistoryChart({
        rows, samples, currentTick, resource, field: descriptor.fields[index],
        metric: metricLabel, unit,
        minExtent: descriptor.minExtent ? RESOURCE_ADVANTAGE_MIN_EXTENT[resource] / divisor : 0,
      }));
    }
    return section;
  }

  if (rows.length !== 2) {
    section.appendChild(renderEmptyMetric(`${metricLabel} graphs track two to four players.`));
    return section;
  }

  if (!Array.isArray(samples) || samples.length < 2) {
    section.appendChild(renderEmptyMetric(`Play the replay to build its ${metricLabel} timeline.`));
    return section;
  }

  for (const [index, resource] of ["steel", "oil"].entries()) {
    section.appendChild(renderAdvantageChart({
      resource,
      label: resource === "steel" ? "Steel" : "Oil",
      rows, samples, currentTick,
      metric: metricLabel, unit,
      field: descriptor.fields[index],
      minExtent: descriptor.minExtent ? RESOURCE_ADVANTAGE_MIN_EXTENT[resource] / divisor : 0,
      serial: index,
    }));
  }
  return section;
}

function renderPlayerHistoryChart({ rows, samples, currentTick, resource, field, metric, unit, minExtent }) {
  const figure = document.createElement("figure");
  figure.className = "replay-resource-advantage-chart replay-resource-player-chart";
  const caption = document.createElement("figcaption");
  caption.className = "replay-resource-advantage-chart-heading";
  const label = resource === "steel" ? "Steel" : "Oil";
  caption.innerHTML = `${resourceIconHtml(resource)}<span>${label}${unit}</span>`;
  if (unit) caption.title = `Per second, averaged over up to ${COLLECTION_RATE_WINDOW_SECONDS} seconds`;
  figure.appendChild(caption);
  // Require matching player ids; roster order and observer vision may change independently.
  const timeline = samples.filter((sample) => rows.every((row) =>
    sample.players?.some((player) => player.id === row.id && Number.isFinite(player[field]))));
  if (timeline.length < 2) {
    figure.appendChild(renderEmptyMetric(`Play to build its ${metric} timeline.`));
    return figure;
  }
  const width = 420;
  const height = 110;
  const plotLeft = 6;
  const plotRight = width - 49;
  const values = timeline.flatMap((sample) => rows.map((row) =>
    sample.players.find((player) => player.id === row.id)[field]));
  const lower = Math.min(0, ...values);
  const upper = Math.max(1, minExtent || 0, ...values);
  const y = (value) => 5 + (upper - value) / (upper - lower) * (height - 10);
  const lastTick = Math.max(1, timeline.at(-1).tick, Number(currentTick) || 0);
  const svg = svgElement("svg", {
    viewBox: `0 0 ${width} ${height + 18}`,
    role: "img",
    "aria-label": `${label} ${metric} by player over game time. ${rows.map((row) => row.name).join(", ")}.`,
  });
  svg.appendChild(svgElement("path", {
    d: `M ${plotLeft},${y(0)} H ${plotRight}`,
    class: "replay-resource-advantage-zero",
  }));
  svg.appendChild(svgElement("path", {
    d: `M ${plotRight},5 V ${height - 5}`,
    class: "replay-resource-advantage-axis",
  }));
  for (const fraction of [0, 0.5, 1]) {
    const value = lower + fraction * (upper - lower);
    svg.appendChild(svgElement("path", {
      d: `M ${plotLeft},${y(value)} H ${plotRight + 4}`,
      class: "replay-resource-advantage-grid",
    }));
    appendTimeLabel(svg, plotRight + 8, y(value) + 3,
      value.toLocaleString("en-US", { maximumFractionDigits: 1 }), "start");
  }
  for (const row of rows) {
    const points = timeline.map((sample) => {
      const value = sample.players.find((player) => player.id === row.id)[field];
      return `${(plotLeft + sample.tick / lastTick * (plotRight - plotLeft)).toFixed(1)},${y(value).toFixed(1)}`;
    });
    svg.appendChild(svgElement("path", {
      d: `M ${points.join(" L ")}`, fill: "none", stroke: safeCssColor(row.color),
      "stroke-width": 2, "data-player-id": row.id,
    }));
  }
  for (const fraction of [0, 0.5, 1]) {
    appendTimeLabel(svg, plotLeft + fraction * (plotRight - plotLeft), height + 13,
      formatReplayTick(lastTick * fraction), fraction === 0 ? "start" : fraction === 1 ? "end" : "middle");
  }
  figure.appendChild(svg);
  const legend = document.createElement("div");
  legend.className = "replay-resource-history-legend";
  for (const row of rows) {
    const entry = document.createElement("span");
    entry.className = "replay-resources-player";
    const swatch = document.createElement("span");
    swatch.className = "replay-analysis-player-swatch";
    swatch.setAttribute("style", `background:${safeCssColor(row.color)};`);
    const name = document.createElement("span");
    name.textContent = row.name;
    entry.append(swatch, name);
    legend.appendChild(entry);
  }
  figure.appendChild(legend);
  return figure;
}

function renderAdvantageChart({ resource, label, rows, samples, currentTick, metric, unit, field, minExtent, serial }) {
  const width = 420;
  const chartHeight = 92;
  const labelHeight = 18;
  const plotLeft = 6;
  const plotRight = width - 49;
  const rawExtent = Math.max(1, minExtent, ...samples.map((sample) => Math.abs(sample[field])));
  const magnitude = 10 ** Math.floor(Math.log10(rawExtent));
  const extent = [1, 2, 2.5, 5, 10].map((step) => step * magnitude).find((value) => value >= rawExtent);
  const mid = chartHeight / 2;
  const points = collectionAdvantageAreaPoints(
    samples,
    field,
    plotRight - plotLeft,
    chartHeight,
    extent,
    currentTick,
  )
    .map((point) => ({ ...point, x: point.x + plotLeft }));
  const curve = points.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" L ");
  const area = `M ${plotLeft},${mid} L ${curve} L ${plotRight},${mid} Z`;
  const clipTopId = `resource-advantage-top-${field}-${serial}`;
  const clipBottomId = `resource-advantage-bottom-${field}-${serial}`;

  const figure = document.createElement("figure");
  figure.className = "replay-resource-advantage-chart";
  const caption = document.createElement("figcaption");
  caption.className = "replay-resource-advantage-chart-heading";
  caption.innerHTML = `${resourceIconHtml(resource)}<span>${label}${unit}</span>`;
  if (unit) caption.title = `Per second, averaged over up to ${COLLECTION_RATE_WINDOW_SECONDS} seconds`;
  figure.appendChild(caption);

  const svg = svgElement("svg", {
    viewBox: `0 0 ${width} ${chartHeight + labelHeight}`,
    role: "img",
    "aria-label": `${label} ${metric} advantage over replay time. ${rows[0].name} is above the center line and ${rows[1].name} is below.`,
  });
  const defs = svgElement("defs");
  const topClip = svgElement("clipPath", { id: clipTopId });
  topClip.appendChild(svgElement("rect", { x: 0, y: 0, width, height: mid }));
  const bottomClip = svgElement("clipPath", { id: clipBottomId });
  bottomClip.appendChild(svgElement("rect", { x: 0, y: mid, width, height: mid }));
  defs.append(topClip, bottomClip);
  svg.appendChild(defs);
  svg.appendChild(svgElement("path", {
    d: area,
    fill: safeCssColor(rows[0].color),
    opacity: "0.72",
    "clip-path": `url(#${clipTopId})`,
  }));
  svg.appendChild(svgElement("path", {
    d: area,
    fill: safeCssColor(rows[1].color),
    opacity: "0.72",
    "clip-path": `url(#${clipBottomId})`,
  }));
  svg.appendChild(svgElement("path", {
    d: `M ${plotLeft},${mid} H ${plotRight}`,
    class: "replay-resource-advantage-zero",
  }));
  svg.appendChild(svgElement("path", {
    d: `M ${curve}`,
    class: "replay-resource-advantage-outline",
  }));
  svg.appendChild(svgElement("path", {
    d: `M ${plotRight},5 V ${chartHeight - 5}`,
    class: "replay-resource-advantage-axis",
  }));
  for (const fraction of [1, 0.5, 0, -0.5, -1]) {
    const y = mid - fraction * (mid - 5);
    svg.appendChild(svgElement("path", {
      d: `M ${plotLeft},${y} H ${plotRight + 4}`,
      class: fraction === 0 ? "replay-resource-advantage-zero" : "replay-resource-advantage-grid",
    }));
    const tick = svgElement("text", { x: plotRight + 8, y: y + 3 });
    const value = extent * fraction;
    tick.textContent = `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toLocaleString("en-US", { maximumFractionDigits: 1 })}`;
    svg.appendChild(tick);
  }
  for (const [index, player] of rows.entries()) {
    const name = svgElement("text", {
      x: plotLeft + 4,
      y: index === 0 ? mid - 8 : mid + 16,
      class: "replay-resource-advantage-player-label",
      style: `fill:${safeCssColor(player.color)};`,
    });
    name.textContent = player.name;
    svg.appendChild(name);
  }
  const lastSampleTick = Math.max(0, Number(samples[samples.length - 1]?.tick) || 0);
  const lastTick = Math.max(lastSampleTick, Number(currentTick) || 0);
  appendTimeLabel(svg, plotLeft, chartHeight + 13, formatReplayTick(0), "start");
  appendTimeLabel(
    svg,
    plotLeft + ((plotRight - plotLeft) / 2),
    chartHeight + 13,
    formatReplayTick(lastTick / 2),
    "middle",
  );
  appendTimeLabel(svg, plotRight, chartHeight + 13, formatReplayTick(lastTick), "end");
  figure.appendChild(svg);
  return figure;
}

function svgElement(tag, attributes = {}) {
  const element = document.createElementNS?.(SVG_NS, tag) || document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  return element;
}

function appendTimeLabel(svg, x, y, value, anchor) {
  const label = svgElement("text", { x, y, "text-anchor": anchor });
  label.textContent = value;
  svg.appendChild(label);
}

function formatReplayTick(tick) {
  const seconds = Math.max(0, Math.floor((Number(tick) || 0) / TICK_HZ));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function normalizeResourceTotals(totals) {
  return {
    steel: Math.max(0, Math.trunc(Number(totals?.steel) || 0)),
    oil: Math.max(0, Math.trunc(Number(totals?.oil) || 0)),
  };
}

function renderAnalysisMetric(className, headingText) {
  const wrap = document.createElement("div");
  wrap.className = `replay-analysis-metric ${className}`;
  const heading = document.createElement("div");
  heading.className = "replay-analysis-metric-heading";
  heading.textContent = headingText;
  wrap.appendChild(heading);
  return wrap;
}

function renderEmptyMetric(text) {
  const empty = document.createElement("div");
  empty.className = "replay-analysis-empty";
  empty.textContent = text;
  return empty;
}

function renderResourceWindowGroup({ label, resourceKey, players }) {
  const group = document.createElement("div");
  group.className = "replay-resources-group";

  const heading = document.createElement("div");
  heading.className = "replay-resources-window";
  heading.textContent = label;
  group.appendChild(heading);

  for (const player of players) {
    group.appendChild(renderResourcePlayerRow({
      name: player.name,
      color: player.color,
      totals: player.resources?.[resourceKey],
    }));
  }
  return group;
}

function renderResourcePlayerRow({ name, color, totals }) {
  const row = document.createElement("div");
  row.className = "replay-resources-row";

  const player = document.createElement("span");
  player.className = "replay-resources-player";

  const swatch = document.createElement("span");
  swatch.className = "replay-analysis-player-swatch";
  swatch.setAttribute("style", `background:${safeCssColor(color)};`);
  swatch.setAttribute("aria-hidden", "true");

  const nameEl = document.createElement("span");
  nameEl.className = "replay-resources-name";
  nameEl.textContent = name;
  player.append(swatch, nameEl);

  const steelEl = resourceValueElement("steel", totals?.steel || 0, "replay-resources-steel");
  const oilEl = resourceValueElement("oil", totals?.oil || 0, "replay-resources-oil");

  row.append(player, steelEl, oilEl);
  return row;
}

function renderAliveResourcesRow(player) {
  const row = document.createElement("div");
  row.className = "replay-resources-lost-row replay-alive-resources-row";

  const swatch = document.createElement("span");
  swatch.className = "replay-analysis-player-swatch";
  swatch.setAttribute("style", `background:${safeCssColor(player.color)};`);
  swatch.setAttribute("aria-hidden", "true");

  const name = document.createElement("span");
  name.className = "replay-resources-lost-name";
  name.textContent = player.name;

  const steel = player.resources.lifetime.steel - player.resourcesLost.steel;
  const oil = player.resources.lifetime.oil - player.resourcesLost.oil;
  row.append(
    swatch,
    name,
    resourceValueElement("steel", steel, "replay-resources-lost-steel", { allowNegative: true }),
    resourceValueElement("oil", oil, "replay-resources-lost-oil", { allowNegative: true }),
  );
  return row;
}

function safeCssColor(color) {
  return typeof color === "string" && /^#[0-9a-fA-F]{3,8}$/.test(color) ? color : "#e7dfc5";
}

function renderResourceLostRow({ className, name, color, steel, oil }) {
  const row = document.createElement("div");
  row.className = className;

  const swatch = document.createElement("span");
  swatch.className = "replay-analysis-player-swatch";
  swatch.setAttribute("style", `background:${safeCssColor(color)};`);
  swatch.setAttribute("aria-hidden", "true");

  const nameEl = document.createElement("span");
  nameEl.className = "replay-resources-lost-name";
  nameEl.textContent = name;

  const steelEl = resourceValueElement("steel", steel, "replay-resources-lost-steel");
  const oilEl = resourceValueElement("oil", oil, "replay-resources-lost-oil");

  row.append(swatch, nameEl, steelEl, oilEl);
  return row;
}
