import FastNoiseLite, { NoiseType, FractalType, CellularDistanceFunction, CellularReturnType } from "./vendor/fast_noise_lite/FastNoiseLite.js";

// Actual upstream FastNoiseLite implementation, pinned MIT source + notice in vendor/.
// Composition: ridged multifractal displacement; Worley F2-F1 joint boundaries;
// noise-distorted strata (SideFX Heightfield Strata). See prototype research notes.
const clamp=x=>Math.max(0,Math.min(1,x));
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t);};
function generator(seed,type,frequency,fractal=FractalType.None,octaves=3) {
  const n=new FastNoiseLite(seed);n.SetNoiseType(type);n.SetFrequency(frequency);
  n.SetFractalType(fractal);n.SetFractalOctaves(octaves);n.SetFractalGain(.48);return n;
}
export function createCliffRockMaterial(worldWidth,maxHeight=80) {
  const ridge=generator(2718,NoiseType.Perlin,.09,FractalType.Ridged,3);
  const warp=generator(4049,NoiseType.Perlin,.026,FractalType.FBm,3);
  const cell=generator(811,NoiseType.Cellular,.065);
  cell.SetCellularDistanceFunction(CellularDistanceFunction.Euclidean);
  cell.SetCellularReturnType(CellularReturnType.Distance2Sub);cell.SetCellularJitter(.91);
  const grain=generator(1837,NoiseType.Perlin,.74);
  const step=.75,w=Math.ceil(worldWidth/step)+1,h=Math.ceil(maxHeight/step)+1;
  const relief=new Float32Array(w*h),joints=new Float32Array(w*h),layers=new Float32Array(w*h),tone=new Float32Array(w*h);
  for(let yy=0;yy<h;yy++) for(let xx=0;xx<w;xx++) {
    const x=xx*step,z=yy*step,n=warp.GetNoise(x,z),r=ridge.GetNoise(x+n*5,z*1.2);
    const jointGap=cell.GetNoise(x*.91+z*.33+n*6,z*1.52-x*.14)+1;
    const joint=(1-smooth(.014,.060,jointGap))*smooth(-.30,.22,warp.GetNoise(x+741,z+93));
    const strata=(z+x*.018+n*2.3)/7.3,phase=strata-Math.floor(strata);
    const bed=1-smooth(.025,.13,Math.abs(phase-.16));
    const ledge=smooth(.18,.31,phase)*(1-smooth(.68,.88,phase));
    const idx=yy*w+xx;
    relief[idx]=r*1.6+ledge*.9-bed*.5-joint*.65;
    joints[idx]=joint;layers[idx]=bed;tone[idx]=n;
  }
  const sample=(array,x,z)=>{
    x=Math.max(0,Math.min(w-1,x/step));z=Math.max(0,Math.min(h-1,z/step));
    const ix=Math.floor(x),iz=Math.floor(z),u=x-ix,v=z-iz,jx=Math.min(w-1,ix+1),jz=Math.min(h-1,iz+1);
    return (array[iz*w+ix]*(1-u)+array[iz*w+jx]*u)*(1-v)+(array[jz*w+ix]*(1-u)+array[jz*w+jx]*u)*v;
  };
  return {
    reliefAt:(x,z)=>sample(relief,x,z),
    jointAt:(x,z)=>sample(joints,x,z),
    bedAt:(x,z)=>sample(layers,x,z),
    toneAt:(x,z)=>sample(tone,x,z),
    grainAt:(x,z)=>grain.GetNoise(x,z),
  };
}

export function createCliffTopMaterial(preset) {
  const broad=generator(6191,NoiseType.Perlin,.035,FractalType.FBm,3);
  const chips=generator(137,NoiseType.Cellular,.22);
  chips.SetCellularDistanceFunction(CellularDistanceFunction.Euclidean);
  chips.SetCellularReturnType(CellularReturnType.Distance);chips.SetCellularJitter(.92);
  const seams=generator(1951,NoiseType.Cellular,.055);
  seams.SetCellularDistanceFunction(CellularDistanceFunction.Euclidean);
  seams.SetCellularReturnType(CellularReturnType.Distance2Sub);
  const fine=generator(3181,NoiseType.Perlin,.77);
  return (x,y,light)=>{
    const n=broad.GetNoise(x,y),grain=fine.GetNoise(x,y);
    const distance=chips.GetNoise(x+n*4,y*.87-n*3)+1;
    const pebble=(1-smooth(.14,.29,distance))*smooth(-.08,.22,broad.GetNoise(x+718,y+84));
    const seam=(1-smooth(.018,.052,seams.GetNoise(x,y)+1))*.20;
    let factor=(.77+light*.38)*(1+n*.27+grain*.16+pebble*.70*preset.grit-seam);
    if(preset.id==="slate-dust")factor*=1+Math.sin((x+y*.26)*.21+n*3)*.08;
    return preset.top.map((channel,i)=>Math.max(8,channel*factor+pebble*(i===2?8:11)));
  };
}
