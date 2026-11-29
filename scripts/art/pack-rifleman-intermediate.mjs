import {intermediateRegistration as eightDirectionRegistration} from './rifleman-intermediate-registration.mjs';
import {registerRiflemanRun} from './rifleman-run-registration.mjs';
import fs from 'node:fs';import crypto from 'node:crypto';import {PNG} from 'pngjs';
import {extractCell,materialMask,standingLandmarks} from './infantry-static-review-pixels.mjs';
import {composeTeamPaintRgba} from '../../client/src/renderer/rigs/team_paint.js';
const eight=true,strongCartoon=eight||process.argv.includes('--cartoon2'),cartoon=strongCartoon||process.argv.includes('--cartoon'),assetName=eight?'rifleman-c-intermediate-cartoon-v1':strongCartoon?'rifleman-c-ne-se-cartoon-v2':cartoon?'rifleman-c-ne-se-cartoon-v1':'rifleman-c-ne-se-candidates-v1';
const root='client/assets/rigs/'+assetName,size=128,width=2048,height=1280,worldScale=.5;
const fixed=new PNG({width,height}),paint=new PNG({width,height}),origins=Array.from({length:160},()=>[64,112]),bounds=Array.from({length:160},()=>({x:64,y:112,width:0,height:0})),muzzles=Array.from({length:160},()=>({x:0,y:0})),registrations=[];
const originalRegistration=null;
const median=a=>a.toSorted((a,b)=>a-b)[Math.floor(a.length/2)];
const headings=eight?['ssw','wsw','wnw','nnw','nne','ene','ese','sse']:['ne','se'];
for(const heading of headings)for(const action of ['idle','run','shoot']){
 const file=`${root}/sources/${action}-${heading}.png`,bytes=fs.readFileSync(file),image=PNG.sync.read(bytes),count=action==='idle'?4:8,columns=action==='idle'?2:4;
 const cells=Array.from({length:count},(_,i)=>extractCell(image,{column:i%columns,row:Math.floor(i/columns),columns,rows:2}));
 // One scale for the complete action/heading, never per-frame bounding-box scaling.
 const eightReg=eight?eightDirectionRegistration(heading,action,cells):null;
 const factor=eightReg?.factor??({idle:88,run:82,shoot:78}[action])/median(cells.map(s=>s.stats.height));
 const feet=cells.map(s=>standingLandmarks(s,'rifleman').pivot),runHeadY=median(cells.map(s=>s.stats.top));
 const previousRunPivots=cells.map(s=>{const band=s.core.filter(p=>{const y=Math.floor(p/s.w),[r,g,b]=s.rgba.subarray(p*4,p*4+3);return y>s.stats.top+s.stats.height*.36&&y<s.stats.top+s.stats.height*.58&&r>g*1.12&&g>b*1.12;});return [band.length?median(band.map(p=>p%s.w)):s.stats.cx,runHeadY+82/factor];});
 const runRegistration=!eight&&action==='run'?registerRiflemanRun(cells,heading,factor*worldScale,previousRunPivots):null;
 if(cartoon&&runRegistration){const old=originalRegistration.filter(r=>r.action==='run'&&r.heading===heading),targetX=median(old.map(r=>(r.runRegistration.sourceLandmark.x-r.sourcePivot[0])*r.scale)),targetY=median(old.map(r=>(r.runRegistration.sourceLandmark.y-r.sourcePivot[1])*r.scale)),pivotY=median(runRegistration.crowns.map(p=>p.y))-targetY/factor;runRegistration.pivots=runRegistration.crowns.map(p=>[p.x-targetX/factor,pivotY]);}
 for(let n=0;n<count;n++){
 const s=cells[n],d=eight?headings.indexOf(heading):heading==='ne'?5:7,frame=({idle:0,run:32,shoot:96}[action])+d*count+n;
 let pivot=[feet[n].x,feet[n].y];
 if(runRegistration)pivot=runRegistration.pivots[n];
 if(eightReg?.pivots)pivot=eightReg.pivots[n];
 let texturePivot=[64,112];
 if(eight&&!['ne','se'].includes(heading)){const lo=[Infinity,Infinity],hi=[-Infinity,-Infinity];for(const p of s.body){const xy=[p%s.w,Math.floor(p/s.w)];for(let a=0;a<2;a++){lo[a]=Math.min(lo[a],(xy[a]-pivot[a])*factor);hi[a]=Math.max(hi[a],(xy[a]+1-pivot[a])*factor);}}if(hi.some((v,a)=>v-lo[a]>size-4))throw Error('Frame exceeds atlas cell '+action+'-'+heading+'/'+n);texturePivot=lo.map((v,a)=>Math.max(2-v,Math.min(size-2-hi[a],a===0?64:112)));origins[frame]=texturePivot;}
 const ox=texturePivot[0]-pivot[0]*factor,oy=texturePivot[1]-pivot[1]*factor,sums=new Float64Array(size*size*6);let clipped=0;
 for(const p of s.body){const i=p*4,r=s.rgba[i]/255,g=s.rgba[i+1]/255,b=s.rgba[i+2]/255,a=s.rgba[i+3]/255,m=materialMask(r*255,g*255,b*255),pa=a*m,fa=a-pa,layers=[(r-(r-g)*m)*fa,g*fa,(b-(b-g)*m)*fa,fa,Math.max(r,g,b)*pa,pa],x0=p%s.w*factor+ox,y0=Math.floor(p/s.w)*factor+oy,x1=x0+factor,y1=y0+factor;
 if(x0<0||y0<0||x1>size||y1>size)clipped++;
 for(let y=Math.max(0,Math.floor(y0));y<Math.min(size,Math.ceil(y1));y++)for(let x=Math.max(0,Math.floor(x0));x<Math.min(size,Math.ceil(x1));x++){const area=Math.max(0,Math.min(x1,x+1)-Math.max(x0,x))*Math.max(0,Math.min(y1,y+1)-Math.max(y0,y)),j=(y*size+x)*6;for(let c=0;c<6;c++)sums[j+c]+=layers[c]*area;}}
 if(clipped)throw Error(`Clipped ${action}-${heading}/${n}: ${clipped}`);
 let left=128,top=128,right=0,bottom=0;for(let y=0;y<size;y++)for(let x=0;x<size;x++){const i=(y*size+x)*6,j=((Math.floor(frame/16)*128+y)*width+frame%16*128+x)*4,fa=sums[i+3],pa=sums[i+5];if(fa+pa<=0)continue;fixed.data.set([fa?Math.round(sums[i]/fa*255):0,fa?Math.round(sums[i+1]/fa*255):0,fa?Math.round(sums[i+2]/fa*255):0,Math.round((pa<1?fa/(1-pa):0)*255)],j);const light=pa?Math.round(sums[i+4]/pa*255):0;paint.data.set([light,light,light,Math.round(pa*255)],j);if(fa+pa>=8/255){left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);}}
 bounds[frame]={x:left,y:top,width:right-left+1,height:bottom-top+1};
 const steel=s.core.filter(p=>{const[r,g,b]=s.rgba.subarray(p*4,p*4+3);return Math.floor(p/s.w)<s.stats.top+s.stats.height*(eight&&heading==='s'&&action==='shoot'?.77:.70)&&(!(eight&&heading==='s'&&action==='shoot')||Math.abs(p%s.w-s.stats.cx)<s.stats.width*.12)&&r<120&&g<120&&b<120&&Math.abs(r-g)<20&&Math.abs(b-g)<20;});
 const facing=5*Math.PI/8+d*Math.PI/4;
 const muzzle=steel.toSorted((a,b)=>eight?((b%s.w-a%s.w)*Math.cos(facing)+(Math.floor(b/s.w)-Math.floor(a/s.w))*Math.sin(facing)*Math.sin(55*Math.PI/180)):b%s.w-a%s.w)[0];
 muzzles[frame]={x:(muzzle%s.w-pivot[0])*factor*worldScale,y:(Math.floor(muzzle/s.w)-pivot[1])*factor*worldScale};
 if(eight&&['ne','se'].includes(heading))muzzles[frame]=JSON.parse(fs.readFileSync('client/assets/rigs/rifleman-c-ne-se-cartoon-v2/generated/strip.json')).poseGeometry.muzzleByFrame[frame];
 registrations.push({heading,action,pose:n,frame,source:file,sourceSha256:crypto.createHash('sha256').update(bytes).digest('hex'),sourceCell:s.sourceCell,sourcePivot:pivot,texturePivot,registrationMethod:eightReg?.method,runRegistration:runRegistration?{...runRegistration.measurement,sourceLandmark:runRegistration.crowns[n]}:undefined,scale:factor,clipped,muzzleSource:[muzzle%s.w,Math.floor(muzzle/s.w)]});
 }}
