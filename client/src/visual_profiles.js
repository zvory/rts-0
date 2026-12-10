import {STRIPS as BOW_FULL16_CANDIDATE} from './renderer/rigs/bow_full16_candidate_metadata.js';
import {STRIP as BOW_GAMEPLAY} from './renderer/rigs/bow_gameplay_review_metadata.js';
import {STRIP as BOW_FULL_DRAW} from './renderer/rigs/bow_disciple_full_draw_metadata.js';
import {STRIP as ROCKET_MODEL_SCALE_REVIEW} from './renderer/rigs/rocket_truck_sixteen_model_scale_metadata.js';
import {STRIP as ROCKET_LOADED_THICK_PREVIEW} from './renderer/rigs/rocket_truck_loaded_thick_preview_metadata.js';
import {COMMAND_SIXTEEN_STRIP} from './renderer/rigs/command_sixteen_metadata.js';
import {STRIP as MORTAR_PROTOTYPE} from './renderer/rigs/mortar_prototype_metadata.js';
import {STRIPS as MORTAR_APPROVED} from './renderer/rigs/mortar_approved_metadata.js';
import {STRIPS as MORTAR_SIXTEEN} from './renderer/rigs/mortar_sixteen_metadata.js';
import {STRIPS as AT_GUN_ALL_PAINTED_RAW} from './renderer/rigs/anti_tank_all_painted_metadata.js';
import {STRIPS as AT_GUN_SIXTEEN_RAW} from './renderer/rigs/anti_tank_sixteen_review_metadata.js';
import {scaleAntiTankStrip} from './renderer/rigs/anti_tank_visual_scale.js';
import {PANZERFAUST_COMBINED_PAGES,PANZERFAUST_PREVIOUS_PAGES,PANZERFAUST_EIGHT_PAGES} from './renderer/rigs/panzerfaust_combined_review.js';
import {STRIP as PANZERFAUST_CARDINAL} from "./renderer/rigs/panzerfaust_cardinal_candidate_metadata.js";
import {STRIP as MG_HUMAN} from "./renderer/rigs/machine_gunner_sixteen_metadata.js";
import {MODEL_STRIP as AT_GUN_MODEL} from './renderer/rigs/anti_tank_layered_candidate_metadata.js';
import {STRIP as AT_GUN_PAIR} from './renderer/rigs/anti_tank_approved_pair.js';
import {STRIP as AT_GUN_CARDINAL} from './renderer/rigs/anti_tank_approved_cardinals.js';
import {AT_GROUNDING_CANDIDATES} from './renderer/rigs/anti_tank_grounding_candidates.js';
import { KIND } from "./protocol.js";
import { LOADED_RIFLEMAN_RIG_KEY } from "./renderer/rigs/live_routing.js";
import { RIFLEMAN_PANZERFAUST_PNG_FRAME_STRIP } from "./renderer/rigs/rifleman_panzerfaust_png_strip.js";
import { SCOUT_PLANE_PNG_FRAME_STRIP } from "./renderer/rigs/scout_plane_png_strip.js";

const VISUAL_PROFILE_ERROR_MESSAGES = Object.freeze({
  invalid: "Invalid visualProfile. Use letters, numbers, underscores, or dashes, up to 48 characters.",
  unknown: "Unknown visualProfile.",
});

function cameraSnapshot(focusX, focusY, framingScale) {
  return Object.freeze({
    version: 1,
    focus: Object.freeze({ x: focusX, y: focusY }),
    framingScale,
    boundsPolicy: "mapOverscroll",
  });
}

