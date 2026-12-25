import { GUST_GLSL, IMPACT_GLSL } from "./weather.js";

// Bound vertex work even at overview zoom. At wide zooms sample a stable
// subset of the same world cells, leaving room for drops blown in from outside.
const COLS = 52, ROWS = 44;
function rainGeometry(P, storm) {
  const coords = [], cells = [], indices = [];
  for (let z = 0; z < (storm ? 2 : 1); z++) {
    for (let y = -1; y < ROWS - 1; y++) {
      for (let x = -1; x < COLS - 1; x++) {
        const k = coords.length / 2;
        for (let j = 0; j < 4; j++) cells.push(x, y, z);
        coords.push(-1, 0, 1, 0, -1, 1, 1, 1);
        indices.push(k, k+1, k+2, k+1, k+3, k+2);
      }
    }
  }
  return new P.Geometry({
    attributes: {
      aPosition: { buffer: new Float32Array(coords), format: "float32x2" },
      aCell: { buffer: new Float32Array(cells), format: "float32x3" },
    },
    indexBuffer: new Uint16Array(indices),
  });
}

function vertex(storm) {
  return `#version 300 es
precision highp float;
in vec2 aPosition;
in vec3 aCell;
uniform mat3 uProjectionMatrix, uWorldTransformMatrix, uTransformMatrix;
uniform vec4 uClock,uView;
uniform vec2 uTilt;
uniform float uIntensity;
out vec4 shade;
${IMPACT_GLSL}
${storm ? GUST_GLSL : ""}
void main(){
  vec2 offset=aCell.z*rainOffset;
  float zoom=uClock.w;
  vec2 sheet=uView.zw*(uTilt.y>0. ? 2. : 1.);
  vec2 stride=max(vec2(1.),ceil((sheet/zoom+vec2(310.,380.))/(rainCell*vec2(${COLS-3}.,${ROWS-3}.))));
  vec2 cell=(floor((uView.xy/rainCell+offset)/stride)+aCell.xy)*stride;
  vec2 cycle=rainCycle(cell,uClock.z);
  float age=fract(cycle.x), hit=step(age,.135);
  // A short splash uses the last impact, then the next drop falls into place.
  vec3 seed=rainSeed(cell,floor(cycle.x)+1.-hit);
  vec2 land=(cell+.5+(seed.xy-.5)*.50-offset)*rainCell;
  float gust=${storm ? "gustAt(land,uClock.z+(1.-age)/cycle.y)" : "0."};
  vec2 axis=vec2(${storm ? ".16+.63*gust" : "0."},1.);
  float height=(1.-age)*(240.+seed.z*115.);
  vec2 p=land-height*axis;
  float strength=(.36+.27*seed.z+.115*gust)*smoothstep(.23,.65,age);
  if(hit>.5){
    p=land;
    strength=(1.-age/.135)*(.45+.34*seed.z);
  }
  vec2 screen=(p-uView.xy)*zoom;
  // Tilted cameras draw a double-sized sheet. Match the screen homography
  // so the falloff stays aligned with the viewport and pointer.
  if(uTilt.y>0.){
    vec2 delta=screen-uView.zw;
    screen=.5*uView.zw+delta*vec2(1.,uTilt.x)/max(.01,1.-delta.y*uTilt.y);
  }
  float edge=smoothstep(.28,.97,length(2.*screen/uView.zw-1.));
  float focus=smoothstep(.04,.20,length(screen-uClock.xy)/uView.w);
  float weight=edge*focus;
  float opacity=min(1.,strength*mix(.34,1.65,weight));
  shade=vec4(aPosition,opacity*uIntensity,hit);
  if(hit>.5){
    p+=vec2(aPosition.x*3.6,(aPosition.y-.5)*4.5);
  } else {
    float len=${storm ? "10.+9.*seed.z+6.*gust" : "5.+6.*seed.z"};
    float halfWidth=(.93+.37*seed.z)*(1.+.32*weight);
    len*=1.+.85*weight;
    p+=vec2(aPosition.x*halfWidth/zoom,0.)-aPosition.y*len*axis;
  }
  gl_Position=vec4((uProjectionMatrix*uWorldTransformMatrix*uTransformMatrix*vec3(p,1.)).xy,0.,1.);
}`;
}

const fragment = `#version 300 es
precision highp float;
in vec4 shade;
out vec4 finalColor;
void main(){
  float a=(1.-abs(shade.x))*(1.-shade.y)*smoothstep(0.,.10,shade.y);
  if(shade.w>.5){
    vec2 q=vec2(abs(shade.x),shade.y);
    a=max(0.,1.-length((q-vec2(.2,.46))*vec2(4.,4.)));
    a+=.44*max(0.,1.-length((q-vec2(.51,.31))*vec2(6.,6.)));
  }
  finalColor=vec4(.95,.978,1.,1.)*(a*shade.z);
}`;

export function createRain(P, owner) {
  const { width, height, tileSize, weather } = owner._map;
  const storm = weather === "storm";
  const film = new P.Graphics().rect(0, 0, width * tileSize, height * tileSize)
    .fill(storm ? { color: 0x233956, alpha: .255 } : { color: 0x304158, alpha: .145 });
  owner.layers.doodadUnderstory.addChild(film);
  const shadows = [owner.layers.unitShadows, owner.layers.buildingShadows];
  const alphas = shadows.map(layer => layer.alpha);
  for (const layer of shadows) layer.alpha *= .55;
  const geometry = rainGeometry(P, storm);
  const clock = new Float32Array(4), view = new Float32Array(4);
  const tilt = new Float32Array(2);
  const uniforms = new P.UniformGroup({
    uIntensity: { value: 1, type: "f32" },
    uTilt: { value: tilt, type: "vec2<f32>" },
    uClock: { value: clock, type: "vec4<f32>" },
    uView: { value: view, type: "vec4<f32>" },
  });
  const shader = P.Shader.from({
    gl: { vertex: vertex(storm), fragment, name: storm ? "storm" : "rain" },
    resources: { weather: uniforms },
  });
  const mesh = new P.Mesh({ geometry, shader });
  // Keep rain legible after the night composite but beneath models and bars.
  if (owner._night || owner._cycleNight) owner.world.addChildAt(mesh, owner.world.getChildIndex(owner.layers.units));
  else owner.layers.doodadUnderstory.addChild(mesh);
  return {
    cursor: null,
    setWeather(intensity, darkness) {
      mesh.visible = film.visible = intensity > 0;
      film.alpha = uniforms.uniforms.uIntensity = intensity;
      shadows.forEach((layer, i) => { layer.alpha = alphas[i] * (1 - .45 * intensity) * (1 - darkness); });
    },
    update(ms) {
      const { width, height } = owner.app.screen;
      const zoom = owner.world.scale.x;
      const angle = (owner._mapTiltDegrees || 0) * Math.PI / 180;
      tilt[0] = Math.cos(angle);
      tilt[1] = Math.sin(angle) / (3 * Math.max(1, height));
      view[0] = -owner.world.x / zoom;
      view[1] = -owner.world.y / zoom;
      view[2] = width;
      view[3] = height;
      clock[0] = this.cursor?.x ?? -height;
      clock[1] = this.cursor?.y ?? -height;
      clock[2] = ms / 1000;
      clock[3] = zoom;
    },
    destroy() {
      shadows.forEach((layer, i) => { layer.alpha = alphas[i]; });
      film.destroy();
      mesh.destroy();
      geometry.destroy(true);
      shader.destroy();
    },
  };
}
