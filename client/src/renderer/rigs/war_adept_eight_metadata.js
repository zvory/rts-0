import { STRIP as CARDINAL } from "./war_adept_cardinal_metadata.js";

export const DIAGONAL_FRAME_ORIGINS = Object.freeze([
  [160, 268], [160, 268], [160, 268], [160, 268],
  [112, 300], [150, 260], [195, 300], [175, 300],
]);

const diagonalBounds = Object.freeze([
  { x: 102, y: 31, width: 121, height: 240 },
  { x: 97, y: 80, width: 128, height: 225 },
  { x: 92, y: 13, width: 129, height: 258 },
  { x: 96, y: 13, width: 125, height: 258 },
  { x: 65, y: 64, width: 214, height: 237 },
  { x: 67, y: 99, width: 225, height: 209 },
  { x: 33, y: 99, width: 216, height: 205 },
  { x: 41, y: 66, width: 221, height: 238 },
]);

export const STRIP = Object.freeze({
  ...CARDINAL,
  image: "/assets/rigs/war-adept-eight-v1/generated/neutral.png",
  imageVersion: "war-adept-eight-1",
  frameCount: 16,
  idleFrame: 4,
  directional: Object.freeze({ directionCount: 8, firstFacing: -Math.PI / 2, readyStart: 8 }),
  frameOrigins: Object.freeze(CARDINAL.frameOrigins.flatMap((origin, i) => [origin, DIAGONAL_FRAME_ORIGINS[i]])),
  poseGeometry: Object.freeze({ frameBounds: Object.freeze(
    CARDINAL.poseGeometry.frameBounds.flatMap((bounds, i) => [bounds, diagonalBounds[i]]),
  ) }),
  teamPaint: Object.freeze({ baseImage: "/assets/rigs/war-adept-eight-v1/generated/fixed.png", paintImage: "/assets/rigs/war-adept-eight-v1/generated/paint.png" }),
});
