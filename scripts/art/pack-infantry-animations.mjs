import fs from 'node:fs';import crypto from 'node:crypto';import {PNG} from 'pngjs';
import {extractCell,materialMask,standingLandmarks} from './infantry-static-review-pixels.mjs';
import {composeTeamPaintRgba} from '../../client/src/renderer/rigs/team_paint.js';
import {ANIMATION_ROLES} from './infantry-animation-poses.mjs';
const root=new URL('../../client/assets/rigs/infantry-animation-55-v1/',import.meta.url),old=new URL('../infantry-static-55-review-v1/',root),check=process.argv.includes('--check'),selected=process.argv.find(a=>a.startsWith('--unit='))?.slice(7),allowPartial=process.argv.includes('--partial');
const read=(file,base=root)=>PNG.sync.read(fs.readFileSync(new URL(file,base))),oldManifest=JSON.parse(fs.readFileSync(new URL('manifest.json',old))),guide=JSON.parse(fs.readFileSync(new URL('references/guide-manifest.json',root))),size=128,worldScale=.6,width=2048,height=2048,hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const previous=read('review/neutral.png',old);
function cell(image,i,columns=4,rows=4){return extractCell(image,{column:i%columns,row:Math.floor(i/columns),columns,rows});}
function beltX(s){const b=s.stats,xs=s.core.filter(p=>{const y=Math.floor(p/s.w),[r,g,b]=s.rgba.subarray(p*4,p*4+3);return y>s.stats.top+s.stats.height*.40&&y<s.stats.top+s.stats.height*.64&&r>g*1.12&&g>b*1.12;}).map(p=>p%s.w).sort((a,b)=>a-b);return xs.length>5?xs[Math.floor(xs.length/2)]:b.cx;}
const all=[];
for(const[unit,roles]of Object.entries(ANIMATION_ROLES)){
 if(selected&&selected!==unit)continue;
 const unitIndex=oldManifest.units.indexOf(unit),fixed=new PNG({width,height}),paint=new PNG({width,height}),coverage=new PNG({width,height}),registrations=[],frameBounds=[],muzzles=[],origins=[];let missing=0;
 for(let d=0;d<16;d++){
  const heading=guide.headingOrder[d],file=`sources/${unit}-${heading}.png`;
  if(!fs.existsSync(new URL(file,root))){if(allowPartial){missing+=16;continue;}throw Error('Missing generated sheet '+file);}
  const guideImage=read(guide.units[unit].views[d].file),source=read(file);
  if([0,source.width-1,(source.height-1)*source.width,source.width*source.height-1].every(p=>source.data[p*4+3]>=8))throw Error('Nontransparent sheet background '+file);
  const idle=cell(source,0),idleFeet=standingLandmarks(idle,unit),reference=oldManifest.frames[unitIndex*16+d],oldIdle=cell(previous,reference.frame,10,10),oldSpan=reference.registration.source.span*reference.scale;
  const scale=oldSpan*oldManifest.worldScale/idleFeet.span/worldScale;
  let proneScale=scale;
  if(unit==='machine_gunner'){
   const ref=oldManifest.frames[64+d],oldProne=cell(previous,ref.frame,10,10),newProne=cell(source,10);
   proneScale=oldProne.stats.principalExtent*oldManifest.worldScale/newProne.stats.principalExtent/worldScale;
  }
  for(let pose=0;pose<16;pose++){
   const frame=d*16+pose,s=cell(source,pose),role=roles[pose],prone=unit==='machine_gunner'&&pose>=9&&pose<=11;
   if(s.paint.length<20)throw Error('No team material '+unit+' '+heading+' '+role);
   const gcell=cell(guideImage,pose),g=guide.units[unit].views[d].frames[pose];
   let factor=prone?proneScale:scale,pivot;
   if(prone){const ratio=gcell.stats.principalExtent/s.stats.principalExtent;pivot=[s.stats.cx+(g.anchor[0]-gcell.stats.cx)/ratio,s.stats.cy+(g.anchor[1]-gcell.stats.cy)/ratio];}
   else if(role.startsWith('run-'))pivot=[beltX(s)-(beltX(idle)-idleFeet.pivot.x),idleFeet.pivot.y];
   else{const feet=standingLandmarks(s,unit).pivot;pivot=[feet.x,feet.y];}
   const b=s.stats,lo=[(b.left-pivot[0])*factor,(b.top-pivot[1])*factor],hi=[(b.right+1-pivot[0])*factor,(b.bottom+1-pivot[1])*factor],margin=3;
   if(hi.some((v,a)=>v-lo[a]>size-margin*2))throw Error(`Frame too large ${unit}/${heading}/${role}: ${hi.map((v,a)=>v-lo[a])}`);
   const texturePivot=[0,1].map(a=>Math.max(margin-lo[a],Math.min(size-margin-hi[a],prone||a===0?64:112))),ox=texturePivot[0]-pivot[0]*factor,oy=texturePivot[1]-pivot[1]*factor,sums=new Float64Array(size*size*6);let clipped=0;
   for(const p of s.body){const i=p*4,r=s.rgba[i]/255,gc=s.rgba[i+1]/255,blue=s.rgba[i+2]/255,a=s.rgba[i+3]/255,m=materialMask(r*255,gc*255,blue*255),pa=a*m,fa=a-pa,layers=[(r-(r-gc)*m)*fa,gc*fa,(blue-(blue-gc)*m)*fa,fa,Math.max(r,gc,blue)*pa,pa],x0=p%s.w*factor+ox,y0=Math.floor(p/s.w)*factor+oy,x1=x0+factor,y1=y0+factor;
    if(x0<0||y0<0||x1>size||y1>size)clipped++;
    for(let y=Math.max(0,Math.floor(y0));y<Math.min(size,Math.ceil(y1));y++)for(let x=Math.max(0,Math.floor(x0));x<Math.min(size,Math.ceil(x1));x++){const area=Math.max(0,Math.min(x1,x+1)-Math.max(x0,x))*Math.max(0,Math.min(y1,y+1)-Math.max(y0,y)),j=(y*size+x)*6;for(let c=0;c<6;c++)sums[j+c]+=layers[c]*area;}
   }
   if(clipped)throw Error('Packed clipping '+unit+'/'+heading+'/'+role+': '+clipped);
   const bx=frame%16*size,by=Math.floor(frame/16)*size;let left=size,top=size,right=-1,bottom=-1;
   for(let y=0;y<size;y++)for(let x=0;x<size;x++){const i=(y*size+x)*6,j=((by+y)*width+bx+x)*4,fa=sums[i+3],pa=sums[i+5];if(fa+pa<=0)continue;fixed.data.set([fa?Math.round(sums[i]/fa*255):0,fa?Math.round(sums[i+1]/fa*255):0,fa?Math.round(sums[i+2]/fa*255):0,Math.round((pa<1?fa/(1-pa):0)*255)],j);const light=pa?Math.round(sums[i+4]/pa*255):0;paint.data.set([light,light,light,Math.round(pa*255)],j);coverage.data.set([255,255,255,Math.round((fa+pa)*255)],j);if(fa+pa>=8/255){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}}
   const angle=Math.PI/2+d*Math.PI/8,forward=[Math.cos(angle),Math.sin(angle)*Math.sin(55*Math.PI/180)],launcherPose=unit==='panzerfaust'&&pose>=8&&pose<=14;
   // The launcher is olive/brass, unlike the slung rifle's dark steel.
   const materialPoints=s.core.filter(p=>{const[r,g,b]=s.rgba.subarray(p*4,p*4+3);return launcherPose?r>45&&r<210&&g>40&&r>=g*.9&&r<=g*1.35&&g>=b*1.4:r<120&&g<120&&b<120&&Math.abs(r-g)<20&&Math.abs(b-g)<20;});
   if(!materialPoints.length)throw Error('Missing muzzle material '+unit+'/'+heading+'/'+role);
   const muzzlePoint=materialPoints.sort((a,b)=>((b%s.w)-(a%s.w))*forward[0]+(Math.floor(b/s.w)-Math.floor(a/s.w))*forward[1])[0],muzzle={x:muzzlePoint%s.w,y:Math.floor(muzzlePoint/s.w)};muzzles[frame]={x:(muzzle.x-pivot[0])*factor*worldScale,y:(muzzle.y-pivot[1])*factor*worldScale};origins[frame]=texturePivot;frameBounds[frame]={x:left,y:top,width:right-left+1,height:bottom-top+1};
   registrations.push({frame,heading,pose,role,file,sourceSha256:hash(fs.readFileSync(new URL(file,root))),sourceCell:s.sourceCell,sourcePivot:pivot,texturePivot,scale:factor,worldScale,sourceBorderPixels:s.border,clipped,prone,muzzleMaterial:launcherPose?"launcher-olive":"weapon-steel",muzzleSourcePixel:muzzle});
  }
 }
 if(missing){console.log(JSON.stringify({unit,packed:registrations.length,missing}));continue;}
 const neutral=new PNG({width,height});neutral.data.set(composeTeamPaintRgba(fixed.data,paint.data,0xffffff));let error=0;for(const team of[0xffffff,0x0072b2,0xd55e00]){const c=composeTeamPaintRgba(fixed.data,paint.data,team);for(let i=3;i<c.length;i+=4)error=Math.max(error,Math.abs(c[i]-coverage.data[i]));}if(error>1)throw Error('Alpha coverage reconstruction '+error);
 const base=`/assets/rigs/infantry-animation-55-v1/generated/${unit}`,spec={enabled:true,unit:unit==='panzerfaust'?'rifleman':unit,image:base+'-neutral.png?v=55-1',imageVersion:unit+'-55-1',frameWidth:size,frameHeight:size,frameColumns:16,frameCount:256,idleFrame:0,directional:{firstFacing:Math.PI/2,directionCount:16},infantryAnimation:unit,posesPerDirection:16,uprightBillboard:true,poseSequence:true,anchorX:.5,anchorY:.5,worldScale,groundContactShadow:false,fps:11,trenchOccupant:true,frameOrigins:origins,poseGeometry:{frameBounds,topByDirection:Array.from({length:16},(_,d)=>Math.min(...frameBounds.slice(d*16,d*16+16).map(b=>b.y))),muzzleByFrame:muzzles},teamPaint:{baseImage:base+'-fixed.png?v=55-1',paintImage:base+'-paint.png?v=55-1'},targetColorAdjustment:{brightness:100,saturation:100,hue:100}};
 const outputs=new Map([['fixed',fixed],['paint',paint],['neutral',neutral]].map(([name,png])=>[`generated/${unit}-${name}.png`,PNG.sync.write(png)]));
 outputs.set(`generated/${unit}-strip.json`,Buffer.from(JSON.stringify(spec,null,2)+'\n'));outputs.set(`generated/${unit}-registration.json`,Buffer.from(JSON.stringify({status:'animation-candidates-authorized-for-experimental-review',unit,roles:ANIMATION_ROLES[unit],frameCount:256,worldScale,maxAlphaError:error,registrations},null,2)+'\n'));
 for(const[name,bytes]of outputs){const p=new URL(name,root);if(check){if(!fs.readFileSync(p).equals(bytes))throw Error('Stale output '+name);}else fs.writeFileSync(p,bytes);}const moduleFile=new URL(`../../../../client/src/renderer/rigs/infantry_${unit}_55_metadata.js`,root);const moduleBytes=Buffer.from('export const STRIP = '+JSON.stringify(spec)+';\n');if(check){if(!fs.readFileSync(moduleFile).equals(moduleBytes))throw Error('Stale runtime metadata '+unit);}else fs.writeFileSync(moduleFile,moduleBytes);all.push({unit,frameCount:256,error});console.log(JSON.stringify(all.at(-1)));
}
