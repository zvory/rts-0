import { KIND } from "../../protocol.js";

export const STRIP = Object.freeze({
  enabled: true,
  unit: KIND.WAR_ADEPT,
  image: "/assets/rigs/war-adept-black-steel-thrust-v1/generated/neutral.png",
  imageVersion: "war-adept-black-steel-thrust-1",
  frameWidth: 448,
  frameHeight: 448,
  frameColumns: 4,
  frameCount: 12,
  worldScale: .32 * 1.25,
  anchorX: .5,
  anchorY: .75,
  uprightBillboard: true,
  warAdeptThrust: true,
  thrustBearings: Object.freeze([0, 4, 8, 12]),
  firingFrames: Object.freeze([0, 4, 8]),
  firingWeaponKinds: Object.freeze(["warrior_sword"]),
  firingFrameHoldPhase: 400 / 720,
  frameOrigins: Object.freeze([
    [221, 342], [137, 298.4], [217.2, 287], [272, 304.6],
    [215, 342], [118, 295.4], [218.2, 292], [294, 319.6],
    [224, 341], [148, 299.4], [220.2, 287], [273, 311.6],
  ]),
  teamPaint: Object.freeze({
    baseImage: "/assets/rigs/war-adept-black-steel-thrust-v1/generated/fixed.png",
    paintImage: "/assets/rigs/war-adept-black-steel-thrust-v1/generated/paint.png",
  }),
});
