import { STRIP as EXISTING_RUN } from "./war_adept_black_steel_run_metadata.js";

const assetRoot = "/assets/rigs/war-adept-black-steel-run-v1/generated/";
const headingsByPage = [[0, 2], [6], [8, 10], [12, 14]];
const originsByHeading = {
  0: [
    [193, 305], [199, 316], [201, 304], [197, 310],
    [198, 315], [200, 300], [203, 316], [192, 307],
  ],
  2: [
    [176, 283], [176, 278], [176, 267], [176, 271],
    [176, 274], [176, 280], [176, 277], [176, 289],
  ],
  6: [
    [205, 267], [201, 267], [192, 267], [190, 267],
    [184, 267], [192, 267], [197, 267], [192, 267],
  ],
  8: [
    [210, 267], [205, 267], [198, 267], [197, 267],
    [204, 267], [201, 267], [205, 267], [209, 267],
  ],
  10: [
    [224, 267], [224, 267], [224, 267], [224, 267],
    [224, 267], [224, 267], [224, 267], [224, 267],
  ],
  12: [
    [253, 280], [252, 280], [247, 276], [250, 282],
    [241, 271], [236, 267], [258, 268], [253, 287],
  ],
  14: [
    [176, 305], [187, 315], [193, 312], [202, 315],
    [193, 311], [199, 313], [197, 315], [191, 313],
  ],
};

export const PAGES = Object.freeze(headingsByPage.map((headings, index) => {
  const imageVersion = `war-adept-standard-run-2-${index}`;
  const asset = layer => `${assetRoot}standard-${index}-${layer}.png?v=${imageVersion}`;
  const eastCycle = EXISTING_RUN.directional.runCycles[2];
  const frameOrigins = Object.freeze(headings.flatMap(heading => originsByHeading[heading]));
  return Object.freeze({
    ...EXISTING_RUN,
    image: asset("neutral"),
    imageVersion,
    frameCount: frameOrigins.length,
    frameOrigins,
    directional: Object.freeze({
      directionCount: 16,
      firstFacing: -Math.PI / 2,
      runCycles: Object.freeze(Object.fromEntries(headings.map((heading, slot) =>
        [heading, Object.freeze({ ...eastCycle, start: slot * eastCycle.count })]))),
    }),
    minimapReferenceOrigin: EXISTING_RUN.frameOrigins[0],
    teamPaint: Object.freeze({ baseImage: asset("fixed"), paintImage: asset("paint") }),
  });
}));