const TRENCH_VARIANTS_1_STATIC_SAMPLES = Object.freeze([
  Object.freeze({
    id: "trench-a-basin",
    kind: "trench",
    label: "A Basin",
    x: 760,
    y: 640,
    radiusTiles: 0.375,
    variant: "basin",
  }),
  Object.freeze({
    id: "trench-b-wide-shadow",
    kind: "trench",
    label: "B Wide",
    x: 850,
    y: 640,
    radiusTiles: 0.375,
    variant: "wide_shadow",
  }),
  Object.freeze({
    id: "trench-c-hard-rim",
    kind: "trench",
    label: "C Rim",
    x: 940,
    y: 640,
    radiusTiles: 0.375,
    variant: "hard_rim",
  }),
  Object.freeze({
    id: "trench-d-broken-earth",
    kind: "trench",
    label: "D Broken",
    x: 1030,
    y: 640,
    radiusTiles: 0.375,
    variant: "broken_earth",
  }),
  Object.freeze({
    id: "trench-e-compact-dark",
    kind: "trench",
    label: "E Compact",
    x: 1120,
    y: 640,
    radiusTiles: 0.375,
    variant: "compact_dark",
  }),
  Object.freeze({
    id: "trench-f-empty-live",
    kind: "trench",
    label: "F Empty",
    x: 850,
    y: 730,
    radiusTiles: 0.375,
    variant: "basin",
  }),
  Object.freeze({
    id: "trench-g-occupied-lip",
    kind: "trench",
    label: "G Occupied",
    x: 940,
    y: 730,
    radiusTiles: 0.375,
    variant: "basin",
    occupied: true,
  }),
  Object.freeze({
    id: "trench-h-occupied-wide",
    kind: "trench",
    label: "H Wide Occ",
    x: 1030,
    y: 730,
    radiusTiles: 0.375,
    variant: "wide_shadow",
    occupied: true,
  }),
]);

const RIFLEMAN_RECOIL_FRAME_STRIP_OVERRIDES_1 = Object.freeze([
  Object.freeze({
    id: "rifleman-recoil-strip",
    label: "Rifleman recoil strip",
    kind: KIND.RIFLEMAN,
    strip: Object.freeze({
      enabled: true,
      unit: "rifleman",
      image: "/assets/rigs/rifleman-pass-02/generated/rifleman-pass-02-recoil-strip.png?v=pass02-recoil-two-frame-v3",
      imageVersion: "pass02-recoil-two-frame-v3",
      frameWidth: 96,
      frameHeight: 96,
      frameCount: 7,
      idleFrame: 0,
      movementFrames: [1, 2, 3, 4],
      firingFrames: [5, 6],
      firingFrameHoldPhase: 0.28,
      fps: 12,
      worldScale: 0.34,
      tintSlot: "team-light",
      bakedColorAdjustment: {
        brightness: 170,
        saturation: 118,
        hue: 100,
      },
    }),
  }),
]);

const RIFLEMAN_PANZERFAUST_COMPOSITED_FRAME_STRIP_OVERRIDES_1 = Object.freeze([
  Object.freeze({
    id: "rifleman-panzerfaust-composited-strip",
    label: "Rifleman Panzerfaust composited strip",
    kind: KIND.PANZERFAUST,
    rigKey: LOADED_RIFLEMAN_RIG_KEY,
    strip: RIFLEMAN_PANZERFAUST_PNG_FRAME_STRIP,
  }),
]);

const SCOUT_PLANE_FW189_FRAME_STRIP_OVERRIDES_1 = Object.freeze([
  Object.freeze({
    id: "scout-plane-fw189-pass-01",
    label: "Scout Plane Fw 189 pass 01",
    kind: KIND.SCOUT_PLANE,
    strip: SCOUT_PLANE_PNG_FRAME_STRIP,
  }),
]);

const GRASS_SURVEY_PROFILES = Object.freeze([
  [1, "Wind-swept pixel carpet", "Fine grass texture with coherent waves of wind-driven light."],
  [2, "Swaying blade tufts", "Sparse grass blade silhouettes bending together in the wind."],
  [3, "Painterly grass clumps", "Dense grouped grass clumps with coordinated swaying highlights."],
  [4, "Dry meadow", "Warm meadow grass and seed heads moving in a slower breeze."],
  [5, "Gusts and cloud shadows", "A textured grass carpet with broad gust fronts and passing shade."],
  [6, "Continuous short weave", "A dense pre-baked grass weave with wind distortion and passing shade."],
  [7, "Cross-woven carpet", "Two interleaved dense grass textures with layered wind motion and passing shade."],
  [8, "Cached blade animation", "A dense eight-frame blade atlas animated beneath gusts and passing shade."],
  [9, "Mottled turf beneath blades", "Profile 5 blades, gusts and shade over broad olive and sage ground patches."],
  [10, "Brushed turf beneath blades", "Profile 5 blades, gusts and shade over restrained flattened-turf strokes."],
  [11, "Earth and moss beneath blades", "Profile 5 blades, gusts and shade over muted earthy and mossy patches."],
  [12, "Infantry path wear prototype", "Lab-only cumulative infantry traffic: soft gray-brown dirt paths after repeated passes; no replay history."],
].map(([grassTechnique, label, description]) => Object.freeze({
  id: `grass-survey-${grassTechnique}`,
  label,
  description,
  grassTechnique,
  terrainPreviewReveal: true,
  initialCamera: cameraSnapshot(2050, 1930, 1.5),
})));

