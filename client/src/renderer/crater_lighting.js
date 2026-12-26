import { DEFAULT_MAP_SUN, DEFAULT_MOON_DIRECTION } from "../config.js";

// Project the light onto the negative height gradient in screen coordinates.
// A high sun washes out relief. Moonlight gives the banks a softer edge.
function direction(azimuth, elevation, strength) {
  const angle = azimuth * Math.PI / 180;
  const scale = strength * Math.cos(elevation * Math.PI / 180);
  return { x: -Math.sin(angle) * scale, y: Math.cos(angle) * scale };
}

export function craterLighting(P, map) {
  const sun = map.sun ?? DEFAULT_MAP_SUN;
  return {
    day: direction(sun.azimuthDegrees, sun.elevationDegrees, 155),
    night: direction(map.moonDirection ?? DEFAULT_MOON_DIRECTION, 55, 108),
    blend: new P.UniformGroup({ uDarkness: { value: map.night ? 1 : 0, type: "f32" } }),
  };
}

// Each texel stores day and night luminance in R and G, with shared
// premultiplied coverage. Fade every existing impact with one uniform.
const vertex = `#version 300 es
precision highp float;
in vec2 aPosition, aUV;
uniform mat3 uProjectionMatrix, uWorldTransformMatrix, uTransformMatrix;
uniform vec4 uColor, uWorldColorAlpha;
out vec2 uv;
out vec4 tint;
void main(){
  uv=aUV;
  tint=uColor*uWorldColorAlpha;
  gl_Position=vec4((uProjectionMatrix*uWorldTransformMatrix*uTransformMatrix*vec3(aPosition,1.)).xy,0.,1.);
}`;

const fragment = `#version 300 es
precision highp float;
in vec2 uv;
in vec4 tint;
uniform sampler2D uSoil;
uniform float uDarkness;
out vec4 finalColor;
void main(){
  vec4 soil=texture(uSoil,uv);
  vec3 day=soil.r*vec3(1.04,.89,.69);
  vec3 night=soil.g*vec3(.96,.90,.81);
  finalColor=vec4(mix(day,night,uDarkness),soil.a)*tint;
}`;

export function craterMesh(P, texture, blend, x, y, size) {
  const shader = P.Shader.from({
    gl: { vertex, fragment, name: "crater-soil" },
    resources: { uSoil: texture.source, lighting: blend },
  });
  const geometry = new P.Geometry({
    attributes: {
      aPosition: { buffer: new Float32Array([x,y, x+size,y, x+size,y+size, x,y+size]), format: "float32x2" },
      aUV: { buffer: new Float32Array([0,0, 1,0, 1,1, 0,1]), format: "float32x2" },
    },
    indexBuffer: new Uint16Array([0,1,2, 0,2,3]),
  });
  return new P.Mesh({ geometry, shader, texture });
}
