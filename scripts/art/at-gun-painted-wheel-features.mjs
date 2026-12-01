export function tires(cell,angle,cleanThinConnections=false,maxShade=65){
 const n=cell.w,mask=new Uint8Array(n*n),seen=new Uint8Array(n*n),components=[];
 for(let p=0;p<mask.length;p++){const[r,g,b,a]=cell.rgba.subarray(p*4,p*4+4);if(a>180&&Math.max(r,g,b)<maxShade&&Math.max(r,g,b)-Math.min(r,g,b)<25)mask[p]=1;}
 // Thin dark outlines/handles can join a tire to a distant foot. A 5px
 // morphological opening separates those connections before feature measurement.
 if(cleanThinConnections){
  const eroded=new Uint8Array(mask.length),opened=new Uint8Array(mask.length);
  for(let y=2;y<n-2;y++)for(let x=2;x<n-2;x++){
   let keep=true;for(let dy=-2;dy<=2&&keep;dy++)for(let dx=-2;dx<=2;dx++)if(!mask[(y+dy)*n+x+dx]){keep=false;break;}
   if(keep)eroded[y*n+x]=1;
  }
  for(let y=2;y<n-2;y++)for(let x=2;x<n-2;x++)if(eroded[y*n+x])for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)opened[(y+dy)*n+x+dx]=1;
  mask.set(opened);
 }
 for(let start=0;start<mask.length;start++)if(mask[start]&&!seen[start]){
  const pixels=[start];seen[start]=1;for(let k=0;k<pixels.length;k++){
   const p=pixels[k],x=p%n,y=Math.floor(p/n);
   for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const xx=x+dx,yy=y+dy,j=yy*n+xx;if(xx>=0&&yy>=0&&xx<n&&yy<n&&mask[j]&&!seen[j]){seen[j]=1;pixels.push(j);}}
  }
  if(pixels.length<cell.w*cell.w*.002)continue;
  const xs=pixels.map(p=>p%n),ys=pixels.map(p=>Math.floor(p/n));
  const bounds=[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
  let u=[Math.cos(angle)*Math.sin(55*Math.PI/180),Math.sin(angle)];const length=Math.hypot(...u);u=u.map(v=>v/length);
  const sorted=pixels.map(p=>({point:[p%n,Math.floor(p/n)],distance:(p%n)*u[0]+Math.floor(p/n)*u[1]})).sort((a,b)=>a.distance-b.distance);
  components.push({area:pixels.length,center:[(bounds[0]+bounds[2])/2,(bounds[1]+bounds[3])/2],bounds,majorAxisDirection:u,diameter:sorted.at(-1).distance-sorted[0].distance,majorAxisEndpoints:[sorted[0].point,sorted.at(-1).point]});
 }
 const expectedAspect=(Math.abs(Math.cos(angle))+.25*Math.abs(Math.sin(angle)))/(Math.hypot(Math.sin(angle)*Math.sin(55*Math.PI/180),Math.cos(55*Math.PI/180))+.25*Math.abs(Math.cos(angle))*Math.sin(55*Math.PI/180));
 const pair=components.filter(p=>{const aspect=(p.bounds[2]-p.bounds[0]+1)/(p.bounds[3]-p.bounds[1]+1);return p.diameter>=cell.w*.08&&p.diameter<=cell.w*.27&&aspect/expectedAspect>.55&&aspect/expectedAspect<2.5;}).sort((a,b)=>b.area-a.area).slice(0,2);
 if(pair.length!==2||pair.some(p=>p.diameter<cell.w*.08||p.diameter>cell.w*.35)){if(!cleanThinConnections)return tires(cell,angle,true,maxShade);throw Error('Wheel feature detection failed');}
 for(const feature of pair)feature.thinConnectionsRemoved=cleanThinConnections;
 return pair;
}