const VISUAL_PROFILE_ENTRIES = Object.freeze([
 Object.freeze({id:'bow-full16-candidate',label:'Bow sixteen-direction candidate',description:'Candidate idle, four run phases, draw and release in sixteen painted headings; Lab only',mapTiltDegrees:35,initialCamera:cameraSnapshot(1850,1700,1.55),frameStripOverrides:[{id:'bow-full16-candidate',kind:KIND.BOW_NOVICE,strip:BOW_FULL16_CANDIDATE[0],directionalStrips:BOW_FULL16_CANDIDATE}]}),
 Object.freeze({id:'bow-gameplay-review',label:'Bow approved gameplay preview',description:'Cardinal held idle/run plus approved full draw; real arrows, no release animation',mapTiltDegrees:35,initialCamera:cameraSnapshot(1900,1750,2.6),frameStripOverrides:[{id:'bow-gameplay-review',kind:KIND.BOW_NOVICE,strip:BOW_GAMEPLAY,directionalStrips:[BOW_GAMEPLAY,{...BOW_FULL_DRAW,bowGameplayPage:'draw'}]}]}),
 Object.freeze({id:'bow-full-draw-cardinal',label:'Bow Disciple approved cardinal full-draw holds',description:'Four user-approved raw full-draw views. Static hold in every state; nearest-cardinal snapping. Packing, size and grounding review only; no run cycle, release animation or model-derived shadow. Normal matches unchanged.',mapTiltDegrees:35,initialCamera:cameraSnapshot(2000,1900,3),frameStripOverrides:[{id:'bow-full-draw-cardinal',kind:KIND.BOW_NOVICE,strip:BOW_FULL_DRAW}]}),
 Object.freeze({id:"rocket-truck-model-scale-review",label:"Rocket Truck sixteen-view gameplay-size review",description:"Sixteen directions fitted by long saturated-painted chassis spans, uniformly reduced to the 48-world-pixel gameplay chassis length. Generated projection and proportions can still differ. Three rows of six static props, sorted far-to-near; firing/depletion unchanged.",mapTiltDegrees:35,initialCamera:cameraSnapshot(2050,2037.5,2.6),frameStripOverrides:[{id:"rocket-truck-model-scale-review",kind:KIND.ROCKET_LAUNCHER,strip:ROCKET_MODEL_SCALE_REVIEW}]}),
 Object.freeze({id:"rocket-truck-loaded-thick-preview",label:"Rocket Truck approved eight-view loaded preview",description:"User-approved three rows of six rockets, resized and depth-sorted on the raised rack. Static loading review; normal gameplay and firing/depletion remain unchanged.",mapTiltDegrees:35,initialCamera:cameraSnapshot(2040,2020,2.0),frameStripOverrides:[{id:"rocket-truck-loaded-thick-preview",kind:KIND.ROCKET_LAUNCHER,strip:ROCKET_LOADED_THICK_PREVIEW}]}),
 Object.freeze({id:"command-sixteen-review",label:"Command Car approved sixteen headings",description:"User-approved sixteen-view family at the reviewed Scout-relative size, identical to normal experimental graphics; full normal commands.",mapTiltDegrees:35,initialCamera:cameraSnapshot(2000,1900,2.8),frameStripOverrides:[{id:"command-sixteen-review",kind:KIND.COMMAND_CAR,strip:COMMAND_SIXTEEN_STRIP}]}),
 Object.freeze({id:'mortar-approved-sixteen',label:'Mortar approved sixteen views',description:'All sixteen user-approved static directions at the shared 8.05-world-pixels-per-metre scale. No locomotion, setup or recoil animation is implied.',mapTiltDegrees:35,initialCamera:cameraSnapshot(2000,1940,2.4),frameStripOverrides:[{id:'mortar-approved-sixteen',kind:KIND.MORTAR_TEAM,strip:MORTAR_SIXTEEN[0],directionalStrips:MORTAR_SIXTEEN}]}),
 Object.freeze({id:'mortar-approved-five',label:'Mortar approved five views',description:'User-approved N, NE, E, S and W at the requested 15 percent larger model-calibrated size. Static assembled art; other bearings snap to the nearest authored view.',mapTiltDegrees:35,initialCamera:cameraSnapshot(2000,1940,2.4),frameStripOverrides:[{id:'mortar-approved-five',kind:KIND.MORTAR_TEAM,strip:MORTAR_APPROVED[0],directionalStrips:MORTAR_APPROVED}]}),
 Object.freeze({id:'mortar-directional-prototype',label:'Mortar NE candidate',description:'Unapproved static northeast prototype. Every bearing displays this single view; setup, recoil and directional shadows are not authored.',mapTiltDegrees:35,initialCamera:cameraSnapshot(2000,1900,3),frameStripOverrides:[{id:'mortar-directional-prototype',kind:KIND.MORTAR_TEAM,strip:MORTAR_PROTOTYPE}]}),
Object.freeze({id:'anti-tank-cardinals',label:'Anti-tank approved cardinals',description:'User-approved north, east, south and west views at 75 percent of the reviewed size: eight setup poses, fixed-leg recoil, and grounded sloped trails.',mapTiltDegrees:35,initialCamera:cameraSnapshot(2000,1920,2),frameStripOverrides:[{id:'anti-tank-cardinals',kind:KIND.ANTI_TANK_GUN,strip:AT_GUN_CARDINAL}]}),
 Object.freeze({id:'anti-tank-all-painted',label:'AT16: shared scale, approved NE/SW art',description:'Approved NE/SW artwork plus fourteen fresh cartoon RTS candidates, all calibrated to the same wheel diameter with the requested 75 percent scale. Eight setup and four fixed-leg recoil frames per direction.',mapTiltDegrees:35,initialCamera:cameraSnapshot(1725,1925,1.5),frameStripOverrides:[{id:'anti-tank-all-painted',kind:KIND.ANTI_TANK_GUN,strip:scaleAntiTankStrip(AT_GUN_ALL_PAINTED_RAW[0]),directionalStrips:AT_GUN_ALL_PAINTED_RAW.map(strip=>scaleAntiTankStrip(strip))}]}),
 Object.freeze({id:'anti-tank-sixteen-review',label:'AT16: 6 painted + 10 model previews',description:'All sixteen bearings at 75 percent scale. Six accepted painted views plus ten flat 3D model references: painted generation is blocked by the image tool. Eight setup and four rigid-upper recoil poses per direction.',mapTiltDegrees:35,initialCamera:cameraSnapshot(1725,1925,1.5),frameStripOverrides:[{id:'anti-tank-sixteen-review',kind:KIND.ANTI_TANK_GUN,strip:scaleAntiTankStrip(AT_GUN_SIXTEEN_RAW[0]),directionalStrips:AT_GUN_SIXTEEN_RAW.map(strip=>scaleAntiTankStrip(strip))}]}),
 ...AT_GROUNDING_CANDIDATES.map(candidate=>Object.freeze({id:candidate.id,label:candidate.label,description:candidate.description,mapTiltDegrees:35,initialCamera:cameraSnapshot(2000,1920,4),frameStripOverrides:[{id:candidate.id,kind:KIND.ANTI_TANK_GUN,strip:candidate.strip}]})),
 Object.freeze({id:'anti-tank-model-camera',label:'Anti-tank exact 3D camera reference',description:'The accepted 3D geometry rendered directly at 55 degrees above ground, at the same world anchor and scale as the candidate.',mapTiltDegrees:35,initialCamera:cameraSnapshot(2000,1900,2),frameStripOverrides:[{id:'anti-tank-model-camera',kind:KIND.ANTI_TANK_GUN,strip:scaleAntiTankStrip(AT_GUN_MODEL)}]}),
 Object.freeze({id:'anti-tank-pair',label:'Anti-tank gun NE/SW approved prototype',description:'User-approved NE/SW prototype at 55 degrees above ground, with grounded sloped trails, eight setup poses and a separately sliding recoil assembly. Other bearings snap to NE/SW.',mapTiltDegrees:35,initialCamera:cameraSnapshot(2000,1900,2),frameStripOverrides:[{id:'anti-tank-pair',kind:KIND.ANTI_TANK_GUN,strip:AT_GUN_PAIR}]}),
 Object.freeze({id:"infantry-idle-alignment-review",label:"Infantry idle and alignment candidates",description:"Static idle and visible-bottom selection alignment, preserving current main scale.",initialCamera:cameraSnapshot(1555,1485,2.8)}),
 Object.freeze({id:"infantry-half-scale",label:"Infantry and vehicle scale",description:"Directional infantry and vehicles at their calibrated visual sizes.",initialCamera:cameraSnapshot(1650,1630,1.6)}),
 Object.freeze({id:"panzerfaust-sixteen-candidates",label:"Panzerfaust sixteen-direction candidates",description:"Sixteen-direction review using the normal infantry route and current 70 percent scale; source idle frames retained.",initialCamera:cameraSnapshot(2055,1640,1.55)}),
 Object.freeze({id:"panzerfaust-cumulative",label:"Panzerfaust approved eight-view comparison",description:"Prior approved cardinal and diagonal family, retained for comparison.",initialCamera:cameraSnapshot(2080,1810,1.5),frameStripOverrides:[{id:"panzerfaust-cumulative",kind:KIND.PANZERFAUST,strip:PANZERFAUST_EIGHT_PAGES[0],directionalStrips:PANZERFAUST_EIGHT_PAGES}]}),
 Object.freeze({id:"panzerfaust-rifleman-motion",label:"Panzerfaust combined review",description:"Approved cardinal animations and Rifleman-motion diagonals; diagonal launcher and spent poses retain nearest-cardinal placeholders.",initialCamera:cameraSnapshot(2100,1810,1.3),frameStripOverrides:[{id:"panzerfaust-rifleman-motion",kind:KIND.PANZERFAUST,strip:PANZERFAUST_PREVIOUS_PAGES[0],directionalStrips:PANZERFAUST_PREVIOUS_PAGES}]}),
 Object.freeze({id:"panzerfaust-cardinal",label:"Panzerfaust cardinal candidate",description:"Sixteen candidate key poses across four cardinal directions; temporary animation holds.",initialCamera:cameraSnapshot(2000,1900,2.5),frameStripOverrides:[{id:"panzerfaust-cardinal",kind:KIND.PANZERFAUST,rigKey:LOADED_RIFLEMAN_RIG_KEY,strip:PANZERFAUST_CARDINAL}]}),
 Object.freeze({id:"mg-sixteen",label:"MG16 shoulder carry",description:"Sixteen-direction MG42 review with native trench routing.",initialCamera:cameraSnapshot(2000,1900,1.5)}),
 Object.freeze({id:"mg-human-ne-sw",label:"MG shoulder carry",description:"Sixteen-direction idle, running, deployment and prone firing.",initialCamera:cameraSnapshot(2000,1900,3),frameStripOverrides:[{id:"mg-human-ne-sw",kind:KIND.MACHINE_GUNNER,strip:MG_HUMAN}]}),
  Object.freeze({
    id: "infantry-animation-55",
    label: "Directional infantry",
    description: "Camera framing for Rifleman, MG42 and Panzerfaust animation review.",
    initialCamera: cameraSnapshot(2016, 1900, 1.8),
  }),
  ...GRASS_SURVEY_PROFILES,
  ...[
    [1, "Autotiled sandy bank", "Neighbor-selected edge and corner masks with sand and pebbles."],
    [2, "Muddy material splat", "Noisy alpha masks feather soil and stones into land and water."],
    [3, "Distance-field swash", "A sandy wet/dry bank with animated shore-following wavelets."],
  ].map(([shorelineTechnique, label, description]) => Object.freeze({
    id: `shoreline-study-${shorelineTechnique}`, label, description, shorelineTechnique,
    terrainPreviewReveal: true,
    initialCamera: cameraSnapshot(2750, 1900, 1.5),
  })),
  Object.freeze({
    id: "trench-variants-1",
    label: "Trench variants 1",
    description: "Checked-in profile for comparing empty and occupied entrenchment visuals.",
    initialCamera: cameraSnapshot(960, 690, 0.9),
    staticSamples: TRENCH_VARIANTS_1_STATIC_SAMPLES,
  }),
  Object.freeze({
    id: "rifleman-recoil-strip-1",
    label: "Rifleman recoil strip 1",
    description: "Local checked-in profile for previewing Rifleman firing recoil frames in the render-preview lab scenario.",
    initialCamera: cameraSnapshot(2050, 1930, 2.1),
    frameStripOverrides: RIFLEMAN_RECOIL_FRAME_STRIP_OVERRIDES_1,
  }),
  Object.freeze({
    id: "rifleman-panzerfaust-composite-1",
    label: "Rifleman Panzerfaust composite 1",
    description: "Local profile for previewing the white no-pack Rifleman with a deterministically animated Panzerfaust in the render-preview lab scenario.",
    initialCamera: cameraSnapshot(2050, 1930, 2.1),
    frameStripOverrides: RIFLEMAN_PANZERFAUST_COMPOSITED_FRAME_STRIP_OVERRIDES_1,
  }),
  Object.freeze({
    id: "scout-car-png-1",
    label: "Scout car PNG 1",
    description: "Local checked-in profile for previewing the Scout Car PNG body and rear machine gun in the render-preview lab scenario.",
    initialCamera: cameraSnapshot(2052, 1874, 2.4),
  }),
  Object.freeze({
    id: "mortar-png-1",
    label: "Mortar PNG 1",
    description: "Local checked-in profile for previewing the wheeled Mortar Team PNG carriage/tube atlas in the render-preview lab scenario.",
    initialCamera: cameraSnapshot(2052, 1952, 2.5),
  }),
  Object.freeze({
    id: "scout-plane-fw189-pass-01",
    label: "Scout Plane Fw 189 pass 01",
    description: "Local profile for previewing the generated detailed Fw 189 Scout Plane PNG with team tint in the render-preview lab scenario.",
    initialCamera: cameraSnapshot(2050, 1730, 2.8),
    frameStripOverrides: SCOUT_PLANE_FW189_FRAME_STRIP_OVERRIDES_1,
  }),
]);

