import { gfxNoFill, gfxCircle, gfxPoly, gfxStrokeLine, gfxStrokePaths, gfxFill, gfxStroke } from "./native_graphics.js";
import { COLORS, TANK_BODY } from "../config.js";
import { KIND } from "../protocol.js";
import { WEAPON_RECOIL_PX, ZERO_OFFSET } from "./palette.js";

export function rendererVisualNow(renderer) {
  return renderer?.visualNow?.() ?? performance.now();
}

// Shared pure renderer helpers.

/** Per-attacker muzzle-flash radius in world px. 0 means no flash for this kind. */
export function muzzleFlashRadius(kind) {
  if (kind === KIND.ARTILLERY) return 11;
  if (kind === KIND.TANK) return 18;
  if (kind === KIND.ANTI_TANK_GUN) return 15;
  if (kind === KIND.SCOUT_CAR || kind === KIND.COMMAND_CAR) return 9;
  if (kind === KIND.MACHINE_GUNNER) return 9;
  if (kind === KIND.RIFLEMAN || kind === KIND.PANZERFAUST) return 7;
  return 0;
}

export function weaponRecoilOffset(kind, progress) {
  return (WEAPON_RECOIL_PX[kind] || 0) * clamp01(progress);
}

/** Clamp a number to [0,1]. */
export function clamp01(v) {
  if (v == null || Number.isNaN(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Smoothstep easing on [0,1]. */
export function smoothstep01(v) {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function dashedLine(g, x1, y1, x2, y2, dash, gap, width, color, alpha = 1) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len <= 0.001) return;
  const ux = dx / len;
  const uy = dy / len;
  const paths = [];
  let cursor = 0;
  while (cursor < len) {
    const end = Math.min(cursor + dash, len);
    paths.push([
      [x1 + ux * cursor, y1 + uy * cursor],
      [x1 + ux * end, y1 + uy * end],
    ]);
    cursor = end + gap;
  }
  gfxStrokePaths(g, paths, width, color, alpha);
}

export function ellipseDashes(rx, ry, dash, gap) {
  // Measure the curve in world pixels. Equal angle steps would stretch dashes
  // along the flatter sides of an ellipse and compress them near its ends.
  const segments = Math.ceil(2 * Math.PI * Math.max(rx, ry));
  const samples = [{ x: rx, y: 0, distance: 0 }];
  for (let i = 1; i <= segments; i += 1) {
    const angle = i * 2 * Math.PI / segments;
    const x = rx * Math.cos(angle);
    const y = ry * Math.sin(angle);
    const prev = samples[i - 1];
    samples.push({ x, y, distance: prev.distance + Math.hypot(x - prev.x, y - prev.y) });
  }
  const length = samples[segments].distance;
  const count = Math.max(1, Math.round(length / (dash + gap)));
  const period = length / count;
  const paths = [];
  let next = 1;
  function pointAt(distance) {
    while (samples[next].distance < distance) next += 1;
    const a = samples[next - 1];
    const b = samples[next];
    const t = (distance - a.distance) / (b.distance - a.distance);
    return [lerp(a.x, b.x, t), lerp(a.y, b.y, t)];
  }
  for (let i = 0; i < count; i += 1) {
    // Adjust the gaps evenly so the last and first dashes meet cleanly.
    const middle = (i + 0.5) * period;
    paths.push([pointAt(middle - dash / 2), pointAt(middle), pointAt(middle + dash / 2)]);
  }
  return paths;
}

export function rectEdgePointTowardCenter(fromX, fromY, centerX, centerY, halfW, halfH) {
  const dx = centerX - fromX;
  const dy = centerY - fromY;
  if (Math.hypot(dx, dy) <= 0.001) return { x: centerX, y: centerY };

  const minX = centerX - halfW;
  const maxX = centerX + halfW;
  const minY = centerY - halfH;
  const maxY = centerY + halfH;
  let tEnter = 0;
  let tExit = 1;

  if (Math.abs(dx) > 0.001) {
    const tx1 = (minX - fromX) / dx;
    const tx2 = (maxX - fromX) / dx;
    tEnter = Math.max(tEnter, Math.min(tx1, tx2));
    tExit = Math.min(tExit, Math.max(tx1, tx2));
  } else if (fromX < minX || fromX > maxX) {
    return { x: centerX, y: centerY };
  }

  if (Math.abs(dy) > 0.001) {
    const ty1 = (minY - fromY) / dy;
    const ty2 = (maxY - fromY) / dy;
    tEnter = Math.max(tEnter, Math.min(ty1, ty2));
    tExit = Math.min(tExit, Math.max(ty1, ty2));
  } else if (fromY < minY || fromY > maxY) {
    return { x: centerX, y: centerY };
  }

  if (tEnter <= 0.001 || tEnter > tExit || tEnter > 1) return { x: centerX, y: centerY };
  return { x: fromX + dx * tEnter, y: fromY + dy * tEnter };
}

/** Point at angle `a` (radians) and distance `d` from the origin. */
export function polar(a, d) {
  return { x: Math.cos(a) * d, y: Math.sin(a) * d };
}

export function recoilVector(a, d) {
  return d > 0 ? polar(a + Math.PI, d) : ZERO_OFFSET;
}

export function offsetPoint(p, offset) {
  return { x: p.x + offset.x, y: p.y + offset.y };
}

export function rotatePoint(x, y, a) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: x * c - y * s, y: x * s + y * c };
}

