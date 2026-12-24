import { KIND } from "../protocol.js";
import { createWorkerSafeCanvas } from "./raster_primitives.js";

// Coordinates relative to each icon center, in CSS pixels at 1× zoom.
// The offset locates that center just left of the first cell, with the
// silhouette extending onto the fill. All nine marks share a single atlas.
const SIZE = 24;
const DENSITY = 8;
const CELL = SIZE * DENSITY;
const roles = new Map([
  [KIND.RIFLEMAN, { offset: 2.9, path: "M-5.8 3.1L-3.5 5.5 -2 2.7 0 1.3 1 2.3 2 1.3 1 .3 3 -1.8 2.8 -2 5.8 -4.7 4.8 -5.7 2 -3 1.6 -3.3 -2 .1 -3.3 1Z" }],
  [KIND.MACHINE_GUNNER, { offset: 3.3, path: "M-6 -2.6L-4.5 -5 -1.5 -3 -.6 -3.7 3 -.5 2.6 .1 6 2.6 5.3 3.8 3 2.3 4.3 5 3 5 1.9 2 .8 5 -.6 5 .8 1 -1 .2 -1 2.5 -3.8 2.5 -3.8 -.7 -2.8 -.7Z" }],
  [KIND.PANZERFAUST, { offset: 2.7, path: "M-6 -1H-.5L1.4 -3.5H3.6L6.4 -.5V.5L3.6 3.5H1.4L-.5 1H-6Z M-3 -1V-3.3H-1.8V-1Z" }],
  [KIND.TANK, { offset: 4, path: "M-6 1H5.6L4.2 4.5H-4.5Z M-5 .1L-4 -3.6H.8L1.6 -2.5H6.5V-1H1.6V.1Z" }],
  [KIND.MORTAR_TEAM, { offset: 4, path: "M-1.8 -8.4L.6 -2.8 4.5 -6.4 2.7 -1.8 7.8 -2.5 3 .5 6.3 2.2 2.6 2.3 3.5 7.4 .2 3 -2.6 5.6 -2.1 2.6 -7.8 4.2 -3.1 .5 -6.1 -1.1 -2.6 -1.6 -5 -6 -1.6 -3Z" }],
  [KIND.ANTI_TANK_GUN, { offset: 1.7, path: "M-2.7 4V-.3L-1.4 -1.6V-2.4H1.4V-1.6L2.7 -.3V4Z M-1.3 -3.3Q-1.1 -5.2 0 -6.7Q1.1 -5.2 1.3 -3.3Z M-3.2 4.9H3.2V6.2H-3.2Z" }],
  [KIND.ROCKET_LAUNCHER, { offset: 4.5, path: [-4, 0, 4].map(y => `M-6 ${y - 1.6}l2.4 .6h6.8v-.7l3.4 1.7 -3.4 1.7v-.7h-6.8l-2.4 .6Z`).join(" ") }],
  [KIND.SCOUT_CAR, { offset: 4, path: "M5.2 0A5.2 5.2 0 1 1 -5.2 0A5.2 5.2 0 1 1 5.2 0 M2.7 0A2.7 2.7 0 1 0 -2.7 0A2.7 2.7 0 1 0 2.7 0 M1 0A1 1 0 1 1 -1 0A1 1 0 1 1 1 0" }],
  [KIND.COMMAND_CAR, { offset: 3.8, path: "M-6 -2L0 -4.8 6 -2 4 1 -4 1Z M-4 2H4L2.2 4H-2.2Z" }],
]);

// Only the last segment stretches across the icon. Earlier HP losses
// must continue to line up with the existing 15-HP divider positions.
export function roleFillEnd(width, cells, fraction, iconExtent) {
  if (fraction * cells >= 1) return width * fraction;
  return (width / cells + iconExtent) * (fraction * cells) - iconExtent;
}

export class HealthIcons {
  constructor(P) {
    this.pixi = P;
    this.views = new Map();
    const canvas = createWorkerSafeCanvas(CELL * roles.size, CELL);
    const ctx = canvas.getContext("2d");
    ctx.lineJoin = "round";
    ctx.lineWidth = 2.2;
    ctx.fillStyle = "white";
    for (const [kind, role] of roles) {
      const x = this.views.size * CELL;
      ctx.setTransform(DENSITY, 0, 0, DENSITY, x + CELL / 2, CELL / 2);
      if (kind === KIND.PANZERFAUST) ctx.rotate(-39 * Math.PI / 180);
      const path = new Path2D(role.path);
      ctx.stroke(path);
      ctx.fill(path, "evenodd");
      if (kind === KIND.COMMAND_CAR) {
        ctx.beginPath();
        ctx.arc(0, -1.3, 1, 0, Math.PI * 2);
        ctx.fillStyle = "black";
        ctx.fill();
        ctx.fillStyle = "white";
      }
      this.views.set(kind, { x, offset: role.offset });
    }
    this.atlas = P.Texture.from(canvas);
    for (const view of this.views.values()) {
      view.texture = new P.Texture({
        source: this.atlas.source, frame: new P.Rectangle(view.x, 0, CELL, CELL),
      });
    }
  }

  draw(slot, kind, zoom, halfWidth, cells, fraction, color, show) {
    const view = show && this.views.get(kind);
    if (!view) {
      if (slot.roleIcon) slot.roleIcon.visible = false;
      return fraction;
    }
    const P = this.pixi;
    if (!slot.roleIcon) {
      const icon = slot.roleIcon = new P.Container();
      icon.empty = new P.Sprite(view.texture);
      const clip = new P.Texture({
        source: this.atlas.source, frame: new P.Rectangle(view.x, 0, CELL, CELL), dynamic: true,
      });
      icon.fill = new P.Sprite(clip);
      icon.once("destroyed", () => clip.destroy(false));
      icon.empty.tint = 0x202020;
      icon.addChild(icon.empty, icon.fill);
      slot.addChild(icon);
    }
    const icon = slot.roleIcon;
    const scale = 0.8 * Math.max(1, Math.min(1.6, Math.sqrt(zoom))) / zoom;
    const end = roleFillEnd(halfWidth * 2, cells, fraction, (view.offset + 5.8) * scale);
    const width = Math.min(CELL, (SIZE / 2 + view.offset + end / scale) * DENSITY);
    const clip = icon.fill.texture;
    if (clip.frame.x !== view.x || clip.frame.width !== width) {
      clip.frame.x = view.x;
      clip.frame.width = width;
      clip.update();
    }
    icon.empty.texture = view.texture;
    icon.empty.visible = width < CELL;
    icon.fill.tint = color;
    icon.visible = slot.renderable = true;
    icon.scale.set(scale / DENSITY, scale * 1.16 / DENSITY);
    icon.position.set(-halfWidth - (view.offset + SIZE / 2) * scale, 2 - SIZE / 2 * scale * 1.16);
    return Math.max(0, end) / (2 * halfWidth);
  }

  destroy() {
    for (const view of this.views.values()) view.texture.destroy(false);
    this.atlas.destroy(true);
  }
}
