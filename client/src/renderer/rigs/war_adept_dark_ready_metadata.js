import { STRIP as IDLE } from "./war_adept_black_steel_metadata.js";

const imageVersion = "war-adept-dark-ready-1";
const assetRoot = "/assets/rigs/war-adept-dark-ready-v1/generated/";
const asset = layer => `${assetRoot}${layer}.png?v=${imageVersion}`;

export const STRIP = Object.freeze({
  ...IDLE,
  image: asset("neutral"),
  imageVersion,
  frameWidth: 400,
  frameHeight: 400,
  frameColumns: 4,
  frameCount: 16,
  idleFrame: 0,
  anchorY: 0.75,
  warAdeptReady16: true,
  directional: Object.freeze({ directionCount: 16, firstFacing: -Math.PI / 2 }),
  frameOrigins: Object.freeze([
    [224, 315],
    [224, 315],
    [203, 315],
    [176, 315],
    [169, 315],
    [197, 315],
    [224, 315],
    [224, 288],
    [224, 275],
    [224, 302],
    [224, 315],
    [224, 315],
    [224, 315],
    [224, 315],
    [224, 315],
    [224, 315],
  ]),
  poseGeometry: Object.freeze({ frameBounds: Object.freeze([
    { x: 185, y: 55, width: 106, height: 294 },
    { x: 199, y: 87, width: 149, height: 263 },
    { x: 181, y: 139, width: 212, height: 221 },
    { x: 130, y: 181, width: 262, height: 177 },
    { x: 107, y: 184, width: 285, height: 173 },
    { x: 125, y: 194, width: 268, height: 155 },
    { x: 143, y: 199, width: 219, height: 192 },
    { x: 144, y: 173, width: 135, height: 219 },
    { x: 164, y: 142, width: 89, height: 251 },
    { x: 102, y: 159, width: 143, height: 233 },
    { x: 40, y: 177, width: 212, height: 184 },
    { x: 10, y: 177, width: 248, height: 175 },
    { x: 9, y: 169, width: 272, height: 176 },
    { x: 41, y: 152, width: 256, height: 179 },
    { x: 85, y: 92, width: 217, height: 237 },
    { x: 180, y: 66, width: 120, height: 271 },
  ]) }),
  // Match the stationary strip's minimap anchor in the 400px ready cells.
  minimapReferenceOrigin: Object.freeze([200, 270]),
  teamPaint: Object.freeze({ baseImage: asset("fixed"), paintImage: asset("paint") }),
});