export function rotatedPolygon(points, a) {
  const out = [];
  for (let i = 0; i < points.length; i += 2) {
    const p = rotatePoint(points[i], points[i + 1], a);
    out.push(p.x, p.y);
  }
  return out;
}

export function drawRotatedRect(g, cx, cy, w, h, a) {
  drawRotatedRectOffset(g, cx, cy, w, h, a, ZERO_OFFSET);
}

export function drawFreeRotatedRect(g, cx, cy, w, h, a) {
  const hw = w / 2;
  const hh = h / 2;
  const corners = [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ];
  const polygon = [];
  for (const [x, y] of corners) {
    const p = rotatePoint(x, y, a);
    polygon.push(cx + p.x, cy + p.y);
  }
  gfxPoly(g, polygon);
}

export function drawRotatedRectOffset(g, cx, cy, w, h, a, offset) {
  const hw = w / 2;
  const hh = h / 2;
  const corners = [
    [cx - hw, cy - hh],
    [cx + hw, cy - hh],
    [cx + hw, cy + hh],
    [cx - hw, cy + hh],
  ];
  const polygon = [];
  for (const [x, y] of corners) {
    const p = rotatePoint(x, y, a);
    polygon.push(p.x + offset.x, p.y + offset.y);
  }
  gfxPoly(g, polygon);
}

export function tankBodyVisual(stat = {}) {
  const body = stat.body || TANK_BODY;
  const halfLen = body.length * 0.5;
  const halfWidth = body.width * 0.5;
  const clearance = body.clearance || 0;
  return {
    halfLen,
    halfWidth,
    clearance,
    shadowRadius: Math.hypot(halfLen + clearance, halfWidth + clearance),
  };
}

export function isVehicleBodyKind(kind) {
  return kind === KIND.ANTI_TANK_GUN ||
    kind === KIND.ARTILLERY ||
    kind === KIND.ROCKET_LAUNCHER ||
    kind === KIND.TANK ||
    kind === KIND.SCOUT_CAR ||
    kind === KIND.COMMAND_CAR;
}

export function drawTankTracks(g, body, facing, motion) {
  const trackW = 5;
  const trackY = body.halfWidth - trackW * 0.5;
  const trackLen = body.halfLen * 2;
  gfxStroke(g, 1.5, 0x100d0a, 0.95);
  gfxFill(g, 0x15120f, 0.96);
  drawRotatedRect(g, 0, -trackY, trackLen, trackW, facing);
  drawRotatedRect(g, 0, trackY, trackLen, trackW, facing);
  gfxNoFill(g);

  drawTrackTreads(g, body, facing, -trackY, motion.leftPhase, motion.leftDir, motion.activity);
  drawTrackTreads(g, body, facing, trackY, motion.rightPhase, motion.rightDir, motion.activity);
}

export function drawTrackTreads(g, body, facing, y, phase, dir, activity) {
  const spacing = 6;
  const treadW = 2.4;
  const treadH = 4.4;
  const alpha = lerp(0.35, 0.82, clamp01(activity));
  const offset = positiveMod(phase * 0.85, spacing);
  gfxFill(g, dir < 0 ? 0x8f7f5e : 0xd8d0b0, alpha);
  for (let x = -body.halfLen - spacing; x <= body.halfLen + spacing; x += spacing) {
    const treadX = x + offset;
    if (treadX < -body.halfLen || treadX > body.halfLen) continue;
    drawRotatedRect(g, treadX, y, treadW, treadH, facing);
  }
  gfxNoFill(g);
}

