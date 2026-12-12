import { STRIP as EXISTING_RUN } from "./war_adept_black_steel_run_metadata.js";

const imageVersion = "war-adept-intermediate-run-3";
const assetRoot = "/assets/rigs/war-adept-black-steel-run-v1/generated/";
const cycle = start => Object.freeze({ ...EXISTING_RUN.directional.runCycles[2], start });

const FRAME_ORIGINS = [
  [176, 295], [176, 303], [176, 298], [176, 297],
  [176, 294], [176, 296], [176, 304], [176, 309],
  [172, 267], [169, 267], [165, 267], [176, 267],
  [176, 267], [169, 267], [169, 267], [170, 267],
  [197, 267], [180, 267], [176, 267], [176, 267],
  [176, 267], [176, 267], [180, 267], [176, 267],
  [210, 267], [213, 267], [209, 267], [205, 267],
  [201, 267], [204, 267], [213, 267], [215, 267],
  [224, 267], [224, 267], [224, 267], [224, 267],
  [224, 267], [224, 267], [224, 267], [224, 267],
  [224, 267], [227, 267], [229, 267], [224, 267],
  [224, 267], [224, 267], [232, 267], [224, 271],
  [216, 302], [224, 292], [223, 314], [218, 314],
  [212, 315], [222, 315], [224, 297], [219, 315],
  [184, 294], [192, 315], [196, 303], [198, 306],
  [189, 314], [192, 315], [195, 315], [187, 315],
];

function page(index) {
  const version = `${index === 3 ? "war-adept-intermediate-run-2" : imageVersion}-${index}`;
  const asset = layer =>
    `${assetRoot}intermediate-${index}-${layer}.png?v=${version}`;
  return Object.freeze({
    ...EXISTING_RUN,
    image: asset("neutral"),
    imageVersion: version,
    directional: Object.freeze({
      directionCount: 16,
      firstFacing: -Math.PI / 2,
      runCycles: Object.freeze({ [index * 4 + 1]: cycle(0), [index * 4 + 3]: cycle(8) }),
    }),
    frameOrigins: Object.freeze(FRAME_ORIGINS.slice(index * 16, (index + 1) * 16)),
    minimapReferenceOrigin: EXISTING_RUN.frameOrigins[0],
    teamPaint: Object.freeze({ baseImage: asset("fixed"), paintImage: asset("paint") }),
  });
}

export const PAGES = Object.freeze(Array.from({ length: 4 }, (_, index) => page(index)));
