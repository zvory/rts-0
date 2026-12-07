// Semantic color candidates only select measurement pixels; never modify source RGBA.
export function bodyLandmarks(rgba,w,h){
 const components=predicate=>{const seen=new Uint8Array(w*h),parts=[];for(let p=0;p<w*h;p++){if(seen[p]||!predicate(p))continue;const a=[p];seen[p]=1;for(let i=0;i<a.length;i++){const q=a[i],x=q%w,y=Math.floor(q/w);for(const n of [x?q-1:-1,x+1<w?q+1:-1,y?q-w:-1,y+1<h?q+w:-1])if(n>=0&&!seen[n]&&predicate(n)){seen[n]=1;a.push(n);}}parts.push(a);}return parts.sort((a,b)=>b.length-a.length);};
 const color=p=>rgba.subarray(p*4,p*4+4),xy=p=>[p%w,Math.floor(p/w)];
 const hair=components(p=>{const [r,g,b,a]=color(p);return p/w<h*.60&&a>160&&r<135&&g<120&&b<115&&Math.max(r,g,b)-Math.min(r,g,b)<62&&b<g*1.17&&r>g*.88;})[0];
 const cloth=components(p=>{const [r,g,b,a]=color(p);return a>150&&r>g*1.35&&b>g*1.15&&r>75;})[0];
 if(!hair||!cloth||hair.length<15||cloth.length<100)throw Error('No reliable hair/cloth landmark');
 const percentile=(a,t)=>a.slice().sort((a,b)=>a-b)[Math.floor((a.length-1)*t)];
 const crownY=percentile(hair.map(p=>xy(p)[1]),.015),crownXs=hair.filter(p=>xy(p)[1]<crownY+10).map(p=>xy(p)[0]);
 const pelvisY=percentile(cloth.map(p=>xy(p)[1]),.03),pelvisXs=cloth.filter(p=>xy(p)[1]<pelvisY+12).map(p=>xy(p)[0]);
 const clothBottom=percentile(cloth.map(p=>xy(p)[1]),.99),clothMinX=Math.min(...cloth.map(p=>xy(p)[0])),clothMaxX=Math.max(...cloth.map(p=>xy(p)[0]));
 const soleParts=components(p=>{const [x,y]=xy(p),[r,g,b,a]=color(p);return y>pelvisY+(clothBottom-pelvisY)*.55&&x>clothMinX-w*.15&&x<clothMaxX+w*.15&&a>160&&r>120&&g>100&&b>70&&r-b<85&&Math.max(r,g,b)-Math.min(r,g,b)<95;});
 const solePixels=soleParts.filter(part=>{const xs=part.map(p=>xy(p)[0]),ys=part.map(p=>xy(p)[1]),pw=Math.max(...xs)-Math.min(...xs)+1,ph=Math.max(...ys)-Math.min(...ys)+1;return part.length>=30&&pw>=w*.025&&ph>=5&&part.length/(pw*ph)>.24;}).flat();
 if(!solePixels.length)throw Error('No sole candidate');const soleY=percentile(solePixels.map(p=>xy(p)[1]),.99),soleXs=solePixels.filter(p=>xy(p)[1]>soleY-5).map(p=>xy(p)[0]);
 const crown=[percentile(crownXs,.5),crownY],pelvis=[percentile(pelvisXs,.5),pelvisY],sole=[percentile(soleXs,.5),soleY];
 if(soleY-crownY<30)throw Error('Invalid body span');return {crown,pelvis,sole,pivot:[pelvis[0],soleY],span:soleY-crownY,measurementOnly:true,selectedPixels:{hair,cloth,sole:solePixels},annotationUncertaintyPixels:10};
}
export function applyLandmarkOverride(landmarks,cell,override){
 if(!override)return landmarks;const l={...landmarks,...override,pivot:[landmarks.pelvis[0],override.sole[1]],span:override.sole[1]-landmarks.crown[1],manualOverride:true,selectedPixels:{...landmarks.selectedPixels,sole:[]}};const [x,y,w,h]=override.soleRegion;for(let v=y;v<Math.min(cell.h,y+h);v++)for(let u=x;u<Math.min(cell.w,x+w);u++){const p=v*cell.w+u,i=p*4;if(cell.rgba[i+3]>160&&cell.rgba[i]>120&&cell.rgba[i+1]>100)l.selectedPixels.sole.push(p);}return l;
}