export function drawTankHull(g, body, tint, facing) {
  const inset = 2;
  gfxFill(g, tint);
  gfxPoly(g, rotatedPolygon([
    -body.halfLen + inset, -body.halfWidth + 3,
    body.halfLen - 6, -body.halfWidth + 3,
    body.halfLen, -body.halfWidth + 7,
    body.halfLen, body.halfWidth - 7,
    body.halfLen - 6, body.halfWidth - 3,
    -body.halfLen + inset, body.halfWidth - 3,
    -body.halfLen, body.halfWidth - 7,
    -body.halfLen, -body.halfWidth + 7,
  ], facing));
  gfxNoFill(g);

  gfxFill(g, 0x1a1712, 0.24);
  drawRotatedRect(g, -2, 0, body.halfLen * 1.15, body.halfWidth * 0.82, facing);
  gfxNoFill(g);

  gfxFill(g, lightenColor(tint, 0.06), 0.95);
  drawRotatedRect(g, body.halfLen - 7, 0, 7, body.halfWidth * 1.35, facing);
  gfxNoFill(g);

  gfxFill(g, 0x1a1712, 0.22);
  drawRotatedRect(g, body.halfLen - 3, 0, 3, body.halfWidth * 1.2, facing);
  gfxNoFill(g);
}

export function drawScoutCar(g, body, tint, facing, weaponFacing, motion, recoil) {
  const sideAlpha = lerp(0.62, 0.88, motion.activity);

  // Single blocky truck hull with enclosed side running gear; nothing protrudes past the body.
  const noseShoulderX = body.halfLen * 0.4;
  const noseHalfWidth = body.halfWidth * 0.62;
  gfxFill(g, tint);
  gfxPoly(g, rotatedPolygon([
    -body.halfLen, -body.halfWidth,
    noseShoulderX, -body.halfWidth,
    body.halfLen, -noseHalfWidth,
    body.halfLen, noseHalfWidth,
    noseShoulderX, body.halfWidth,
    -body.halfLen, body.halfWidth,
  ], facing));
  gfxNoFill(g);

  gfxFill(g, 0x15120f, sideAlpha);
  drawRotatedRect(g, -body.halfLen * 0.08, -body.halfWidth * 0.78, body.halfLen * 1.58, body.halfWidth * 0.22, facing);
  drawRotatedRect(g, -body.halfLen * 0.08, body.halfWidth * 0.78, body.halfLen * 1.58, body.halfWidth * 0.22, facing);
  gfxNoFill(g);

  gfxFill(g, lightenColor(tint, 0.08), 0.96);
  drawRotatedRect(g, -body.halfLen * 0.32, 0, body.halfLen * 0.96, body.halfWidth * 1.44, facing);
  gfxNoFill(g);

  gfxFill(g, lightenColor(tint, 0.14), 0.95);
  gfxPoly(g, rotatedPolygon([
    body.halfLen * 0.1, -body.halfWidth * 0.68,
    body.halfLen * 0.58, -body.halfWidth * 0.56,
    body.halfLen * 0.9, -body.halfWidth * 0.4,
    body.halfLen * 0.9, body.halfWidth * 0.4,
    body.halfLen * 0.58, body.halfWidth * 0.56,
    body.halfLen * 0.1, body.halfWidth * 0.68,
  ], facing));
  gfxNoFill(g);

  gfxFill(g, 0x211b14, 0.82);
  drawRotatedRect(g, body.halfLen * 0.68, 0, body.halfLen * 0.2, body.halfWidth * 0.88, facing);
  drawRotatedRect(g, body.halfLen * 0.24, -body.halfWidth * 0.36, body.halfLen * 0.18, body.halfWidth * 0.34, facing);
  drawRotatedRect(g, body.halfLen * 0.24, body.halfWidth * 0.36, body.halfLen * 0.18, body.halfWidth * 0.34, facing);
  gfxNoFill(g);

  const hoodA = rotatePoint(body.halfLen * 0.48, -body.halfWidth * 0.45, facing);
  const hoodB = rotatePoint(body.halfLen * 0.48, body.halfWidth * 0.45, facing);
  gfxStrokeLine(g, hoodA.x, hoodA.y, hoodB.x, hoodB.y, 2, 0xd8d0b0, 0.6);

  const gunnerAnchor = rotatePoint(-body.halfLen * 0.42, 0, facing);
  const gunner = offsetPoint(gunnerAnchor, recoilVector(weaponFacing, recoil));
  const mount = rotatePoint(-body.halfLen * 0.32, 0, facing);
  gfxFill(g, 0x1a1712, 0.9);
  gfxCircle(g, mount.x, mount.y, body.halfWidth * 0.32);
  gfxNoFill(g);

  const a = weaponFacing;
  const gunnerTorso = offsetPoint(gunner, {
    x: Math.cos(a + Math.PI) * body.halfWidth * 0.1,
    y: Math.sin(a + Math.PI) * body.halfWidth * 0.1,
  });
  gfxFill(g, lightenColor(tint, 0.14), 0.98);
  drawFreeRotatedRect(g, gunnerTorso.x, gunnerTorso.y, body.halfWidth * 0.5, body.halfWidth * 0.64, a);
  gfxNoFill(g);

  const gunnerHead = {
    x: gunner.x + Math.cos(a) * body.halfWidth * 0.2,
    y: gunner.y + Math.sin(a) * body.halfWidth * 0.2,
  };
  gfxFill(g, lightenColor(tint, 0.24), 0.98);
  gfxCircle(g, gunnerHead.x, gunnerHead.y, body.halfWidth * 0.18);
  gfxNoFill(g);

  const handSpan = body.halfWidth * 0.32;
  const grip = {
    x: gunner.x + Math.cos(a) * body.halfWidth * 0.2,
    y: gunner.y + Math.sin(a) * body.halfWidth * 0.2,
  };
  gfxStrokePaths(g, [
    [[gunner.x - Math.sin(a) * handSpan, gunner.y + Math.cos(a) * handSpan], [grip.x, grip.y]],
    [[gunner.x + Math.sin(a) * handSpan, gunner.y - Math.cos(a) * handSpan], [grip.x, grip.y]],
  ], 2, 0xd8d0b0, 0.86);

  const stock = {
    x: gunner.x + Math.cos(a + Math.PI) * body.halfWidth * 0.34,
    y: gunner.y + Math.sin(a + Math.PI) * body.halfWidth * 0.34,
  };
  const muzzle = {
    x: gunner.x + Math.cos(a) * (body.halfLen * 0.78),
    y: gunner.y + Math.sin(a) * (body.halfLen * 0.78),
  };
  gfxStrokeLine(g, stock.x, stock.y, muzzle.x, muzzle.y, 3, 0x17130f, 0.98);
  gfxFill(g, 0x32291f, 0.98);
  const receiver = {
    x: gunner.x + Math.cos(a) * body.halfWidth * 0.42,
    y: gunner.y + Math.sin(a) * body.halfWidth * 0.42,
  };
  drawFreeRotatedRect(g, receiver.x, receiver.y, body.halfWidth * 0.58, body.halfWidth * 0.3, a);
  gfxNoFill(g);

  const shroud = {
    x: gunner.x + Math.cos(a) * body.halfWidth * 0.9,
    y: gunner.y + Math.sin(a) * body.halfWidth * 0.9,
  };
  gfxFill(g, 0x241d17, 0.98);
  drawFreeRotatedRect(g, shroud.x, shroud.y, body.halfWidth * 0.82, body.halfWidth * 0.18, a);
  gfxNoFill(g);

  const nose = polar(facing, body.halfLen - 2);
  gfxStrokeLine(g, nose.x - Math.cos(facing) * 4, nose.y - Math.sin(facing) * 4,
    nose.x, nose.y, 2, 0xd8d0b0, 0.72);
}

