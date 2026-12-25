// Render-only wind. Rain samples this wave at touchdown, blades at the current time.
export const GUST_GLSL = `
float gustAt(vec2 p, float t) {
  float w=t-p.x*.00138-p.y*.00023;
  float pulse=sin(w*1.24+.45*sin(w*.57)+.14*sin(p.y*.009));
  return smoothstep(-.15,.98,pulse)*(.91+.09*cos(.73*w));
}`;

// World-space impact cells shared by airborne drops and the water material.
export const IMPACT_GLSL = `
const vec2 rainCell = vec2(40.,32.);
const vec2 rainOffset = vec2(18.53,7.52);
vec3 rainHash(vec2 x) {
  vec3 h=fract(x.xyx*vec3(.1031,.1030,.0973));
  h+=dot(h,h.yzx+33.33);
  return fract((h.xxy+h.yzz)*h.zyx);
}
vec2 rainCycle(vec2 cell, float t) {
  vec3 h=rainHash(cell);
  float frequency=1.1+h.y*.52;
  return vec2(t*frequency+h.x,frequency);
}
vec3 rainSeed(vec2 cell, float cycle) {
  return rainHash(cell+cycle*13.13);
}`;

export function waterRain(weather) {
  if (weather !== "rain" && weather !== "storm") return "";
  return `${IMPACT_GLSL}
float impact(vec2 p) {
  vec2 cell=floor(p);
  float clock=rainCycle(cell,uTime).x;
  float age=fract(clock);
  vec3 seed=rainSeed(cell,floor(clock));
  vec2 d=(fract(p)-.5-(seed.xy-.5)*.50)*rainCell;
  d.y*=1.5;
  float delta=length(d)-(.48+(10.-3.*age)*age)*(.8+.4*seed.z);
  float ring=1.-smoothstep(.13,1.05,abs(delta));
  float rim=1.-smoothstep(.1,1.,abs(delta+1.));
  float bead=(1.-smoothstep(.3,1.6,length(d+vec2(0.,3.*sin(15.*age)))))*(1.-smoothstep(.07,.2,age));
  return ((ring-.44*rim)*.53+bead*.78)*(1.-age)*(1.-age);
}
vec3 rainLight(vec2 p, float shore) {
  p/=rainCell;
  float drops=impact(p)${weather === "storm" ? "+impact(p+rainOffset)*.69" : ""};
  return vec3(.76,.91,1.)*drops*smoothstep(0.,9.,shore);
}`;
}
