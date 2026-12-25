import { KIND } from "../protocol.js";
import { createWorkerSafeCanvas } from "./raster_primitives.js";

// Coordinates relative to each icon center, before the world transform.
// All marks share a single atlas.
const SIZE = 24;
const ICON_SCALE = 0.8;
const ICON_Y_SCALE = ICON_SCALE * 1.16;
const BAR_CENTER_Y = 2;
const BAR_OUTLINE_HALF_HEIGHT = 3;
const DENSITY = 8;
const CELL = SIZE * DENSITY;
const COLUMNS = 8;
const roles = new Map([
  [KIND.RIFLEMAN, "M-5.8 3.1L-3.5 5.5 -2 2.7 0 1.3 1 2.3 2 1.3 1 .3 3 -1.8 2.8 -2 5.8 -4.7 4.8 -5.7 2 -3 1.6 -3.3 -2 .1 -3.3 1Z"],
  [KIND.MACHINE_GUNNER, "M-6 -2.6L-4.5 -5 -1.5 -3 -.6 -3.7 3 -.5 2.6 .1 6 2.6 5.3 3.8 3 2.3 4.3 5 3 5 1.9 2 .8 5 -.6 5 .8 1 -1 .2 -1 2.5 -3.8 2.5 -3.8 -.7 -2.8 -.7Z"],
  [KIND.PANZERFAUST, "M-6 -1H-.5L1.4 -3.5H3.6L6.4 -.5V.5L3.6 3.5H1.4L-.5 1H-6Z M-3 -1V-3.3H-1.8V-1Z"],
  [KIND.TANK, "M-6 1H5.6L4.2 4.5H-4.5Z M-5 .1L-4 -3.6H.8L1.6 -2.5H6.5V-1H1.6V.1Z"],
  [KIND.MORTAR_TEAM, "M-1.8 -8.4L.6 -2.8 4.5 -6.4 2.7 -1.8 7.8 -2.5 3 .5 6.3 2.2 2.6 2.3 3.5 7.4 .2 3 -2.6 5.6 -2.1 2.6 -7.8 4.2 -3.1 .5 -6.1 -1.1 -2.6 -1.6 -5 -6 -1.6 -3Z"],
  [KIND.ANTI_TANK_GUN, "M-2.7 4V-.3L-1.4 -1.6V-2.4H1.4V-1.6L2.7 -.3V4Z M-1.3 -3.3Q-1.1 -5.2 0 -6.7Q1.1 -5.2 1.3 -3.3Z M-3.2 4.9H3.2V6.2H-3.2Z"],
  [KIND.ROCKET_LAUNCHER, [-4, 0, 4].map(y => `M-6 ${y - 1.6}l2.4 .6h6.8v-.7l3.4 1.7 -3.4 1.7v-.7h-6.8l-2.4 .6Z`).join(" ")],
  [KIND.SCOUT_CAR, "M5.2 0A5.2 5.2 0 1 1 -5.2 0A5.2 5.2 0 1 1 5.2 0 M2.7 0A2.7 2.7 0 1 0 -2.7 0A2.7 2.7 0 1 0 2.7 0 M1 0A1 1 0 1 1 -1 0A1 1 0 1 1 1 0"],
  [KIND.COMMAND_CAR, "M-6 -2L0 -4.8 6 -2 4 1 -4 1Z M-4 2H4L2.2 4H-2.2Z"],
  [KIND.WARRIOR, "M-6.6 5.7L-3.65 2.75L-5.25 1.15L-4.45 .35L-2.75 2.05Q2.3 -1.55 6.5 -6.9Q4.2 -2.2 -1.85 2.95L-.15 4.65L-.95 5.45L-2.65 3.75L-5.6 6.7Z"],
  [KIND.BOW_NOVICE, "M-7.5 -2.4Q-2.02 -5.83 1.94 -2.86L2.51 -3.43L1.17 -4.77L6.12 -6.12L4.77 -1.17L3.43 -2.51L2.86 -1.94Q5.83 2.02 2.4 7.5L-4.28 5.2L-5.55 6.47L-5.41 5.41L-6.47 5.55L-5.2 4.28Z M-4.45 3.54L0.74 -1.66Q-1.94 -3.64 -6.12 -1.66Z M-3.54 4.45L1.66 6.12Q3.64 1.94 1.66 -0.74Z"],
  [KIND.WAR_ADEPT, "M-6.5 .1L-4.8 -1H4.8L6.5 .1 5.1 1.1H-5.1Z M-4.9 1.7L-6.8 4.6 -2.5 5.7 -2.5 1.7Z M4.9 1.7L6.8 4.6 2.5 5.7 2.5 1.7Z M-4.5 -1Q0 -6 4.5 -1Z M-6.4 -6.8Q0 .2 6.4 -6.8Q4.4 -.7 0 -.9Q-4.4 -.7 -6.4 -6.8Z"],
  [KIND.MAGIC_ADEPT, "M-1.7 -6.06C-0.32 -1.18 -0.32 -1.4 3.6 0.3C-0.32 1.68 -0.32 1.89 -1.7 6.66C-3.08 1.78 -3.08 1.78 -7 0.3C-3.08 -1.18 -3.08 -1.18 -1.7 -6.06Z M3.9 -6.74C4.54 -4.49 4.54 -4.58 6.35 -3.8C4.54 -3.16 4.54 -3.06 3.9 -0.86C3.26 -3.11 3.26 -3.11 1.45 -3.8C3.26 -4.49 3.26 -4.49 3.9 -6.74Z M4.1 1.16C4.54 2.72 4.54 2.66 5.8 3.2C4.54 3.64 4.54 3.71 4.1 5.24C3.66 3.68 3.66 3.68 2.4 3.2C3.66 2.72 3.66 2.72 4.1 1.16Z"],
  [KIND.WIND_ADEPT, "M-6.7 0C-6.4 -6.2 .9 -8.3 5.1 -4.3C8.4 -.6 6.3 5 2.7 6.4C5.4 2.8 5.1 -.9 2.4 -2.7C-1 -5.1 -4.8 -2.5 -4.4 .1C-4.1 3.7 .8 4.2 1.2 1.6C1.4 0 -.9 -.2 -1 1.2Q-3 .2 -1.4 -1.5Q2.7 -3.1 3.4 1.2C3.7 8.1 -7.4 8.1 -6.7 0Z"],
  ["serf", "M-6.7 5.2L-4.6 7 -1.3 3.8C6.7 4 9.4 -5.9 -.7 -6.7C5.1 -4.2 2.9 3.6 -3.4 .4L-4.8 1.7 -3.4 2.6Z"],
  [KIND.WORKER, "M-4.56 2.79L-0.25 -1.52C-1.52 -4.42 1.34 -7.99 4.84 -7.18L2.37 -4.7L2.93 -2.93L4.7 -2.37L7.18 -4.84C7.99 -1.34 4.42 1.52 1.52 0.25L-2.79 4.56C-2.55 6.93 -5.09 7.64 -6.36 6.36C-7.64 5.09 -6.93 2.55 -4.56 2.79Z M-5.48 4.35Q-4.91 3.78 -4.35 4.35Q-3.78 4.91 -4.35 5.48Q-4.91 6.05 -5.48 5.48Q-6.05 4.91 -5.48 4.35Z"],
]);