export function drawCommandCar(g, body, tint, facing, motion) {
  const sideAlpha = lerp(0.58, 0.82, motion.activity);
  const noseShoulderX = body.halfLen * 0.2;
  const noseHalfWidth = body.halfWidth * 0.58;

  gfxFill(g, tint);
  gfxPoly(g, rotatedPolygon([
    -body.halfLen, -body.halfWidth * 0.82,
    noseShoulderX, -body.halfWidth * 0.82,
    body.halfLen, -noseHalfWidth,
    body.halfLen, noseHalfWidth,
    noseShoulderX, body.halfWidth * 0.82,
    -body.halfLen, body.halfWidth * 0.82,
  ], facing));
  gfxNoFill(g);

  gfxFill(g, 0x15120f, sideAlpha);
  drawRotatedRect(g, -body.halfLen * 0.08, -body.halfWidth * 0.78, body.halfLen * 1.58, body.halfWidth * 0.18, facing);
  drawRotatedRect(g, -body.halfLen * 0.08, body.halfWidth * 0.78, body.halfLen * 1.58, body.halfWidth * 0.18, facing);
  gfxNoFill(g);

  gfxFill(g, lightenColor(tint, 0.1), 0.98);
  drawRotatedRect(g, -body.halfLen * 0.25, 0, body.halfLen * 0.72, body.halfWidth * 1.18, facing);
  gfxNoFill(g);

  gfxFill(g, 0x211b14, 0.78);
  drawRotatedRect(g, body.halfLen * 0.52, 0, body.halfLen * 0.24, body.halfWidth * 0.78, facing);
  drawRotatedRect(g, -body.halfLen * 0.34, -body.halfWidth * 0.28, body.halfLen * 0.2, body.halfWidth * 0.26, facing);
  drawRotatedRect(g, -body.halfLen * 0.34, body.halfWidth * 0.28, body.halfLen * 0.2, body.halfWidth * 0.26, facing);
  gfxNoFill(g);

  const windshieldA = rotatePoint(body.halfLen * 0.16, -body.halfWidth * 0.48, facing);
  const windshieldB = rotatePoint(body.halfLen * 0.16, body.halfWidth * 0.48, facing);
  gfxStrokeLine(g, windshieldA.x, windshieldA.y, windshieldB.x, windshieldB.y,
    2, 0xd8d0b0, 0.62);

  const nose = polar(facing, body.halfLen - 1.5);
  gfxStrokeLine(g, nose.x - Math.cos(facing) * 3.5, nose.y - Math.sin(facing) * 3.5,
    nose.x, nose.y, 2, 0xd8d0b0, 0.74);
}

