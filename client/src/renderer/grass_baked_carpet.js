import { GUST_GLSL } from "./weather.js";
import { GRASS_LIGHTING_GLSL } from "./grass_lighting.js";
import { createWorkerSafeCanvas } from "./raster_primitives.js";
import { grassGroundPixels, noise } from "./grass_ground.js";

const SIZE = 512;
const FRAMES = 8;
const CLUMPS_PER_AXIS = 69;
const WIND_SIZE = 128;

function fragment(terrainLighting, night, weather) {
  const storm = weather === "storm";
  const cycle = weather === "cycle";
  const wet = storm || weather === "rain";
  return `#version 300 es
precision highp float;
in vec2 vWorld;
out vec4 finalColor;
uniform float uTime;
uniform vec4 uBlast;
uniform vec3 uTint;
${cycle ? "uniform float uRaining;" : ""}
uniform sampler2D uGrassPoses;
uniform sampler2D uTurf;
uniform float uZoom;
uniform sampler2D uWind;
${terrainLighting ? "uniform sampler2D uTerrainLight; uniform vec2 uMapWorldSize;" : ""}
${GRASS_LIGHTING_GLSL}
${storm ? GUST_GLSL : ""}
vec3 pose(vec2 uv,float index){
 return texture(uGrassPoses,vec2(fract(uv.x),(fract(uv.y)+mod(index,8.))/8.)).rgb;
}
void main(){
 vec2 p=floor(vWorld/1.25)*1.25;
 vec2 field=texture(uWind,p/650.+vec2(-uTime*.025,uTime*.008)).rg;
 // The atlas has fixed roots and eight bending poses. Blend current poses every frame.
 float phase=(dot(p,vec2(.014,.008))-uTime*1.35+field.r*2.)*(8./6.28318530718);
 ${storm ? `float front=gustAt(p,uTime);
 float sway=2.-abs(mod(phase+2.,8.)-4.);
 phase=mix(.25+sway*.36,1.87+sway*.055,front);` : cycle ? "phase*=1.-uRaining;" : wet ? "phase=0.;" : ""}
 // Fold mirrored poses onto the same left-to-right range before blending.
 // Choosing the shortest arc can flip direction abruptly near the blast center.
 if(uBlast.w>0.){
   vec2 d=(p-uBlast.xy)/uBlast.z;
   float push=(1.-smoothstep(.04,1.,dot(d,d)))*uBlast.w;
   float outward=2.*clamp(d.x*5.,-1.,1.);
   float wind=2.-abs(mod(phase+2.,8.)-4.);
   phase=mix(wind,outward,push);
 }
 float index=floor(phase);
 vec3 color=mix(pose(p/${SIZE}.,index),pose(p/${SIZE}.,index+1.),fract(phase));
 float distanceBlend=1.-smoothstep(log2(.42),log2(1.65),log2(uZoom));
 vec3 ground=texture(uTurf,vWorld/${SIZE}.).rgb;
 // Preserve local hues and fine grain while compressing bright blade tips and deep shadows.
 vec3 base=mix(vec3(.336,.38,.18),ground,.72)+vec3(.009,.022,.004);
 vec3 detail=color-ground;
 float bladeContrast=mix(.34,.47,distanceBlend*distanceBlend);
 vec3 turf=base+bladeContrast*detail/(1.+4.*abs(detail.g));
 float smoothing=.77*distanceBlend;
 color=mix(color,turf,smoothing);
 // Atmospheric scale/motion must not inherit the repeating blade-wind texture.
 ${night && !wet ? `float gust=dot(p,vec2(.015,.007))-uTime*1.32+field.r*2.;
 float shine=smoothstep(.67,1.,sin(gust+.7*noise(p/34.)));
 float tip=smoothstep(.37,.55,color.g);` : ""}
 color=mix(color,grassAtmosphere(p,color,${cycle ? "1.-uRaining" : wet ? "0." : "1."}),1.-smoothing*.16);
 ${storm ? "color*=1.+front*.145;" : ""}
 ${night && !wet ? "color+=vec3(.06,.19,.28)*shine*tip*(.32+.68*noise(p/65.));" : ""}
 ${terrainLighting ? "color*=texture(uTerrainLight,p/uMapWorldSize).rgb*(255./128.);" : ""}
 const float opacity=.90;
 finalColor=vec4(color*uTint*opacity,opacity);
}`; }

