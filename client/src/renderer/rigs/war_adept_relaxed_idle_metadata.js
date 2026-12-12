import { STRIP as BASE } from "./war_adept_black_steel_metadata.js";

const imageVersion = "war-adept-relaxed-idle-1";
const assetRoot = "/assets/rigs/war-adept-relaxed-idle-v1/generated/";
const asset = layer => `${assetRoot}${layer}.png?v=${imageVersion}`;
const frameOrigins = Object.freeze([
  [224, 315], [224, 315], [200, 317], [224, 315],
  [224, 315], [224, 315], [224, 315], [224, 315],
  [224, 315], [224, 315], [224, 315], [224, 315],
  [224, 315], [224, 315], [224, 315], [224, 315],
]);
const frameBounds = Object.freeze([
  { x: 167, y: 65, width: 124, height: 269 },
  { x: 176, y: 81, width: 120, height: 267 },
  { x: 144, y: 72, width: 117, height: 238 },
  { x: 191, y: 122, width: 97, height: 235 },
  { x: 192, y: 130, width: 79, height: 228 },
  { x: 180, y: 121, width: 92, height: 254 },
  { x: 176, y: 123, width: 109, height: 252 },
  { x: 164, y: 116, width: 116, height: 232 },
  { x: 159, y: 99, width: 119, height: 236 },
  { x: 147, y: 88, width: 126, height: 264 },
  { x: 153, y: 88, width: 116, height: 279 },
  { x: 161, y: 79, width: 96, height: 288 },
  { x: 177, y: 76, width: 73, height: 279 },
  { x: 166, y: 56, width: 102, height: 286 },
  { x: 162, y: 48, width: 114, height: 278 },
  { x: 167, y: 55, width: 117, height: 274 },
]);

export const STRIP = Object.freeze({
  ...BASE,
  image: asset("neutral"),
  imageVersion,
  frameWidth: 400,
  frameHeight: 400,
  idleFrame: 4,
  directional: Object.freeze({ directionCount: 16, firstFacing: -Math.PI / 2 }),
  frameOrigins,
  // Keep the minimap anchor shared with the combat-ready page.
  minimapReferenceOrigin: Object.freeze([200, 317]),
  minimapVisibleSize: Math.max(BASE.iconVisibleBounds.w, BASE.iconVisibleBounds.h),
  poseGeometry: Object.freeze({ frameBounds }),
  iconVisibleBounds: Object.freeze({
    x: frameBounds[4].x, y: frameBounds[4].y,
    w: frameBounds[4].width, h: frameBounds[4].height,
  }),
  teamPaint: Object.freeze({ baseImage: asset("fixed"), paintImage: asset("paint") }),
});