export function drawRotatedRectOutline(g, cx, cy, w, h, a, width, color, alpha = 1) {
  const hw = w / 2;
  const hh = h / 2;
  const corners = [
    rotatePoint(cx - hw, cy - hh, a),
    rotatePoint(cx + hw, cy - hh, a),
    rotatePoint(cx + hw, cy + hh, a),
    rotatePoint(cx - hw, cy + hh, a),
  ];
  gfxStrokePaths(g, [[...corners.map(({ x, y }) => [x, y]), [corners[0].x, corners[0].y]]],
    width, color, alpha);
}

export function drawInfantryBase(g, r, tint, facing) {
  // Shared combat-infantry body: same soldier, different oversized weapon.
  gfxStroke(g, 2, 0x1a1712, 0.95);
  gfxFill(g, tint);
  gfxPoly(g, rotatedPolygon([
    r * 0.72, 0,
    r * 0.22, -r * 0.62,
    -r * 0.58, -r * 0.48,
    -r * 0.78, 0,
    -r * 0.58, r * 0.48,
    r * 0.22, r * 0.62,
  ], facing));
  gfxNoFill(g);

  const head = polar(facing, r * 0.72);
  gfxFill(g, lightenColor(tint, 0.16));
  gfxCircle(g, head.x, head.y, r * 0.34);
  gfxNoFill(g);

  const rear = polar(facing + Math.PI, r * 0.68);
  const shoulderL = polar(facing - 1.42, r * 0.48);
  const shoulderR = polar(facing + 1.42, r * 0.48);
  gfxStrokePaths(g, [
    [[rear.x, rear.y], [shoulderL.x, shoulderL.y]],
    [[rear.x, rear.y], [shoulderR.x, shoulderR.y]],
  ], 2, 0x1a1712, 0.5);
}

export function drawInfantryRifle(g, r, facing, recoil) {
  const a = facing - 0.2;
  const kick = recoilVector(a, recoil);
  const stock = offsetPoint(polar(a + Math.PI, r * 0.18), kick);
  const muzzle = offsetPoint(polar(a, r * 1.82), kick);
  const hand = offsetPoint(polar(a, r * 0.55), kick);

  gfxStrokeLine(g, stock.x, stock.y, muzzle.x, muzzle.y, 3, 0x2a2119, 0.96);
  gfxStrokeLine(g,
    hand.x - Math.sin(a) * r * 0.32, hand.y + Math.cos(a) * r * 0.32,
    hand.x + Math.sin(a) * r * 0.32, hand.y - Math.cos(a) * r * 0.32,
    2, 0xd8d0b0, 0.85);
}

