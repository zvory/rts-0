import { ABILITIES, TICK_HZ } from "../config.js";
import { ABILITY, KIND } from "../protocol.js";
import { finiteNumber } from "./shared.js";

export function _drawBreakthroughAuras(view, entities = []) {
  if (!view || typeof view.selectedEntities !== "function" || !Array.isArray(entities)) return;
  const definition = ABILITIES[ABILITY.BREAKTHROUGH];
  const tileSize = (this._map && this._map.tileSize) || 32;
  const radiusPx = (definition?.radiusTiles || 0) * tileSize;
  if (radiusPx <= 0) return;

  const drawnIds = new Set();
  for (const entity of entities) {
    if (entity.kind !== KIND.COMMAND_CAR || auraExpiresIn(entity) <= 0) continue;
    if (!finiteNumber(entity.x) || !finiteNumber(entity.y)) continue;
    drawAura(this._groundFeedbackGfx, entity, radiusPx);
    drawnIds.add(entity.id);
  }

  for (const entity of view.selectedEntities()) {
    if (entity.kind !== KIND.COMMAND_CAR || drawnIds.has(entity.id)) continue;
    if (!finiteNumber(entity.x) || !finiteNumber(entity.y)) continue;
    drawAura(this._groundFeedbackGfx, entity, radiusPx);
  }
}

const GOLD = 0xffbc43;
const LIGHT = 0xfff3b6;
const TURN = 2 * Math.PI;

function arcs(g, x, y, radius, count, span, width, color, alpha) {
  for (let i = 0; i < count; i++) {
    const angle = i * TURN / count;
    const half = span ?? (i % 4 === 0 ? 0.081 : 0.035);
    g.moveTo(x + radius * Math.cos(angle - half), y + radius * Math.sin(angle - half));
    g.arc(x, y, radius, angle - half, angle + half);
  }
  g.stroke({ width, color, alpha, cap: "round" });
}

export function drawBreakthroughMarkers(g, x, y, radius, bright = false) {
  arcs(g, x, y, radius, 16, null, 3, 0x38250e, 0.32);
  arcs(g, x, y, radius, 16, null, 1.7, GOLD, bright ? 1 : 0.65);
  for (let i = 0; i < 16; i++) {
    const angle = i * TURN / 16;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    g.moveTo(x + c * radius, y + s * radius);
    g.lineTo(x + c * (radius - 6), y + s * (radius - 6));
  }
  g.stroke({ width: 2, color: LIGHT, alpha: 0.7 });
}

function ring(g, x, y, radius, width, color, alpha) {
  if (radius > 0) g.circle(x, y, radius).stroke({ width, color, alpha });
}

function drawAura(g, entity, radius) {
  const { x, y } = entity;
  const remaining = auraExpiresIn(entity);
  drawBreakthroughMarkers(g, x, y, radius, remaining > 0);
  if (remaining <= 0) return;

  // Anchor the wave to the cast so late observers never replay activation.
  const elapsed = Math.max(0, ABILITIES[ABILITY.BREAKTHROUGH].durationTicks - remaining) / TICK_HZ;
  const progress = elapsed / 0.63;
  if (progress < 1) {
    const front = radius * (1 - (1 - progress) ** 2);
    for (let i = 0; i < 6; i++) {
      ring(g, x, y, front - i * 4, 5, GOLD, (1 - progress) * 0.32 * (1 - i / 6));
    }
    ring(g, x, y, front, 2.5, LIGHT, 1 - progress ** 2);
  }

  const pulse = 0.5 + 0.5 * Math.cos((elapsed - 0.55) * 4);
  for (let i = 0; i < 8; i++) {
    ring(g, x, y, radius - i * 3 - 1, 3.25, GOLD, (0.16 + 0.14 * pulse) * (1 - i / 8) ** 2);
  }
  ring(g, x, y, radius, 1.5, LIGHT, 0.58);
  arcs(g, x, y, radius, 8, 0.04 + 0.17 * pulse, 3, LIGHT, 0.89);
}

function auraExpiresIn(entity) {
  return Number.isFinite(entity?.breakthroughAuraTicks) ? entity.breakthroughAuraTicks : 0;
}