function randomSource(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

// Sample the same periodic fields for the soil and the plants growing on it.
function habitat(x, y) {
  const moisture = noise(x / 64 + 17.5, y / 64, 8, 8) * .65
    + noise(x / 16, y / 16 + 7, 32, 32) * .35;
  const dry = noise(x / 64 + 3, y / 64 + 4, 8, 8);
  return { moisture, dry };
}

function ground(image) {
  const { pixels: base, width, height } = grassGroundPixels(9);
  const pixels = image.data;
  const random = randomSource(17);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const { moisture, dry } = habitat(x, y);
    const i = 4 * (y * SIZE + x);
    const j = 4 * ((y % height) * width + x % width);
    const grain = random() - .5;
    const soil = Math.min(1, Math.max(0, (.29 - moisture + grain * .065) * 8));
    const straw = Math.max(0, dry - .5);
    const shade = grain * (6 + 13 * soil) - moisture * 12;
    pixels[i] = base[j] + shade + 24 * straw + soil * 26;
    pixels[i+1] = base[j+1] + shade + 5 * straw - soil * 3;
    pixels[i+2] = base[j+2] + shade + 8 * straw + soil * 10;
    pixels[i+3] = 255;
  }
}

function clumps() {
  const random = randomSource(731);
  const spacing = SIZE / CLUMPS_PER_AXIS;
  const result = [];
  for (let row = 0; row < CLUMPS_PER_AXIS; row++) for (let col = 0; col < CLUMPS_PER_AXIS; col++) {
    const x = (col + random()) * spacing, y = (row + random()) * spacing;
    const { moisture, dry } = habitat(x, y);
    if (random() > (moisture - .18) * 3.7) continue;
    const r = random();
    const tall = Math.max(0, moisture - .61) * 29;
    const height = 3 + r * 9 + tall;
    const gold = Math.max(0, dry + .22 * random() - .65);
    const light = r * 35 + tall;
    const color = (offset) => `rgb(${Math.round(82 + light + gold * 98 + offset)},${Math.round(106 + light + gold * 32 + offset)},${Math.round(46 + light * .55 + gold * 32 + offset)})`;
    result.push({ x, y, r, height, color: color(7), shade: color(-12), seed: height > 13 && random() < .28 });
  }
  // Separate seed so expanding clover beds leaves the other colonies in place.
  const spread = randomSource(941);
  for (const [kind, count] of [["stone", 14], ["clover", 9], ["weed", 7], ["flower", 5]]) {
    for (let i = 0; i < count; i++) {
      const cx = 30 + random() * (SIZE - 60), cy = 30 + random() * (SIZE - 60);
      if (kind === "clover" && i % 2 === 0) {
        for (let patch = 0; patch < 5; patch++) {
          const px = cx + (spread() - .5) * 76;
          const py = cy + (spread() - .5) * 42;
          for (let leaf = 0; leaf < 18; leaf++) {
            const x = px + (spread() + spread() - 1) * 19;
            const y = py + (spread() + spread() - 1) * 14;
            result.push({ x, y, kind, height: 6, r: spread() });
          }
        }
      }
      const n = kind === "clover" ? 20 : kind === "stone" ? 4 : 8;
      for (let j = 0; j < n; j++) {
        const r = random(), angle = random() * 6.283;
        const radius = random() * (kind === "stone" ? 11 : 22);
        const x = cx + Math.cos(angle) * radius, y = cy + Math.sin(angle) * radius * .68;
        result.push({ x, y, r, kind, height: 6 + 7 * r, color: i % 2 ? "#dbb659" : "#d4cda0" });
      }
    }
  }
  return result;
}

function fleck(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x - w, y);
  ctx.lineTo(x - w * .45, y - h);
  ctx.lineTo(x + w * .6, y - h * .78);
  ctx.lineTo(x + w, y + h * .4);
  ctx.lineTo(x - w * .32, y + h);
  ctx.fill();
}

function detail(ctx, root, x, y, bend) {
  const { kind, height, r } = root;
  if (kind === "stone") {
    const size = 1.4 + r * 2.6;
    fleck(ctx, x + 1, y + 1, size + 1, size * .63, "#39402a");
    fleck(ctx, x, y, size, size * .68, "#716d50");
    fleck(ctx, x - .4, y - .7, size * .8, size * .38, "#9e956e");
  } else if (kind === "clover") {
    fleck(ctx, x, y, 3.5, 2, "#394e24");
    for (let i = -1; i <= 1; i++) {
      fleck(ctx, x + i * 1.8, y - (i ? .5 : 2.6), 1.65, 1.4, r < .5 ? "#718932" : "#58742f");
    }
  } else {
    ctx.fillStyle = "#465b22";
    blade(ctx, x, y, height, bend, .9);
    ctx.fillStyle = "#81933f";
    blade(ctx, x, y, height * .55, bend * .5 - 4, 1.85);
    blade(ctx, x, y - 2, height * .5, bend * .55 + 4, 1.6);
    if (kind === "flower") {
      fleck(ctx, x + bend, y - height, 2.3, 1.6, root.color);
      fleck(ctx, x + bend, y - height + .5, .9, .9, "#b7832b");
    }
  }
}