export function drawInfantryMachineGun(g, r, facing, weaponFacing, setup, recoil) {
  const deploy = clamp01(setup.prongFactor);
  const carryA = facing + 0.86;
  const aimA = weaponFacing;
  const a = angleLerp(carryA, aimA, smoothstep01(deploy));
  const kick = recoilVector(a, recoil);
  const stockRearDist = lerp(r * 0.76, r * 0.58, deploy);
  const muzzleDist = lerp(r * 1.36, r * 2.46, deploy);
  const stockRear = offsetPoint(polar(a + Math.PI, stockRearDist), kick);
  const muzzle = offsetPoint(polar(a, muzzleDist), kick);

  // MG42-inspired profile: shoulder stock, box receiver, long perforated shroud, no rotary barrels.
  gfxStrokeLine(g, stockRear.x, stockRear.y, muzzle.x, muzzle.y, 3, 0x17130f, 0.98);

  const stockCenterX = lerp(-r * 0.42, -r * 0.28, deploy);
  gfxFill(g, 0x4a3420, 0.96);
  drawRotatedRectOffset(g, stockCenterX, 0, r * 0.62, r * 0.38, a, kick);
  gfxNoFill(g);

  const receiverX = lerp(r * 0.04, r * 0.2, deploy);
  gfxFill(g, 0x32291f, 0.98);
  drawRotatedRectOffset(g, receiverX, 0, r * 0.72, r * 0.48, a, kick);
  gfxNoFill(g);

  gfxFill(g, 0xd8d0b0, 0.82);
  drawRotatedRectOffset(g, receiverX + r * 0.08, -r * 0.2, r * 0.56, r * 0.12, a, kick);
  gfxNoFill(g);

  const shroudX = lerp(r * 0.62, r * 1.08, deploy);
  const shroudW = lerp(r * 0.72, r * 1.22, deploy);
  gfxFill(g, 0x241d17, 0.98);
  drawRotatedRectOffset(g, shroudX, 0, shroudW, r * 0.24, a, kick);
  gfxNoFill(g);

  gfxFill(g, 0xd8d0b0, 0.72);
  const slotCount = deploy > 0.55 ? 4 : 3;
  for (let i = 0; i < slotCount; i += 1) {
    const t = slotCount === 1 ? 0.5 : i / (slotCount - 1);
    drawRotatedRectOffset(
      g,
      shroudX - shroudW * 0.3 + shroudW * 0.6 * t,
      0,
      r * 0.09,
      r * 0.14,
      a,
      kick,
    );
  }
  gfxNoFill(g);

  const muzzleBase = offsetPoint(polar(a, muzzleDist - r * 0.18), kick);
  gfxStrokeLine(g,
    muzzleBase.x - Math.sin(a) * r * 0.22, muzzleBase.y + Math.cos(a) * r * 0.22,
    muzzleBase.x + Math.sin(a) * r * 0.22, muzzleBase.y - Math.cos(a) * r * 0.22,
    2, 0xd8d0b0, 0.78);

  const grip = offsetPoint(polar(a + Math.PI, r * 0.02), kick);
  gfxStrokeLine(g,
    grip.x - Math.sin(a) * r * 0.34, grip.y + Math.cos(a) * r * 0.34,
    grip.x + Math.sin(a) * r * 0.34, grip.y - Math.cos(a) * r * 0.34,
    3, 0xd8d0b0, 0.86);

  if (deploy > 0.02) {
    const bipodRoot = offsetPoint(polar(a, lerp(r * 0.9, r * 1.72, deploy)), kick);
    const legLen = r * lerp(0.38, 1.0, deploy);
    const spread = lerp(0.32, 0.72, deploy);
    const left = {
      x: bipodRoot.x + Math.cos(a + spread) * legLen,
      y: bipodRoot.y + Math.sin(a + spread) * legLen,
    };
    const right = {
      x: bipodRoot.x + Math.cos(a - spread) * legLen,
      y: bipodRoot.y + Math.sin(a - spread) * legLen,
    };
    gfxStrokePaths(g, [
      [[bipodRoot.x, bipodRoot.y], [left.x, left.y]],
      [[bipodRoot.x, bipodRoot.y], [right.x, right.y]],
    ], 3, 0xd8d0b0, 0.9);
  }

  if (setup.barrel || deploy > 0.75) {
    gfxFill(g, 0x241d17, 0.96);
    drawRotatedRectOffset(g, muzzleDist, 0, r * 0.22, r * 0.16, a, kick);
    gfxNoFill(g);
  }
}

