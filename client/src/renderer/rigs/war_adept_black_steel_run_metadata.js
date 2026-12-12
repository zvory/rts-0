import { KIND } from "../../protocol.js";

const imageVersion = "war-adept-black-steel-run-2";

export const STRIP = Object.freeze({
  enabled: true,
  unit: KIND.WAR_ADEPT,
  image: `/assets/rigs/war-adept-black-steel-run-v1/generated/neutral.png?v=${imageVersion}`,
  imageVersion,
  frameWidth: 400,
  frameHeight: 400,
  frameColumns: 4,
  frameCount: 16,
  worldScale: .32,
  anchorX: .5,
  anchorY: .75,
  uprightBillboard: true,
  directional: Object.freeze({
    directionCount: 8,
    firstFacing: -Math.PI / 2,
    runStart: 0,
    runFrames: 1,
    runCycles: Object.freeze({ 2: Object.freeze({ start: 8, count: 8, frameMs: 866.667 / 8 }) }),
  }),
  frameOrigins: Object.freeze([
    [200, 324], [173, 280], [172, 280], [200, 290],
    [200, 280], [220, 280], [208, 280], [200, 312],
    [172, 278], [172, 278], [172, 278], [172, 278],
    [172, 278], [172, 278], [172, 278], [172, 278],
  ]),
  teamPaint: Object.freeze({
    baseImage: `/assets/rigs/war-adept-black-steel-run-v1/generated/fixed.png?v=${imageVersion}`,
    paintImage: `/assets/rigs/war-adept-black-steel-run-v1/generated/paint.png?v=${imageVersion}`,
  }),
});
