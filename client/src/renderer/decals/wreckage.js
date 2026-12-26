import { KIND } from "../../protocol.js";
import { mulberry32, normalizeColorNumber, rgba } from "./selection.js";

// Broken parts in two-world-pixel cells. The dark bevel is the underside,
// independent of the contact shadow cast toward screen bottom-right.
const METAL = { s: "#0c0909ad", k: "#171619", d: "#373535", m: "#615e56", h: "#999585", l: "#c1b79d", r: "#865336" };
const TURRET = [
  "....hhhhh....",
  "..hlmmmmmh...",
  ".hmmmhhmmmh..",
  "hppmhkkdmrhh.",
  "hppmhkkdmmhmd",
  "hpmmdddmmrmdk",
  "dmmmrrmmdmdk.",
  ".dpppmddddk..",
  "..ddddkk.k...",
  "...kkk.......",
];
const GUN = [
  "hhmmm....hh.",
  "mhhhhhhhhhmd",
  "dddddddddddk",
  "kk.......kk.",
];
const TRACK = [
  "hhmhmhmhmhmh..",
  "dkdkdkdkdkdmh.",
  "kmkkmkkmkkdkdm",
  "dmddmddmddmkk.",
  ".kkkkkkkkkk...",
];
const WHEEL = [
  ".hmm.",
  "hdkmd",
  "mklkd",
  "ddmdk",
  ".kkk.",
];
const FENDER = ["..lhhhhhhm", "hhmpppmmr.", "dmmmdddk..", "kdkk..k..."];
const RACK = ["lhhhhhhmd", "dkkkkkkk.", "lhhhhhhhm", "dkkkkkkkd", "hhhhhmm..", "ddpdddk.."];
const GIRDER = ["..lhhhhhhhhhhhhm.", "hmmdddddddddddmrr", "ddrrrrrmmmmmmdkk.", "kkkkkkkkkkkkkk..."];
const WALL = [
  "...hhm...hh..",
  "..hrrdhhhrrm.",
  "hhdddmdrdddhm",
  "mrmdrrmddrrmd",
  "ddddddddddddk",
  "kk.kkkkkkkkk.",
];
const ROOF = [
  "....h..hm...",
  ".hmhmdhmdhm.",
  "hmdhmdhmdhmd",
  "hmdhmdhmdhm.",
  "pmdhmdpmdhm.",
  "pddpddpdddk.",
  "d..dk.kkk...",
];
const PIPE = [".hh.hhhhh.hl.", "hmmlmmmmmmhkd", "dddmdrrrrrmkd", ".kkdkkkkkkdk."];

// Cache only geometry, bounded by part count × 32 angles, regardless of
// map size, player colors or deaths. Inverse sample to avoid gaps on diagonals.
const rotations = new Map();
const TURN = 2 * Math.PI;
function rotated(part, angle) {
  let variants = rotations.get(part);
  if (!variants) rotations.set(part, variants = []);
  const index = Math.round(angle * 32 / TURN) & 31;
  if (variants[index]) return variants[index];
  const cos = Math.cos(index * TURN / 32), sin = Math.sin(index * TURN / 32);
  const w = part[0].length, h = part.length;
  const radius = Math.ceil(Math.hypot(w, h) / 2);
  const pixels = {};
  const shadow = [];
  // Skip the covered interior of the shadow. Only the exposed rim and
  // translucent paint need an underlay.
  function sample(x, y) {
    const i = Math.floor(x * cos + y * sin + w / 2);
    const j = Math.floor(y * cos - x * sin + h / 2);
    return part[j]?.[i];
  }
  for (let y = -radius; y <= radius; y++) {
    for (let x = -radius; x <= radius; x++) {
      const tone = sample(x, y);
      if (!tone || tone === ".") continue;
      (pixels[tone] ??= []).push(x, y);
      const below = sample(x + 1, y + 1);
      if (!below || below === "." || below === "p") shadow.push(x + 1, y + 1);
    }
  }
  variants[index] = [["s", shadow], ...Object.entries(pixels)];
  return variants[index];
}

export function stampWreckage(ctx, decal, downsample) {
  const random = mulberry32((decal.seed ?? decal.id ?? 1) ^ 0x5cab);
  const jitter = amount => (2 * random() - 1) * amount;
  const side = random() < 0.5 ? -1 : 1;
  const paint = rgba(normalizeColorNumber(decal.color), 0.65);
  const step = 2 / downsample;
  ctx.globalAlpha = 1;
  function place(part, x, y, angle) {
    const px = Math.round(decal.x / downsample + x * step);
    const py = Math.round(decal.y / downsample + y * step);
    const groups = rotated(part, angle);
    for (const [tone, points] of groups) {
      ctx.fillStyle = tone === "p" ? paint : METAL[tone];
      for (let i = 0; i < points.length; i += 2) {
        ctx.fillRect(px + points[i] * step, py + points[i + 1] * step, step, step);
      }
    }
  }

  const kind = decal.kind;
  if (decal.decalClass === "buildingScorch") {
    const industrial = [KIND.FACTORY, KIND.STEELWORKS, KIND.ENGINEERING_COMPLEX, KIND.PUMP_JACK,
      KIND.STEEL_MINE].includes(kind);
    if (decal.footprintWidth <= 32) {
      place(industrial ? PIPE : GIRDER, 0, 0, random() * TURN);
      return;
    }
    place(industrial ? ROOF : WALL, jitter(3), jitter(3), jitter(0.6));
    if (decal.footprintWidth >= 96) place(GIRDER, jitter(4), jitter(5), random() * TURN);
    const pieces = industrial ? [PIPE, GIRDER, ROOF, PIPE] : [WALL, ROOF, WALL, GIRDER];
    const start = random() * TURN;
    for (let i = 0; i < pieces.length; i++) {
      const angle = start + i * TURN / pieces.length + jitter(0.3);
      const radius = 0.15 + jitter(0.05);
      place(pieces[i], Math.cos(angle) * decal.footprintWidth * radius,
        Math.sin(angle) * decal.footprintHeight * radius, angle + jitter(1));
    }
    return;
  }

  const hull = decal.facing ?? 0;
  const gun = (decal.weaponFacing ?? hull) + jitter(1.5);
  const cos = Math.cos(hull), sin = Math.sin(hull);
  function scatter(part, along, across, angle) {
    place(part, along * cos - across * sin, along * sin + across * cos, angle);
  }
  if (kind === KIND.TANK) {
    scatter(TRACK, jitter(6), side * (8 + jitter(2)), hull + jitter(0.5));
    scatter(random() < 0.5 ? TRACK : WHEEL, jitter(9), -side * 9, hull + jitter(1));
    const x = jitter(4), y = jitter(3);
    if (random() < 0.7) {
      place(GUN, x + 8 * Math.cos(gun), y + 8 * Math.sin(gun), gun + jitter(0.18));
    } else {
      scatter(GUN, side * 11, jitter(6), gun);
    }
    place(TURRET, x, y, gun);
  } else {
    scatter(WHEEL, jitter(6), side * 6, random() * TURN);
    scatter(WHEEL, jitter(7), -side * 6, random() * TURN);
    const cannon = kind === KIND.ARTILLERY || kind === KIND.ANTI_TANK_GUN;
    const body = kind === KIND.ROCKET_LAUNCHER ? RACK : cannon ? GUN : FENDER;
    place(body, jitter(2), jitter(2), cannon ? gun : hull + jitter(0.8));
  }
}
