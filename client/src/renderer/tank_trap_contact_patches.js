import { gfxFill, gfxNoFill, gfxPoly, gfxStroke, gfxStrokeLine } from './native_graphics.js';
import { TANK_TRAP_ANGLES, TANK_TRAP_SCALES, tankTrapVariant } from './rigs/tank_trap_shadow_geometry.js';

// Actual lower supporting edges from tank-trap-grounded-v2/contacts.json.
// Keep the scuffs in the battlefield plane; neither they nor their color billboard with the body.
const SUPPORTS = [
  { x: -0.8515860223176952, y: 0, edgeAngle: Math.PI / 2 },
  { x: 0.4257930111588474, y: -0.737495128834866, edgeAngle: Math.PI / 2 + Math.PI * 2 / 3 },
  { x: 0.42579301115884804, y: 0.7374951288348657, edgeAngle: Math.PI / 2 + Math.PI * 4 / 3 },
];
const NEUTRAL_CONTACT = 0x292824;

export function tankTrapContactPatches(entity) {
  const variant = tankTrapVariant(entity.id), angle = TANK_TRAP_ANGLES[variant];
  const scale = TANK_TRAP_SCALES[variant], c = Math.cos(angle), s = Math.sin(angle);
  return SUPPORTS.map((foot, index) => ({
    x: entity.x + (foot.x * c - foot.y * s) * scale,
    y: entity.y + (foot.x * s + foot.y * c) * scale,
    angle: angle + foot.edgeAngle,
    width: .19 * scale,
    seed: ((entity.id || 0) * 37 + index * 17) >>> 0,
  }));
}

// Fifteen translucent patches per trap otherwise get repacked into the
// changing world batch every frame. Share one retained group per contiguous
// run. Never move a patch across an intervening building shadow.
export function trapContactGroup(layer) {
  const last = layer.children.at(-1);
  if (last?.rtsTrapContacts) return last;
  const group = new PIXI.Container();
  group.rtsTrapContacts = true;
  group.isRenderGroup = layer.rtsBatchEnabled !== false;
  return layer.addChild(group);
}

export function drawTankTrapContactPatches(renderer, entity, alpha = 1) {
  const key = `trapCombined|${entity.id}|${entity.x}|${entity.y}|${alpha}`;
  const g = renderer._staticSlot?.('buildingShadows', entity.id, key, trapContactGroup)
    || renderer._slot('buildingShadows', entity.id);
  g.position.set(0, 0);
  if (g.rtsStaticRedraw === false) return;
  gfxStroke(g, 0);
  // Combine the broad translucent imprint with stronger individual foot patches.
  const variant = tankTrapVariant(entity.id), scale = TANK_TRAP_SCALES[variant];
  const angle = TANK_TRAP_ANGLES[variant], ca = Math.cos(angle), sa = Math.sin(angle);
  for (const [radius, opacity] of [[1.26, .065], [1.10, .08], [.94, .08]]) {
    const points = [];
    for (let i = 0; i < 12; i++) {
      const theta = i * Math.PI / 6;
      const variation = .94 + .06 * Math.sin(i * 2.31 + entity.id * .73);
      const shape = .86 + .11 * Math.cos(theta * 3 - Math.PI);
      const x = Math.cos(theta) * radius * variation * shape * scale;
      const y = Math.sin(theta) * radius * variation * shape * scale;
      points.push(entity.x + x * ca - y * sa, entity.y + x * sa + y * ca);
    }
    gfxFill(g, 0x141512, opacity * alpha);
    gfxPoly(g, points);
  }
  for (const foot of tankTrapContactPatches(entity)) {
    const c = Math.cos(foot.angle), s = Math.sin(foot.angle);
    // Three small translucent concentric scuffs rather than a tile-wide dirt pad.
    for (const [rx, ry, opacity] of [[8.8, 5.8, .105], [6.75, 4.3, .14], [4.75, 2.7, .21]]) {
      const points = [];
      for (let i = 0; i < 10; i++) {
        const a = i * Math.PI / 5;
        const irregularity = 1 + .13 * Math.sin(foot.seed + i * 2.71);
        const x = Math.cos(a) * rx * irregularity, y = Math.sin(a) * ry * irregularity;
        points.push(foot.x + x * c - y * s, foot.y + x * s + y * c);
      }
      gfxFill(g, NEUTRAL_CONTACT, opacity * alpha);
      gfxPoly(g, points);
    }
    const halfEdge = foot.width * .72;
    gfxStrokeLine(g, foot.x - c * halfEdge, foot.y - s * halfEdge,
      foot.x + c * halfEdge, foot.y + s * halfEdge, 1.2, NEUTRAL_CONTACT, .42 * alpha);
  }
  gfxNoFill(g);
  g.rtsStaticRenderKey = key;
}