// Find the leftmost opaque column that covers the bar border from top to bottom.
function roleEdge(pixels, stride, x, y) {
  const halfHeight = BAR_OUTLINE_HALF_HEIGHT * DENSITY / ICON_Y_SCALE;
  const top = Math.floor(CELL / 2 - halfHeight);
  const bottom = Math.ceil(CELL / 2 + halfHeight);
  const alpha = (column, row) => pixels[((y + row) * stride + x + column) * 4 + 3];
  let silhouetteLeft = CELL;
  let edge = null;
  for (let column = 0; column < CELL - 1 && edge === null; column++) {
    for (let row = 0; row < CELL && column < silhouetteLeft; row++) {
      if (alpha(column, row) !== 0) silhouetteLeft = column;
    }
    let coversBorder = true;
    for (let row = top; row < bottom && coversBorder; row++) {
      coversBorder = alpha(column, row) >= 250 && alpha(column + 1, row) >= 250;
    }
    if (coversBorder) edge = column + 1;
  }
  return { edge: (edge ?? CELL / 2) * ICON_SCALE / DENSITY,
    silhouetteLeft: silhouetteLeft * ICON_SCALE / DENSITY };
}

export class HealthIcons {
  constructor(P) {
    this.pixi = P;
    this.views = new Map();
    const canvas = createWorkerSafeCanvas(CELL * COLUMNS, CELL * Math.ceil(roles.size / COLUMNS));
    const ctx = canvas.getContext("2d");
    ctx.lineJoin = "round";
    for (const [kind, outline] of roles) {
      const x = this.views.size % COLUMNS * CELL;
      const y = Math.floor(this.views.size / COLUMNS) * CELL;
      ctx.setTransform(DENSITY, 0, 0, DENSITY, x + CELL / 2, y + CELL / 2);
      if (kind === KIND.PANZERFAUST) ctx.rotate(-39 * Math.PI / 180);
      const path = new Path2D(outline);
      // The dark edge keeps the tinted silhouette readable against its own bar fill.
      ctx.strokeStyle = "black";
      // The diagonal sword needs a wider outline where it meets the bar.
      ctx.lineWidth = kind === KIND.WARRIOR ? 4.5 : 2.2;
      ctx.stroke(path);
      ctx.fillStyle = ctx.strokeStyle = "white";
      ctx.lineWidth = 1.2;
      ctx.stroke(path);
      ctx.fill(path, "evenodd");
      if (kind === KIND.COMMAND_CAR) {
        ctx.beginPath();
        ctx.arc(0, -1.3, 1, 0, Math.PI * 2);
        ctx.fillStyle = "black";
        ctx.fill();
        ctx.fillStyle = "white";
      }
      this.views.set(kind, { x, y });
    }
    this.atlas = P.Texture.from(canvas);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    for (const view of this.views.values()) {
      Object.assign(view, roleEdge(data, canvas.width, view.x, view.y));
      view.texture = new P.Texture({
        source: this.atlas.source, frame: new P.Rectangle(view.x, view.y, CELL, CELL),
      });
    }
  }