export function drawAntiTankGun(g, r, tint, facing, weaponFacing, setup, recoil) {
  const deploy = clamp01(setup.prongFactor);
  const a = angleLerp(facing, weaponFacing, smoothstep01(deploy));
  const barrelKick = recoilVector(a, recoil);
  const carriageKick = recoilVector(a, recoil * 0.12);
  const tireLength = r * 0.68;
  const tireWidth = r * 0.34;
  const wheelY = r * 0.42;
  const axleX = -r * 0.16;
  const trailRear = lerp(-r * 0.45, -r * 1.55, deploy);
  const trailSpread = lerp(r * 0.18, r * 0.72, deploy);
  const trailRootX = -r * 0.14;
  const muzzleX = r * 1.9;
  const breechX = -r * 0.28;

  const axleL = rotatePoint(axleX, -wheelY, a);
  const axleR = rotatePoint(axleX, wheelY, a);
  gfxStrokeLine(g, axleL.x + carriageKick.x, axleL.y + carriageKick.y,
    axleR.x + carriageKick.x, axleR.y + carriageKick.y, 4, 0x1a1712, 0.9);

  const leftWheel = rotatePoint(axleX, -wheelY, a);
  const rightWheel = rotatePoint(axleX, wheelY, a);
  drawGunTire(g, leftWheel.x + carriageKick.x, leftWheel.y + carriageKick.y, tireLength, tireWidth, a);
  drawGunTire(g, rightWheel.x + carriageKick.x, rightWheel.y + carriageKick.y, tireLength, tireWidth, a);

  const shield = rotatePoint(r * 0.12, 0, a);
  gfxFill(g, tint, 0.96);
  drawRotatedRectOffset(g, shield.x, shield.y, r * 0.46, r * 1.18, a, carriageKick);
  gfxNoFill(g);
  gfxFill(g, 0x1a1712, 0.28);
  drawRotatedRectOffset(
    g,
    shield.x + Math.cos(a) * r * 0.1,
    shield.y + Math.sin(a) * r * 0.1,
    r * 0.12,
    r,
    a,
    carriageKick,
  );
  gfxNoFill(g);

  const trailRoot = offsetPoint(rotatePoint(trailRootX, 0, a), carriageKick);
  const trailL = offsetPoint(rotatePoint(trailRear, -trailSpread, a), carriageKick);
  const trailR = offsetPoint(rotatePoint(trailRear, trailSpread, a), carriageKick);
  gfxStrokePaths(g, [
    [[trailRoot.x, trailRoot.y], [trailL.x, trailL.y]],
    [[trailRoot.x, trailRoot.y], [trailR.x, trailR.y]],
  ], 4, 0xd8d0b0, 0.9);
  if (deploy > 0.05) {
    const braceL = offsetPoint(
      rotatePoint(lerp(-r * 0.2, -r * 0.95, deploy), -trailSpread * 0.72, a),
      carriageKick,
    );
    const braceR = offsetPoint(
      rotatePoint(lerp(-r * 0.2, -r * 0.95, deploy), trailSpread * 0.72, a),
      carriageKick,
    );
    gfxStrokePaths(g, [
      [[trailRoot.x, trailRoot.y], [braceL.x, braceL.y]],
      [[trailRoot.x, trailRoot.y], [braceR.x, braceR.y]],
    ], 3, 0x2a2119, 0.96);
  }

  const breech = offsetPoint(rotatePoint(breechX, 0, a), barrelKick);
  const muzzle = offsetPoint(rotatePoint(muzzleX, 0, a), barrelKick);
  gfxStrokeLine(g, breech.x, breech.y, muzzle.x, muzzle.y, r * 0.22, 0x241d17, 0.98);
  gfxStrokeLine(g,
    breech.x + Math.sin(a) * r * 0.07, breech.y - Math.cos(a) * r * 0.07,
    muzzle.x + Math.sin(a) * r * 0.07, muzzle.y - Math.cos(a) * r * 0.07,
    r * 0.07, 0xd8d0b0, 0.58);
  gfxStrokeLine(g, muzzle.x - Math.cos(a) * r * 0.32, muzzle.y - Math.sin(a) * r * 0.32,
    muzzle.x, muzzle.y, r * 0.1, 0xd8d0b0, 0.75);
  gfxFill(g, 0x3d3528, 0.98);
  drawRotatedRectOffset(g, breechX - r * 0.1, 0, r * 0.52, r * 0.42, a, barrelKick);
  gfxNoFill(g);
}

export function drawGunTire(g, cx, cy, length, width, a) {
  gfxStroke(g, 2.4, 0x17130f, 0.98);
  gfxFill(g, 0x26221b, 0.98);
  gfxPoly(g, orientedCapsulePolygon(cx, cy, length, width, a));
  gfxNoFill(g);

  const treadOffset = width * 0.32;
  const treadInset = length * 0.26;
  const sideTreadLength = length - treadInset * 2;
  drawRotatedLine(g, cx, cy, -sideTreadLength / 2, -treadOffset, sideTreadLength / 2, -treadOffset, a,
    1.5, 0xd8d0b0, 0.5);
  drawRotatedLine(g, cx, cy, -sideTreadLength / 2, treadOffset, sideTreadLength / 2, treadOffset, a,
    1.5, 0xd8d0b0, 0.5);

  for (let i = -1; i <= 1; i += 1) {
    const x = i * length * 0.2;
    drawRotatedLine(g, cx, cy, x, -width * 0.42, x, width * 0.42, a,
      1.2, 0x4a4031, 0.9);
  }

  gfxStroke(g, 1.4, 0x17130f, 0.9);
  gfxFill(g, 0xd8d0b0, 0.76);
  gfxCircle(g, cx, cy, width * 0.32);
  gfxNoFill(g);
}