function wrappedClumps(roots) {
  const draws = [];
  for (let order = 0; order < roots.length; order++) {
    const root = roots[order];
    for (const dx of [-SIZE, 0, SIZE]) for (const dy of [-SIZE, 0, SIZE]) {
      const x = root.x + dx, y = root.y + dy;
      if (x < -14 || x > SIZE + 14 || y < -4 || y - root.height > SIZE + 4) continue;
      draws.push({ ...root, x, y, order });
    }
  }
  // Wrapped roots below the tile can cast blades into its bottom edge. Their actual
  // destination height, not the unwrapped root's height, determines painter order.
  return draws.sort((a, b) => a.y - b.y || a.x - b.x || a.order - b.order);
}

function blade(ctx, x, y, height, bend, width) {
  ctx.beginPath();
  ctx.moveTo(x - width, y);
  ctx.lineTo(x + bend * .25 - width * .6, y - height * .5);
  ctx.lineTo(x + bend, y - height);
  ctx.lineTo(x + bend * .25 + width * .6, y - height * .5);
  ctx.lineTo(x + width, y);
  ctx.closePath();
  ctx.fill();
}

function paintPose(ctx, frame, roots) {
  const offset = frame * SIZE;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, offset, SIZE, SIZE);
  ctx.clip();
  // Neighbors follow the same breeze. Height affects reach, never direction.
  const sway = 2.15 * Math.sin(frame / FRAMES * Math.PI * 2);
  for (const root of roots) {
    const bend = sway * Math.min(1.8, root.height / 10);
    const x = root.x, y = root.y + offset;
    if (root.kind) {
      detail(ctx, root, x, y, bend);
      continue;
    }
    ctx.fillStyle = "rgba(14,25,10,.16)";
    ctx.beginPath();
    ctx.moveTo(x - 3, y + 1);
    ctx.lineTo(x, y - .5);
    ctx.lineTo(x + 4, y - .5);
    ctx.lineTo(x + 7, y + 1);
    ctx.lineTo(x + 4, y + 2.5);
    ctx.lineTo(x, y + 2.5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = root.shade;
    blade(ctx, x - 2, y, root.height * .72, bend * .8 - 2, .95);
    ctx.fillStyle = root.color;
    blade(ctx, x, y, root.height, bend, .92);
    blade(ctx, x + 2, y, root.height * .85, bend * .85 + 2, .8);
    if (root.seed) fleck(ctx, x + bend, y - root.height, 1, 2.3, "#b4a363");
  }
  ctx.restore();
}

function windCanvas() {
  const canvas = createWorkerSafeCanvas(WIND_SIZE, WIND_SIZE);
  const ctx = canvas.getContext("2d");
  const image = ctx.createImageData(WIND_SIZE, WIND_SIZE);
  for (let y = 0; y < WIND_SIZE; y++) for (let x = 0; x < WIND_SIZE; x++) {
    const a = x / WIND_SIZE * Math.PI * 2, b = y / WIND_SIZE * Math.PI * 2;
    const i = (y * WIND_SIZE + x) * 4;
    image.data[i] = 128 + 45 * Math.sin(a + b) + 28 * Math.cos(a * 2 - b * 3) + 17 * Math.sin(a * 4 + b * 2);
    image.data[i + 1] = 128 + 52 * Math.sin(a - b * 2) + 31 * Math.cos(a * 3 + b) + 18 * Math.sin(a * 2 + b * 4);
    image.data[i + 2] = 128;
    image.data[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/** Default grass: bake static art once and blend current-frame wind poses. */
export function createGrassBakedCarpetMaterial(pixi, terrainLighting = false, night = false, weather = "clear") {
  const canvas = createWorkerSafeCanvas(SIZE, SIZE * FRAMES);
  const ctx = canvas.getContext("2d");
  const image = ctx.createImageData(SIZE, SIZE);
  ground(image);
  const roots = wrappedClumps(clumps());
  for (let frame = 0; frame < FRAMES; frame++) {
    ctx.putImageData(image, 0, frame * SIZE);
    paintPose(ctx, frame, roots);
  }
  const grass = pixi.Texture.from(canvas);
  grass.source.scaleMode = "nearest";
  grass.source.addressMode = "repeat";
  const wind = pixi.Texture.from(windCanvas());
  wind.source.scaleMode = "linear";
  wind.source.addressMode = "repeat";
  // Keep the bare ground from the pose bake as a full-resolution contrast reference.
  const turfCanvas = createWorkerSafeCanvas(SIZE, SIZE);
  turfCanvas.getContext("2d").putImageData(image, 0, 0);
  const turf = pixi.Texture.from(turfCanvas);
  turf.source.scaleMode = "linear";
  turf.source.addressMode = "repeat";
  return {
    fragment: fragment(terrainLighting, night, weather),
    resources: { uGrassPoses: grass.source, uTurf: turf.source, uWind: wind.source },
    textureBytes: SIZE * SIZE * (FRAMES + 1) * 4 + WIND_SIZE * WIND_SIZE * 4,
    destroy() {
      grass.destroy(true);
      wind.destroy(true);
      turf.destroy(true);
    },
  };
}