const VISUAL_PROFILE_BY_ID = new Map(VISUAL_PROFILE_ENTRIES.map((profile) => [profile.id, profile]));

function visualProfileError(code, profileId = "") {
  const message = code === "unknown" && profileId
    ? `${VISUAL_PROFILE_ERROR_MESSAGES.unknown} "${profileId}" is not registered.`
    : VISUAL_PROFILE_ERROR_MESSAGES[code] || "visualProfile could not be resolved.";
  return Object.freeze({ code, profileId, message });
}

export function visualProfileIds() {
  return VISUAL_PROFILE_ENTRIES.map((profile) => profile.id);
}

export function getVisualProfile(id) {
  return VISUAL_PROFILE_BY_ID.get(id) || null;
}

export function resolveVisualProfileLaunch(labLaunch, lookupProfile = getVisualProfile) {
  if (!labLaunch) return { profile: null, error: null };
  if (labLaunch.visualProfileError) {
    return {
      profile: null,
      error: visualProfileError(labLaunch.visualProfileError.code || "invalid"),
    };
  }
  const profileId = labLaunch.visualProfileId || "";
  if (!profileId) return { profile: null, error: null };
  const profile = lookupProfile(profileId);
  if (!profile) return { profile: null, error: visualProfileError("unknown", profileId) };
  return { profile, error: null };
}