fs.mkdirSync(root+'/generated',{recursive:true});const neutral=new PNG({width,height});neutral.data.set(composeTeamPaintRgba(fixed.data,paint.data,0xffffff));for(const[name,png]of Object.entries({fixed,paint,neutral}))fs.writeFileSync(`${root}/generated/${name}.png`,PNG.sync.write(png));
const base='/assets/rigs/'+assetName+'/generated/';
const strip={enabled:true,unit:'rifleman',image:base+'neutral.png',imageVersion:eight?'rifleman-intermediate-cartoon-1':strongCartoon?'rifleman-c-cartoon-2':cartoon?'rifleman-c-cartoon-1':'rifleman-c-candidates-5-fitted-model-shadows',frameWidth:size,frameHeight:size,frameColumns:16,frameCount:160,worldScale,anchorX:.5,anchorY:.875,uprightBillboard:true,groundContactShadow:false,suppressNativeShadow:true,fps:11,riflemanEightAnimation:true,directional:{directionCount:8,firstFacing:5*Math.PI/8,idleFrames:4,idleStart:0,idleFps:2,runFrames:8,runStart:32,firingFrames:8,firingStart:96},frameOrigins:origins,poseGeometry:{frameBounds:bounds,muzzleByFrame:muzzles},teamPaint:{baseImage:base+'fixed.png',paintImage:base+'paint.png'},targetColorAdjustment:{brightness:100,saturation:100,hue:100}};
if(fs.existsSync(root+'/generated/shadows.json'))strip.shadowVolumesByFrame=JSON.parse(fs.readFileSync(root+'/generated/shadows.json')).volumes;
fs.writeFileSync(root+'/generated/strip.json',JSON.stringify(strip,null,2));fs.writeFileSync('client/src/renderer/rigs/'+(eight?'rifleman_intermediate_metadata.js':strongCartoon?'rifleman_c_cartoon2_metadata.js':cartoon?'rifleman_c_cartoon_metadata.js':'rifleman_c_candidate_metadata.js'),'export const STRIP = '+JSON.stringify(strip)+';\n');
fs.writeFileSync(root+'/manifest.json',JSON.stringify({status:'candidates for user review only',camera:{elevationAboveGround:55,fromVertical:35},availableHeadings:headings,unsupportedDirections:eight?'none in the requested eight-direction set':'transparent; not generated',idleModel:'C (user selected)',processing:'Raw sources retained; remove red fringe/disconnected noise; split fixed material and magenta team paint at source resolution; premultiplied area downsample once. One scale per action/heading, no per-frame scale. Idle/shoot register soles; run register a stable upper-body landmark horizontally and shared head height vertically, retaining the median placement and vertical stride motion.',runtimeEffects:'Native game muzzle flash; release at 350ms; no baked effect.',rejected:cartoon?[]:[{file:'sources/rejected/shoot-se-v1.png',reason:'rifle at waist instead of shouldered'}],registrations},null,2));console.log(JSON.stringify({frames:registrations.length,clipped:0,root}));
