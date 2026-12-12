import { STRIP as PREVIOUS } from "./war_adept_eight_metadata.js";

export const CARDINAL_FRAME_ORIGINS = Object.freeze([
  [160, 277], [160, 277], [160, 277], [160, 277],
  [160, 297], [82, 297], [160, 236], [217, 297],
]);

const cardinalBounds = Object.freeze([
  { x: 99, y: 19, width: 113, height: 274 },
  { x: 119, y: 58, width: 84, height: 241 },
  { x: 96, y: 95, width: 119, height: 204 },
  { x: 133, y: 22, width: 89, height: 275 },
  { x: 108, y: 30, width: 103, height: 277 },
  { x: 5, y: 136, width: 276, height: 171 },
  { x: 118, y: 64, width: 93, height: 216 },
  { x: 37, y: 129, width: 276, height: 176 },
]);

export const STRIP = Object.freeze({
  ...PREVIOUS,
  image: "/assets/rigs/war-adept-black-steel-v1/generated/neutral.png",
  imageVersion: "war-adept-black-steel-1",
  iconVisibleBounds: Object.freeze({
    x: cardinalBounds[2].x,
    y: cardinalBounds[2].y,
    w: cardinalBounds[2].width,
    h: cardinalBounds[2].height,
  }),
  frameOrigins: Object.freeze(PREVIOUS.frameOrigins.map((origin, i) =>
    i % 2 ? origin : CARDINAL_FRAME_ORIGINS[i / 2])),
  poseGeometry: Object.freeze({ frameBounds: Object.freeze(
    PREVIOUS.poseGeometry.frameBounds.map((bounds, i) => i % 2 ? bounds : cardinalBounds[i / 2]),
  ) }),
  teamPaint: Object.freeze({ baseImage: "/assets/rigs/war-adept-black-steel-v1/generated/fixed.png", paintImage: "/assets/rigs/war-adept-black-steel-v1/generated/paint.png" }),
});
