import { composite, emitLights } from "./night_emit.js";

const vs = `#version 300 es
layout(location=0) in vec4 source;
layout(location=1) in vec4 shape;
layout(location=2) in vec4 spec;
uniform vec2 size;
flat out vec4 lamp;
flat out vec4 info;
flat out vec4 parameters;
out vec2 q;
void main(){
 vec2 corner=vec2(float(gl_VertexID&1),float(gl_VertexID>>1));
 if(spec.x==0.){
   float d=corner.x*source.z;
   q=d*shape.xy+vec2(shape.y,-shape.x)*((2.*corner.y-1.)*(shape.w+shape.z*d));
 }else q=(2.*corner-1.)*source.z*vec2(1.,shape.w);
 lamp=source;info=shape;parameters=spec;
 gl_Position=vec4((source.xy+q+.5)/size*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
}`;
const fs = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D blockers;
flat in vec4 lamp;
flat in vec4 info;
flat in vec4 parameters;
in vec2 q;
out vec4 color;
void main(){
 int kind=int(parameters.x);
 float power=lamp.w;
 if(kind==0){
   float d=dot(q,info.xy),t=d/lamp.z;
   float s=dot(q,vec2(info.y,-info.x))/(info.w+info.z*d);
   float f=max(0.,1.-s*s);
   power*=f*f*f*(1.-t*t)*(1.-t*t)*smoothstep(0.,info.w,d)/(1.+.65*t);
 }else{
   vec2 v=q/(lamp.z*vec2(1.,info.w));
   float rr=dot(v,v),f=max(0.,1.-rr);
   power*=f*f*((kind==2)?1./(1.+5.*rr):f);
 }
 if(power<.0005)discard;
 int end=int(parameters.z);
 for(int i=int(parameters.y);i<end;i++){
   ivec2 p=ivec2((i&511)*2,i>>9);
   vec4 a=texelFetch(blockers,p,0);
   if(a.z<0.){
     // Intersect the source-to-fragment segment with the projected smoke.
     vec2 radius=vec2(-a.z,a.w);
     vec2 center=a.xy/radius, ray=q/radius;
     float lengthSquared=dot(ray,ray);
     if(lengthSquared<.00001)continue;
     float mid=dot(center,ray)/lengthSquared;
     float side=ray.x*center.y-ray.y*center.x;
     float chord=lengthSquared-side*side;
     if(chord<=0.)continue;
     float halfWidth=sqrt(chord)/lengthSquared;
     float through=max(0.,min(1.,mid+halfWidth)-max(0.,mid-halfWidth));
     power*=exp(-1.9*through*sqrt(lengthSquared));
     continue;
   }
   float t=dot(q,a.xy);
   if(t<=a.z||t>=a.w)continue;
   vec4 b=texelFetch(blockers,p+ivec2(1,0),0);
   float u=dot(q,vec2(a.y,-a.x));
   float w=5.6+b.z*(t-a.z);
   float cover=smoothstep(-w,w,u-t*b.x)-smoothstep(-w,w,u-t*b.y);
   power*=1.-b.w*cover*smoothstep(0.,14.,t-a.z)*smoothstep(0.,16.,a.w-t);
 }
 color=vec4(kind<=1?power:0.,kind==2?power:0.,kind==3?power:0.,0.);
}`;
const quad = `#version 300 es
out vec2 tex;
void main(){
 tex=vec2(float(gl_VertexID&1),float(gl_VertexID>>1))*2.;
 gl_Position=vec4(tex*2.-1.,0.,1.);
}`;
const grade = `#version 300 es
precision highp float;
uniform highp sampler2D base;
uniform float darkness;
uniform highp sampler2D layers;
uniform float scale;
in vec2 tex;
out vec4 color;
${composite}
void main(){
 vec3 raw=texture(base,tex).rgb;
 vec3 light=texture(layers,tex).rgb*scale;
 color=vec4(mix(raw,grade(raw,light,tex),darkness),1.);
}`;

// A vertex fetch samples the light field once per dust mote, with no CPU readback.
const dustVS = `#version 300 es
precision highp float;
uniform highp sampler2D layers;
uniform float scale;
uniform float ms;
uniform float density;
flat out float intensity;
// Seed by mote so paths stay continuous and repeat at the same visual time.
float random01(uint seed){
 seed ^= seed >> 16u;
 seed *= 0x7feb352du;
 seed ^= seed >> 15u;
 seed *= 0x846ca68bu;
 seed ^= seed >> 16u;
 return float(seed >> 8u) / 16777216.;
}
void main(){
 uint id=uint(gl_VertexID)*8u+1u;
 vec2 dim=vec2(textureSize(layers,0));
 vec2 origin=vec2(random01(id),random01(id+1u))*dim;
 vec2 drift=vec2(mix(-4.,10.,random01(id+2u)),mix(-3.,3.,random01(id+3u)));
 float phase=random01(id+4u)*6.283185;
 float t=ms*.001;
 float sway=t*mix(.4,1.2,random01(id+5u))+phase;
 vec2 pos=mod(origin+t*drift+vec2(2.*cos(sway),4.*sin(sway)),dim);
 vec2 tc=vec2(pos.x,dim.y-pos.y)/dim;
 vec2 energy=textureLod(layers,tc,0.).rg*scale;
 intensity=dot(energy,vec2(.46,.39))*.5*(.56+.44*sin(t*mix(2.,5.,random01(id+6u))+phase));
 gl_Position=vec4(tc*2.-1.,0.,1.);
 gl_PointSize=mix(2.,4.,random01(id+7u))*density;
}`;
const dustFS = `#version 300 es
precision highp float;
flat in float intensity;
out vec4 color;
void main(){
 vec2 p=gl_PointCoord*2.-1.;
 float f=max(0.,1.-dot(p,p));
 color=vec4(vec3(1.,.729,.353)*intensity*f*f*f,0.);
}`;

export function makeNight(g) {
  const clean = [];
  const destroy = () => {
    while (clean.length) clean.pop()();
  };
  try {
    return build(g, clean, destroy);
  } catch (error) {
    destroy();
    throw error;
  }
}

function build(g, clean, destroy) {
  // RGBA8 with scaled energy remains blendable on WebGL2 devices without
  // floating-point render targets. Overexposed highlights saturate earlier.
  const hdr = g.getExtension("EXT_color_buffer_float") || g.getExtension("EXT_color_buffer_half_float");
  const scale = hdr ? 1 : 8;

  function own(obj, fn) {
    if (!obj) throw Error("Night lighting allocation failed");
    clean.push(() => fn.call(g, obj));
    return obj;
  }
  function program(v, f) {
    const p = own(g.createProgram(), g.deleteProgram);
    for (const [type, src] of [
      [g.VERTEX_SHADER, v],
      [g.FRAGMENT_SHADER, f],
    ]) {
      const s = own(g.createShader(type), g.deleteShader);
      g.shaderSource(s, src);
      g.compileShader(s);
      if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw Error(g.getShaderInfoLog(s));
      g.attachShader(p, s);
    }
    g.linkProgram(p);
    if (!g.getProgramParameter(p, g.LINK_STATUS)) throw Error(g.getProgramInfoLog(p));
    return p;
  }
  const dust = program(dustVS, dustFS),
    dustScale = g.getUniformLocation(dust, "scale"),
    clock = g.getUniformLocation(dust, "ms"),
    density = g.getUniformLocation(dust, "density");
  g.useProgram(dust);
  g.uniform1i(g.getUniformLocation(dust, "layers"), 1);
  const draw = program(vs, fs),
    finish = program(quad, grade),
    darkness = g.getUniformLocation(finish, "darkness");
  const T = g.TEXTURE_2D;
  function texture() {
    const t = own(g.createTexture(), g.deleteTexture);
    g.bindTexture(T, t);
    g.texParameteri(T, g.TEXTURE_MIN_FILTER, g.NEAREST);
    g.texParameteri(T, g.TEXTURE_MAG_FILTER, g.NEAREST);
    return t;
  }
  g.activeTexture(g.TEXTURE0);
  const scene = texture(),
    light = texture(),
    shadow = texture();
  g.texStorage2D(T, 1, g.RGBA32F, 1024, 256);

  const copy = own(g.createFramebuffer(), g.deleteFramebuffer);
  const target = own(g.createFramebuffer(), g.deleteFramebuffer);
  const vao = own(g.createVertexArray(), g.deleteVertexArray);
  const buf = own(g.createBuffer(), g.deleteBuffer);
  g.bindVertexArray(vao);
  g.bindBuffer(g.ARRAY_BUFFER, buf);
  for (let i = 0; i < 3; i++) {
    g.enableVertexAttribArray(i);
    g.vertexAttribPointer(i, 4, g.FLOAT, false, 48, i * 16);
    g.vertexAttribDivisor(i, 1);
  }
  g.useProgram(draw);
  const size = g.getUniformLocation(draw, "size");
  g.uniform1i(g.getUniformLocation(draw, "blockers"), 0);
  g.useProgram(finish);
  g.uniform1f(g.getUniformLocation(finish, "scale"), scale);
  g.uniform1i(g.getUniformLocation(finish, "base"), 0);
  g.uniform1i(g.getUniformLocation(finish, "layers"), 1);
  let oldW,
    oldH,
    oldWidth,
    oldHeight,
    count = 0,
    n = 0,
    query;
  const data = new Float32Array(16384 * 12),
    occ = new Float32Array(1024 * 256 * 4);
  function write(x, y, a, b, l, h, s, o) {
    if (n * 8 >= occ.length) return false;
    const k = n * 8;
    occ[k] = x;
    occ[k + 1] = y;
    occ[k + 2] = a;
    occ[k + 3] = b;
    occ[k + 4] = l;
    occ[k + 5] = h;
    occ[k + 6] = s;
    occ[k + 7] = o;
    n++;
  }
  function emit(kind, x, y, r, p, u, v, spread, aspect, id, height) {
    // A dense scene can exceed staging capacity. Drop excess lights or
    // remaining blockers instead of failing the frame or indexing stale data.
    if (count * 12 >= data.length) return;
    const k = count * 12,
      start = n;
    if (n * 8 < occ.length && (kind === 0 || kind === 2)) query(x, y, r, id, u, v, spread, height, write);
    data[k] = x;
    data[k + 1] = y;
    data[k + 2] = r;
    data[k + 3] = p / scale;
    data[k + 4] = u;
    data[k + 5] = v;
    data[k + 6] = spread;
    data[k + 7] = aspect;
    data[k + 8] = kind;
    data[k + 9] = start;
    data[k + 10] = n;
    count++;
  }
  return {
    destroy,
    render(r, state, time) {
      // Projected emitters are measured in CSS pixels. The world copy uses
      // physical pixels, while the light map stays at half CSS resolution.
      const w = g.drawingBufferWidth,
        h = g.drawingBufferHeight;
      const { width, height } = r.app.renderer.screen;
      if (!w || !h || !width || !height) return;
      const W = Math.ceil(width / 2),
        H = Math.ceil(height / 2);
      n = count = 0;
      query = state.blockers;
      emitLights(r, state, time, W, H, emit);
      query = null;
      g.bindFramebuffer(g.FRAMEBUFFER, null);
      g.activeTexture(g.TEXTURE0);
      if (oldW !== w || oldH !== h || oldWidth !== width || oldHeight !== height) {
        g.bindTexture(T, scene);
        g.texImage2D(T, 0, g.RGBA8, w, h, 0, g.RGBA, g.UNSIGNED_BYTE, null);
        g.bindFramebuffer(g.FRAMEBUFFER, copy);
        g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, T, scene, 0);
        if (g.checkFramebufferStatus(g.FRAMEBUFFER) !== g.FRAMEBUFFER_COMPLETE) throw Error("night scene buffer");
        g.bindTexture(T, light);
        g.texImage2D(T, 0, hdr ? g.RGBA16F : g.RGBA8, W, H, 0, g.RGBA, hdr ? g.HALF_FLOAT : g.UNSIGNED_BYTE, null);
        g.bindFramebuffer(g.FRAMEBUFFER, target);
        g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, T, light, 0);
        if (g.checkFramebufferStatus(g.FRAMEBUFFER) !== g.FRAMEBUFFER_COMPLETE) throw Error("light buffer");
        g.bindFramebuffer(g.FRAMEBUFFER, null);
        oldW = w;
        oldH = h;
        oldWidth = width;
        oldHeight = height;
      }
      g.disable(g.DEPTH_TEST);
      g.disable(g.STENCIL_TEST);
      g.disable(g.CULL_FACE);
      g.disable(g.SCISSOR_TEST);
      g.colorMask(true, true, true, true);
      g.bindFramebuffer(g.DRAW_FRAMEBUFFER, copy);
      g.blitFramebuffer(0, 0, w, h, 0, 0, w, h, g.COLOR_BUFFER_BIT, g.NEAREST);
      g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, false);
      g.bindTexture(T, shadow);
      if (n) g.texSubImage2D(T, 0, 0, 0, 1024, Math.ceil(n / 512), g.RGBA, g.FLOAT, occ);
      g.bindFramebuffer(g.FRAMEBUFFER, target);
      g.viewport(0, 0, W, H);
      g.clearColor(0, 0, 0, 0);
      g.clear(g.COLOR_BUFFER_BIT);
      g.enable(g.BLEND);
      g.blendEquation(g.FUNC_ADD);
      g.blendFunc(g.ONE, g.ONE);
      g.useProgram(draw);
      g.uniform2f(size, width / 2, height / 2);
      g.bindVertexArray(vao);
      g.bindBuffer(g.ARRAY_BUFFER, buf);
      if (count) {
        g.bufferData(g.ARRAY_BUFFER, data, g.STREAM_DRAW, 0, count * 12);
        g.drawArraysInstanced(g.TRIANGLE_STRIP, 0, 4, count);
      }
      g.bindVertexArray(null);
      g.disable(g.BLEND);
      g.bindFramebuffer(g.FRAMEBUFFER, null);
      g.viewport(0, 0, w, h);
      g.bindTexture(T, scene);
      g.activeTexture(g.TEXTURE1);
      g.bindTexture(T, light);
      g.useProgram(finish);
      g.uniform1f(darkness, state.darkness);
      g.drawArrays(g.TRIANGLES, 0, 3);
      g.enable(g.BLEND);
      g.useProgram(dust);
      g.uniform1f(dustScale, scale * state.darkness);
      g.uniform1f(clock, time);
      g.uniform1f(density, w / width);
      g.drawArrays(g.POINTS, 0, 300);
      g.disable(g.BLEND);
      g.bindTexture(T, null);
      g.activeTexture(g.TEXTURE0);
      g.bindTexture(T, null);
    },
  };
}
