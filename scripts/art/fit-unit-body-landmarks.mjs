// Uniform scale + translation only. Source points retain their relative geometry.
const mean=(points,key)=>{const total=points.reduce((s,p)=>s+p.weight,0);if(!(total>0))throw Error('No weighted body landmarks');return[0,1].map(a=>points.reduce((s,p)=>s+p[key][a]*p.weight,0)/total);};
const length=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
export function fitBodyLandmarks(points){
 if(points.length<4||!points.some(p=>/^(ankle|toe)/.test(p.name))||!points.some(p=>/^(elbow|shoulder|pelvis)/.test(p.name)))throw Error('Need upper body and visible foot landmarks, at least four points');
 for(const p of points)if(![...p.source,...p.target,p.weight].every(Number.isFinite)||p.weight<=0)throw Error('Invalid body landmark');
 const s=mean(points,'source'),t=mean(points,'target');let numerator=0,denominator=0;
 for(const p of points){const a=p.source.map((v,i)=>v-s[i]),b=p.target.map((v,i)=>v-t[i]);numerator+=p.weight*(a[0]*b[0]+a[1]*b[1]);denominator+=p.weight*(a[0]**2+a[1]**2);}
 const scale=numerator/denominator;if(!Number.isFinite(scale)||!(scale>0))throw Error('Invalid scale');
 const translation=t.map((v,i)=>v-scale*s[i]);
 const residuals=points.map(p=>({...p,actual:p.source.map((v,i)=>v*scale+translation[i]),error:length(p.target,p.source.map((v,i)=>v*scale+translation[i]))}));
 return{scale,translation,sourcePivot:translation.map(v=>-v/scale),residuals,rms:Math.sqrt(residuals.reduce((v,p)=>v+p.weight*p.error**2,0)/points.reduce((v,p)=>v+p.weight,0))};
}
export function calibrateSharedBodyScale(groups){
 // One actor scale from the preserved standing reference, with a fixed origin
 // offset per heading. Other headings can be fitted to that same actor.
 let numerator=0,denominator=0;
 const means=new Map();
 for(const [heading,points]of groups){const s=mean(points,'source'),t=mean(points,'target');means.set(heading,{s,t});for(const p of points){const a=p.source.map((v,i)=>v-s[i]),b=p.target.map((v,i)=>v-t[i]);numerator+=p.weight*(a[0]*b[0]+a[1]*b[1]);denominator+=p.weight*(a[0]**2+a[1]**2);}}
 const scale=numerator/denominator;if(!Number.isFinite(scale)||scale<=0)throw Error('Invalid reference scale');
 return{scale,origins:Object.fromEntries([...means].map(([h,{s,t}])=>[h,t.map((v,i)=>v-scale*s[i])]))};
}
