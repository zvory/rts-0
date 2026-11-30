// Authoring review only. These sheets are not runtime atlases or animation integration.
import fs from 'node:fs';
import crypto from 'node:crypto';
import {PNG} from 'pngjs';

const root=new URL('../client/assets/rigs/infantry-sixteen-authoring-v1/',import.meta.url);
const manifest=JSON.parse(fs.readFileSync(new URL('manifest.json',root)));
const check=process.argv.includes('--check');
const images=new Map();
function read(file){
 if(!images.has(file))images.set(file,PNG.sync.read(fs.readFileSync(new URL(file,root))));
 return images.get(file);
}
const mapping=(file,columns,rows,cell)=>({file,columns,rows,cell});
function reusedReferences(unit){
 if(unit==='machine_gunner')return [
  ...Array.from({length:8},(_,i)=>mapping('references/mg-carry-ne.png',4,4,i)),
  mapping('references/mg-ground-ne.png',2,2,0),mapping('references/mg-ground-ne.png',2,2,1),
  mapping('references/mg-half-prone-ne.png',1,1,0),
  mapping('references/mg-ground-ne.png',2,2,2),mapping('references/mg-ground-ne.png',2,2,3),
  ...Array.from({length:4},(_,i)=>mapping('references/mg-trench-ne.png',2,2,i)),
 ];
 return [
  ...Array.from({length:8},(_,i)=>mapping('references/panzerfaust-carry-sw.png',4,4,i)),
  ...Array.from({length:4},(_,i)=>mapping('references/panzerfaust-equip-sw.png',2,2,i)),
 ];
}
const smooth=(lo,hi,v)=>{const t=Math.max(0,Math.min(1,(v-lo)/(hi-lo)));return t*t*(3-2*t);};
// Match the preview's source-resolution cloth classification; preserve brass and skin.
const paintMask=(r,g,b)=>smooth(.008,.04,(b-g)/255)*smooth(.03,.10,(r-g)/255);
function cellData(ref){
 const src=read(ref.file),cx=ref.cell%ref.columns,cy=Math.floor(ref.cell/ref.columns);
 if(ref.cell<0||cy>=ref.rows)throw Error('Invalid source cell '+JSON.stringify(ref));
 const x0=Math.round(cx*src.width/ref.columns),y0=Math.round(cy*src.height/ref.rows);
 const w=Math.round((cx+1)*src.width/ref.columns)-x0,h=Math.round((cy+1)*src.height/ref.rows)-y0;
 const rgba=new Uint8Array(w*h*4);
 for(let y=0;y<h;y++)rgba.set(src.data.subarray(((y0+y)*src.width+x0)*4,((y0+y)*src.width+x0+w)*4),y*w*4);
 const neighbours=p=>{const x=p%w,y=Math.floor(p/w);return [x?p-1:-1,x+1<w?p+1:-1,y?p-w:-1,y+1<h?p+w:-1].filter(n=>n>=0);};
 const valid=(p,a)=>{const i=p*4;return rgba[i+3]>=a&&!(rgba[i]>180&&rgba[i+1]<100&&rgba[i+2]<110);};
 const seen=new Uint8Array(w*h);let core=[];
 for(let p=0;p<seen.length;p++){
  if(seen[p]||!valid(p,64))continue;
  const component=[p];seen[p]=1;
  for(let k=0;k<component.length;k++)for(const n of neighbours(component[k]))if(!seen[n]&&valid(n,64)){seen[n]=1;component.push(n);}
  if(component.length>core.length)core=component;
 }
 if(core.length<100)throw Error('Empty body '+JSON.stringify(ref));
 const body=[...core],mask=new Uint8Array(w*h);for(const p of body)mask[p]=1;
 for(let k=0;k<body.length;k++)for(const n of neighbours(body[k]))if(!mask[n]&&valid(n,8)){mask[n]=1;body.push(n);}
 let left=w,right=-1,top=h,bottom=-1,paint=0,border=0;
 for(const p of core){
  const x=p%w,y=Math.floor(p/w),i=p*4;
  left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
  paint+=paintMask(...rgba.subarray(i,i+3));
  if(!x||!y||x===w-1||y===h-1)border++;
 }
 return {rgba,w,h,body,bounds:{left,right,top,bottom,width:right-left+1,height:bottom-top+1},pixels:core.length,paint:Math.round(paint),border};
}
function thumbnail(src,scale){
 const out=new PNG({width:128,height:128}),sums=new Float64Array(128*128*4);
 const {left,right,top,bottom}=src.bounds;
 // Review placement centers visible bounds, not gameplay registration.
 const ox=64-(left+right+1)*scale/2,oy=112-(bottom+1)*scale;
 for(const p of src.body){
  const x=p%src.w,y=Math.floor(p/src.w),i=p*4,a=src.rgba[i+3]/255;
  const x0=x*scale+ox,x1=x0+scale,y0=y*scale+oy,y1=y0+scale;
  const [r,g,b]=src.rgba.subarray(i,i+3),m=paintMask(r,g,b),shade=(r+b)/2;
  const rgb=[r*(1-m)+shade*.0*m,g*(1-m)+shade*.447*m,b*(1-m)+shade*.698*m];
  for(let dy=Math.max(0,Math.floor(y0));dy<Math.min(128,Math.ceil(y1));dy++)for(let dx=Math.max(0,Math.floor(x0));dx<Math.min(128,Math.ceil(x1));dx++){
   const area=Math.max(0,Math.min(x1,dx+1)-Math.max(x0,dx))*Math.max(0,Math.min(y1,dy+1)-Math.max(y0,dy));
   const o=(dy*128+dx)*4;
   for(let c=0;c<3;c++)sums[o+c]+=rgb[c]*a*area;
   sums[o+3]+=a*area;
  }
 }
 for(let p=0;p<128*128;p++){
  const i=p*4,a=Math.min(1,sums[i+3]);
  for(let c=0;c<3;c++)out.data[i+c]=Math.round(sums[i+3]?sums[i+c]/sums[i+3]:0);
  out.data[i+3]=Math.round(a*255);
 }
 return out;
}
function board(columns,rows){
 const png=new PNG({width:columns*128,height:rows*128});
 for(let y=0;y<png.height;y++)for(let x=0;x<png.width;x++){
  const i=(y*png.width+x)*4,d=(Math.floor(x/8)+Math.floor(y/8))%2?50:60;
  png.data.set([d,d+5,d,255],i);
 }
 return png;
}
function place(dst,src,col,row){
 for(let y=0;y<128;y++)for(let x=0;x<128;x++){
  const i=(y*128+x)*4,j=((row*128+y)*dst.width+col*128+x)*4,a=src.data[i+3]/255;
  for(let c=0;c<3;c++)dst.data[j+c]=Math.round(src.data[i+c]*a+dst.data[j+c]*(1-a));
 }
}
const families=[],report=[],outputs=new Map();
for(const [unit,spec]of Object.entries(manifest.units)){
 const summary=board(16,3),prefix=unit==='machine_gunner'?'machine-gunner':unit;
 for(let index=0;index<16;index++){
  const heading=manifest.headingOrder[index],reused=unit==='machine_gunner'?heading==='ne':heading==='sw';
  let meta=null;
  const promptFile=`prompts/${prefix}-${heading}.json`;
  if(!reused&&fs.existsSync(new URL(promptFile,root)))meta=JSON.parse(fs.readFileSync(new URL(promptFile,root)));
  if(!reused&&meta?.status!=='generated'){
   families.push({unit,heading,index,status:meta?.status||'missing',prompt:meta?promptFile:null});continue;
  }
  const refs=reused?reusedReferences(unit):spec.roles.map((_,i)=>mapping(meta.file,spec.grid.columns,spec.grid.rows,i));
  const cells=refs.map(cellData),scale=88/cells[0].bounds.height;
  // Approved reference sheets were generated at different resolutions. Preserve
  // their reviewed family scales rather than sizing each pose by its bounds.
  const scales=cells.map(()=>scale);
  if(reused&&unit==='machine_gunner'){
   const groundScale=82/cells[8].bounds.height,trenchScale=88/cells[13].bounds.height;
   for(let i=8;i<=12;i++)scales[i]=i===10?groundScale*.39:groundScale;
   for(let i=13;i<17;i++)scales[i]=trenchScale;
  }else if(reused){for(let i=8;i<12;i++)scales[i]=88/cells[8].bounds.height;}
  const sheet=board(4,Math.ceil(cells.length/4));
  for(let i=0;i<cells.length;i++){
   const c=cells[i];place(sheet,thumbnail(c,scales[i]),i%4,Math.floor(i/4));
   report.push({unit,heading,role:spec.roles[i],pixels:c.pixels,paintPixels:c.paint,borderPixels:c.border,bounds:c.bounds,source:refs[i]});
  }
  const selected=unit==='machine_gunner'?[0,11,15]:[0,10,11];
  for(let row=0;row<3;row++)place(summary,thumbnail(cells[selected[row]],scales[selected[row]]),index,row);
  outputs.set(`review/${prefix}-${heading}.png`,PNG.sync.write(sheet));
  families.push({unit,heading,index,status:spec.visualReview?.status==='rejected'?'rejected':'candidate',reusedReferenceArt:reused,
   roles:spec.roles.map((role,i)=>({role,...refs[i],reviewScale:scales[i]})),review:`review/${prefix}-${heading}.png`});
 }
 outputs.set(`review/${prefix}-headings.png`,PNG.sync.write(summary));
}
const sourceFiles=[...new Set(families.flatMap(f=>f.roles?.map(r=>r.file)||[]))].sort();
const sources=sourceFiles.map(file=>{const bytes=fs.readFileSync(new URL(file,root)),img=read(file);return {file,width:img.width,height:img.height,sha256:crypto.createHash('sha256').update(bytes).digest('hex')};});
const updated={...manifest,families,sources};
const warnings=report.filter(r=>r.borderPixels||!r.paintPixels);
outputs.set('manifest.json',Buffer.from(JSON.stringify(updated,null,2)+'\n'));
outputs.set('review/coverage.json',Buffer.from(JSON.stringify({scope:'Source-grid and candidate preview checks; not runtime registration or visual acceptance',frames:report.length,warnings,framesByRole:report},null,2)+'\n'));
for(const [file,bytes]of outputs){
 const url=new URL(file,root);
 if(check){if(!fs.existsSync(url)||!fs.readFileSync(url).equals(bytes))throw Error('Stale review output: '+file);}
 else fs.writeFileSync(url,bytes);
}
console.log(JSON.stringify({families:families.reduce((a,f)=>(a[f.status]=(a[f.status]||0)+1,a),{}),frames:report.length,warnings:warnings.map(w=>({unit:w.unit,heading:w.heading,role:w.role,borderPixels:w.borderPixels,paintPixels:w.paintPixels})),deterministic:check}));
