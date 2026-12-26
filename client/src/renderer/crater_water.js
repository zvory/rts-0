import { waterRain } from "./weather.js";
import { FILL_SECONDS, lastRainTick } from "./weather_cycle.js";
import { TICK_HZ } from "../config.js";

// Limit standing water to the lower half of the bowl.
export const WATERLINE = 0.5;

// Pack only occupied 16px squares. One instanced draw per 256 squares,
// with no per-crater traversal or texture updates as the water rises.
const BLOCK = 16, SIDE = 256, CAPACITY = (SIDE / BLOCK) ** 2;
const vertex = `#version 300 es
precision highp float;
in vec2 aPosition;
in vec4 aBlock;
uniform mat3 uProjectionMatrix, uWorldTransformMatrix, uTransformMatrix;
out vec2 world, uv;
void main(){
  world=aBlock.xy+aPosition;
  uv=(aBlock.zw+aPosition)/${SIDE}.;
  gl_Position=vec4((uProjectionMatrix*uWorldTransformMatrix*uTransformMatrix*vec3(world,1.)).xy,0.,1.);
}`;

function fragment(weather) {
  return `#version 300 es
precision highp float;
in vec2 world, uv;
uniform sampler2D uDepth;
uniform float uTime, uRain, uTick, uLevel;
out vec4 finalColor;
${waterRain(weather)}
void main(){
  vec4 data=texture(uDepth,uv);
  if(data.r==0.) discard;
  float born=dot(round(data.gba*255.),vec3(1.,256.,65536.));
  float fill=min(uLevel,clamp((uTick-born)/${FILL_SECONDS * TICK_HZ}.,0.,1.));
  float depth=data.r-1.+${WATERLINE}*fill;
  if(depth<=0.) discard;
  vec2 p=floor(world);
  float grain=rainHash(p).z;
  // Soft broken reflections over brown silt. Keep the thin edges translucent.
  vec2 q=p*vec2(.095,.19);
  vec2 cell=floor(q), t=smoothstep(vec2(0.),vec2(1.),fract(q));
  float sky=mix(mix(rainHash(cell).x,rainHash(cell+vec2(1.,0.)).x,t.x),
                mix(rainHash(cell+vec2(0.,1.)).x,rainHash(cell+1.).x,t.x),t.y);
  float glint=rainHash(floor(p*vec2(.26,1.))).y;
  // Tan silt in the shallows, olive mud beneath a broken sky reflection.
  float reflection=smoothstep(0.,.105,depth)*(.07+.45*sky);
  vec3 mud=mix(vec3(.33,.247,.147),vec3(.196,.197,.102),smoothstep(.0,.29,depth));
  vec3 water=mix(mud,vec3(.438,.432,.334),reflection);
  water+=.025*(grain-.5)+.18*smoothstep(.74,1.,glint)*reflection*(.45+.8*grain);
  if(uRain>0.) {
    // Fine secondary drops also reach small mortar pools between the main streaks.
    water+=vec3(1.,.90,.69)*uRain*(rainLight(world,depth*64.)+.85*rainLight(world*2.25,depth*64.));
  }
  float alpha=.86*smoothstep(0.,.083,depth);
  finalColor=vec4(water*alpha,alpha);
}`;
}

function makePage(P, parent, uniforms, weather) {
  const pixels = new Uint8Array(SIDE * SIDE * 4);
  const source = new P.BufferImageSource({
    resource: pixels, width: SIDE, height: SIDE, format: "rgba8unorm",
    alphaMode: "no-premultiply-alpha", scaleMode: "nearest",
  });
  const shader = P.Shader.from({
    gl: { vertex, fragment: fragment(weather), name: "crater-water" },
    resources: { uDepth: source, puddles: uniforms },
  });
  const blocks = new Float32Array(CAPACITY * 4);
  const buffer = new P.Buffer({ data: blocks, usage: P.BufferUsage.VERTEX | P.BufferUsage.COPY_DST });
  const geometry = new P.Geometry({
    attributes: {
      aPosition: { buffer: new Float32Array([0,0, BLOCK,0, BLOCK,BLOCK, 0,BLOCK]), format: "float32x2" },
      aBlock: { buffer, format: "float32x4", instance: true, stride: 16 },
    },
    indexBuffer: new Uint16Array([0,1,2, 0,2,3]),
  });
  const mesh = new P.Mesh({ geometry, shader });
  parent.addChild(mesh);
  return { pixels, source, blocks, buffer, geometry, shader, mesh, count: 0 };
}

export class CraterWater {
  pages = [];
  slots = new Map();
  dirty = new Set();

  constructor(P, parent, weather) {
    this.P = P;
    this.weather = weather;
    this.container = new P.Container();
    parent.addChild(this.container);
    this.uniforms = new P.UniformGroup({
      uTime: { value: 0, type: "f32" }, uTick: { value: 0, type: "f32" },
      uRain: { value: 0, type: "f32" }, uLevel: { value: 0, type: "f32" },
    });
  }

  stamp(x, y, depth, tick) {
    const bx = x & -BLOCK, by = y & -BLOCK;
    const key = by * 65536 + bx;
    let slot = this.slots.get(key);
    if (!slot) {
      let page = this.pages.at(-1);
      if (!page || page.count === CAPACITY) {
        page = makePage(this.P, this.container, this.uniforms, this.weather);
        this.pages.push(page);
      }
      const u = page.count * BLOCK % SIDE;
      const v = Math.floor(page.count * BLOCK / SIDE) * BLOCK;
      page.blocks.set([bx, by, u, v], page.count++ * 4);
      slot = { page, offset: (v - by) * SIDE + u - bx };
      this.slots.set(key, slot);
    }
    const pixels = slot.page.pixels;
    const i = (slot.offset + y * SIDE + x) * 4;
    // A later impact can deepen a pool without draining its existing floor.
    if (!pixels[i]) {
      pixels[i+1] = tick;
      pixels[i+2] = tick >> 8;
      pixels[i+3] = tick >> 16;
    }
    pixels[i] = Math.round(depth * 255);
    this.dirty.add(slot.page);
  }

  flush() {
    for (const page of this.dirty) {
      page.source.update();
      page.geometry.instanceCount = page.count;
      page.buffer.update();
    }
    this.dirty.clear();
  }

  update(ms, tick, rain, level) {
    this.container.visible = level > 0;
    const u = this.uniforms.uniforms;
    u.uTime = ms / 1000;
    u.uTick = lastRainTick(tick, rain, level);
    u.uRain = rain;
    u.uLevel = level;
  }

  destroy() {
    for (const page of this.pages) {
      page.mesh.destroy();
      page.geometry.destroy(true);
      page.shader.destroy();
      page.source.destroy();
    }
    this.container.destroy();
  }
}
