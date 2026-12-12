import { STRIP as CARDINAL_THRUST } from "./war_adept_black_steel_thrust_metadata.js";

const assetRoot = "/assets/rigs/war-adept-black-steel-thrust-v1/generated/";
const headingsByPage = [[2, 6, 10, 14], [1, 3, 5, 7], [9, 11, 13, 15]];
const frameOriginsByPage = [
  [
    [223.549024267, 310.416263043], [223.534106089, 309.747249588], [224.121924768, 310.348193641], [223.659507793, 310.081598324],
    [216.549024267, 310.416263043], [216.534106089, 309.747249588], [266.121924768, 310.348193641], [223.659507793, 310.081598324],
    [223.549024267, 310.416263043], [223.534106089, 309.747249588], [224.121924768, 310.348193641], [223.659507793, 310.081598324],
  ],
  [
    [224.491800586, 309.605957631], [223.573032643, 309.944975825], [223.835736487, 309.692800714], [223.568094404, 309.938629011],
    [224.491800586, 309.605957631], [130.573032643, 309.944975825], [169.835736487, 309.692800714], [223.568094404, 295.938629011],
    [224.491800586, 309.605957631], [222.573032643, 309.944975825], [223.835736487, 309.692800714], [223.568094404, 309.938629011],
  ],
  [
    [224.263568037, 309.572296758], [237.582666358, 310.464636983], [223.67356548, 310.445473424], [224.45484911, 309.880657927],
    [224.263568037, 300.572296758], [276.582666358, 310.464636983], [298.67356548, 310.445473424], [224.45484911, 309.880657927],
    [224.263568037, 309.572296758], [239.582666358, 310.464636983], [223.67356548, 310.445473424], [224.45484911, 309.880657927],
  ],
];

export const PAGES = Object.freeze(headingsByPage.map((headings, index) => {
  const imageVersion = `war-adept-thrust-remaining-1-${index}`;
  const asset = layer => `${assetRoot}remaining-${index}-${layer}.png?v=${imageVersion}`;
  return Object.freeze({
    ...CARDINAL_THRUST,
    image: asset("neutral"),
    imageVersion,
    worldScale: .32,
    thrustBearings: Object.freeze(headings),
    frameOrigins: Object.freeze(frameOriginsByPage[index]),
    minimapReferenceOrigin: Object.freeze([224, 310]),
    teamPaint: Object.freeze({ baseImage: asset("fixed"), paintImage: asset("paint") }),
  });
}));