export function orientedCapsulePolygon(cx, cy, length, width, a) {
  const radius = width / 2;
  const halfStraight = Math.max(0, length / 2 - radius);
  const points = [];
  const steps = 8;
  for (let i = 0; i <= steps; i += 1) {
    const t = -Math.PI / 2 + (Math.PI * i) / steps;
    const p = rotatePoint(halfStraight + Math.cos(t) * radius, Math.sin(t) * radius, a);
    points.push(cx + p.x, cy + p.y);
  }
  for (let i = 0; i <= steps; i += 1) {
    const t = Math.PI / 2 + (Math.PI * i) / steps;
    const p = rotatePoint(-halfStraight + Math.cos(t) * radius, Math.sin(t) * radius, a);
    points.push(cx + p.x, cy + p.y);
  }
  return points;
}

export function drawRotatedLine(g, cx, cy, x1, y1, x2, y2, a, width, color, alpha = 1) {
  const p1 = rotatePoint(x1, y1, a);
  const p2 = rotatePoint(x2, y2, a);
  gfxStrokeLine(g, cx + p1.x, cy + p1.y, cx + p2.x, cy + p2.y, width, color, alpha);
}

export function drawFacingWedge(
  g,
  x,
  y,
  radius,
  facing,
  width,
  color,
  fillAlpha,
  lineAlpha,
  innerRadius = 0,
  lineWidth = 1.5,
) {
  const half = width / 2;
  const start = facing - half;
  const end = facing + half;
  const inner = Math.max(0, Math.min(innerRadius || 0, radius));

  if (width >= Math.PI * 2) {
    if (fillAlpha > 0) {
      g.circle(x, y, radius).fill({ color, alpha: fillAlpha });
      if (inner > 0) g.circle(x, y, inner).cut();
    }
    if (lineAlpha > 0) {
      g.circle(x, y, radius).stroke({ width: lineWidth, color, alpha: lineAlpha });
      if (inner > 0) g.circle(x, y, inner).stroke({ width: lineWidth, color, alpha: lineAlpha });
    }
    return;
  }

  const sx = x + Math.cos(start) * radius;
  const sy = y + Math.sin(start) * radius;

  if (inner > 0) {
    const exInner = x + Math.cos(end) * inner;
    const eyInner = y + Math.sin(end) * inner;
    g.moveTo(sx, sy);
    g.arc(x, y, radius, start, end);
    g.lineTo(exInner, eyInner);
    g.arc(x, y, inner, end, start, true);
    g.lineTo(sx, sy);
  } else {
    g.moveTo(x, y);
    g.lineTo(sx, sy);
    g.arc(x, y, radius, start, end);
    g.lineTo(x, y);
  }
  if (fillAlpha > 0) g.fill({ color, alpha: fillAlpha });
  if (lineAlpha > 0) g.stroke({ width: lineWidth, color, alpha: lineAlpha });
}

export function finiteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

export function angleLerp(a, b, t) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * clamp01(t);
}

export function angleDelta(from, to) {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function positiveMod(value, modulus) {
  return ((value % modulus) + modulus) % modulus;
}

export function lightenColor(color, amount) {
  const r = Math.min(255, ((color >> 16) & 0xff) + Math.round(255 * amount));
  const g = Math.min(255, ((color >> 8) & 0xff) + Math.round(255 * amount));
  const b = Math.min(255, (color & 0xff) + Math.round(255 * amount));
  return (r << 16) | (g << 8) | b;
}

/** Normalize a possibly-negative-size rect to positive width/height. */
export function normRect(r) {
  const x = Math.min(r.x, r.x + r.w);
  const y = Math.min(r.y, r.y + r.h);
  return { x, y, w: Math.abs(r.w), h: Math.abs(r.h) };
}

/** Deterministic 0..1 noise for terrain dithering. */
export function hash2(x, y) {
  let n = (x * 374761393 + y * 668265263) | 0;
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

/**
 * Parse a CSS color string ("#rrggbb" or "#rgb") to a 0xRRGGBB int. Already-numeric
 * inputs pass through. Falls back to a neutral grey on anything unexpected.
 */
export function hexToInt(c) {
  if (typeof c === "number") return c;
  if (typeof c !== "string") return 0x9aa0a8;
  let s = c.trim().replace(/^#/, "");
  if (s.length === 3) s = s.split("").map((ch) => ch + ch).join("");
  const n = parseInt(s, 16);
  return Number.isNaN(n) ? 0x9aa0a8 : n;
}