  draw(slot, entity, halfWidth, cells, fraction, color, show, factionId) {
    let kind = entity.kind;
    if (kind === KIND.PANZERFAUST && entity.panzerfaustLoaded === false) kind = KIND.RIFLEMAN;
    if (kind === KIND.WORKER && factionId === "cultivators") kind = "serf";
    const view = show && this.views.get(kind);
    if (!view) {
      if (slot.roleIcon) slot.roleIcon.visible = false;
      return;
    }
    const P = this.pixi;
    if (!slot.roleIcon) {
      const icon = slot.roleIcon = new P.Container();
      icon.empty = new P.Sprite(view.texture);
      const clip = new P.Texture({
        source: this.atlas.source, frame: new P.Rectangle(view.x, view.y, CELL, CELL), dynamic: true,
      });
      icon.fill = new P.Sprite(clip);
      icon.once("destroyed", () => clip.destroy(false));
      icon.empty.tint = 0x202020;
      icon.addChild(icon.empty, icon.fill);
      slot.addChild(icon);
    }
    const icon = slot.roleIcon;
    // The outer border is one pixel left of the health fill.
    const left = -1 - view.edge;
    const fillEdge = 2 * halfWidth * fraction;
    const overhang = Math.min(0, left + view.silhouetteLeft);
    // Drain the overhang along with the last cell. Earlier dividers keep their fill edge.
    const iconFillEdge = fillEdge + overhang * Math.max(0, 1 - fraction * cells);
    const width = Math.min(CELL, (iconFillEdge - left) * DENSITY / ICON_SCALE);
    icon.fill.visible = fraction > 0 && width > 0;
    const clip = icon.fill.texture;
    if (icon.fill.visible && (clip.frame.x !== view.x || clip.frame.y !== view.y || clip.frame.width !== width)) {
      clip.frame.x = view.x;
      clip.frame.y = view.y;
      clip.frame.width = width;
      clip.update();
    }
    icon.empty.texture = view.texture;
    icon.empty.visible = width < CELL;
    icon.fill.tint = color;
    icon.visible = slot.renderable = true;
    icon.scale.set(ICON_SCALE / DENSITY, ICON_Y_SCALE / DENSITY);
    icon.position.set(-halfWidth + left, BAR_CENTER_Y - SIZE / 2 * ICON_Y_SCALE);
  }

  destroy() {
    for (const view of this.views.values()) view.texture.destroy(false);
    this.atlas.destroy(true);
  }
}
