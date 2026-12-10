import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import{fileURLToPath}from'node:url';import{PNG}from'pngjs';
import{materialMask}from'../../../../../scripts/art/infantry-static-review-pixels.mjs';import{composeTeamPaintRgba}from'../../../../src/renderer/rigs/team_paint.js';import{bodyLandmarks,applyLandmarkOverride}from'./landmarks.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),check=process.argv.includes('--check'),size=256,worldScale=.63,metresToWorld=31.5,origin=[128,224],phases=['idle','run0','run1','run2','run3','draw0','draw1','draw2','release0','release1'],headings=['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
const pngs=new Map(),sha=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'),load=f=>{if(!pngs.has(f))pngs.set(f,PNG.sync.read(fs.readFileSync(f)));return pngs.get(f);};
function sourceFor(phase,d){
 if(d%4===0&&(phase==='idle'||phase==='run1'))return{file:root+'/references/approved-cardinal-idle-run.png',columns:4,rows:2,index:(phase==='idle'?0:4)+d/4,canonical:true};
 if(d%4===0&&phase==='draw2')return{file:path.resolve(root,'../bow-disciple-full-draw-v1/sources/cardinal-full-draw.png'),columns:2,rows:2,index:d/4,canonical:true};
 let name=phase+'-'+Math.floor(d/8),index=d%8;if(phase==='release0'&&d>=8&&index!==2&&index!==3)name='release0-1-heading-defect';const cut=root+'/sources/'+name+'-cutout.png';return{file:fs.existsSync(cut)?cut:root+'/sources/'+name+'.png',columns:4,rows:2,index,canonical:false};
}
function cellFor(s){const png=load(s.file),x=Math.round((s.index%s.columns)*png.width/s.columns),y=Math.round(Math.floor(s.index/s.columns)*png.height/s.rows),w=Math.round((s.index%s.columns+1)*png.width/s.columns)-x,h=Math.round((Math.floor(s.index/s.columns)+1)*png.height/s.rows)-y,rgba=new Uint8Array(w*h*4);for(let v=0;v<h;v++)rgba.set(png.data.subarray(((y+v)*png.width+x)*4,((y+v)*png.width+x+w)*4),v*w*4);return{w,h,rgba,rect:{x,y,w,h}};}
const landmarkOverrides=JSON.parse(fs.readFileSync(root+'/authoring/landmark-overrides.json'));
const bowRestLandmarks=JSON.parse(fs.readFileSync(root+'/authoring/bow-rest-landmarks.json')).frames;
const records=[];for(let d=0;d<16;d++)for(let pi=0;pi<10;pi++){const phase=phases[pi],s=sourceFor(phase,d),cell=cellFor(s),landmarks=applyLandmarkOverride(bodyLandmarks(cell.rgba,cell.w,cell.h),cell,landmarkOverrides[phase+':'+headings[d]]),guide=JSON.parse(fs.readFileSync(root+'/guides/'+phase+'-'+Math.floor(d/8)+'.json')),model=guide.samples[d%8].facts.bodyMetrics,pxPerMetre=720/(phase==='idle'||phase.startsWith('run')?3.4:4),targetSpan=model.projectedBodySpan/pxPerMetre*metresToWorld;
 records.push({d,phase,pi,s,cell,landmarks,model,targetSpan,proposedScale:targetSpan/landmarks.span/worldScale});}
// Independent generated view densities are statically normalized to the matching
// posed model broad body span. Runtime uses one family scale; no frame resizes.
const outputs=new Map(),strips=[],audit=[];let maxAlphaError=0;
for(let page=0;page<4;page++){
 const width=size*8,height=size*5,fixed=new PNG({width,height}),paint=new PNG({width,height}),bounds=[],origins=[],directions=[],shadows=[],soles=[],bowRests=[];
 for(const r of records.filter(r=>Math.floor(r.d/4)===page)){
  const frame=(r.d%4)*10+r.pi,cx=frame%8*size,cy=Math.floor(frame/8)*size,{cell,landmarks}=r,factor=r.proposedScale,sums=new Float64Array(size*size*6),coverage=new Float64Array(size*size);
  let sx0=cell.w,sy0=cell.h,sx1=0,sy1=0;for(let p=0;p<cell.w*cell.h;p++)if(cell.rgba[p*4+3]){const x=p%cell.w,y=Math.floor(p/cell.w);sx0=Math.min(sx0,x);sy0=Math.min(sy0,y);sx1=Math.max(sx1,x+1);sy1=Math.max(sy1,y+1);}
  const fitOrigin=(minimum,maximum,pivot,preferred)=>{const lo=2-(minimum-pivot)*factor,hi=size-2-(maximum-pivot)*factor;if(lo>hi)throw Error('Whole source-alpha extent does not fit '+r.phase+' '+headings[r.d]);return Math.max(lo,Math.min(hi,preferred));};
  const frameOrigin=[fitOrigin(sx0,sx1,landmarks.pivot[0],origin[0]),fitOrigin(sy0,sy1,landmarks.pivot[1],origin[1])];
  for(let p=0;p<cell.w*cell.h;p++){const i=p*4,[red,g,b,a8]=cell.rgba.subarray(i,i+4);if(!a8)continue;const a=a8/255,m=materialMask(red,g,b),pa=a*m,fa=a-pa,layers=[(red-(red-g)*m)/255*fa,g/255*fa,(b-(b-g)*m)/255*fa,fa,Math.max(red,g,b)/255*pa,pa];const x0=(p%cell.w-landmarks.pivot[0])*factor+frameOrigin[0],y0=(Math.floor(p/cell.w)-landmarks.pivot[1])*factor+frameOrigin[1],x1=x0+factor,y1=y0+factor;
   if(x0<2||y0<2||x1>size-2||y1>size-2)throw Error('Packed alpha clipping '+r.phase+' '+headings[r.d]+' '+[x0,y0,x1,y1]);
   for(let y=Math.floor(y0);y<Math.ceil(y1);y++)for(let x=Math.floor(x0);x<Math.ceil(x1);x++){const area=Math.max(0,Math.min(x1,x+1)-Math.max(x0,x))*Math.max(0,Math.min(y1,y+1)-Math.max(y0,y)),j=(y*size+x)*6;for(let c=0;c<6;c++)sums[j+c]+=layers[c]*area;coverage[y*size+x]+=a*area;}
  }
  let left=size,top=size,right=0,bottom=0,bodyPixels=0,paintPixels=0;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){const i=(y*size+x)*6,j=((cy+y)*width+cx+x)*4,fa=sums[i+3],pa=sums[i+5];if(fa+pa<=0)continue;fixed.data.set([fa?Math.round(sums[i]/fa*255):0,fa?Math.round(sums[i+1]/fa*255):0,fa?Math.round(sums[i+2]/fa*255):0,Math.round((pa<1?fa/(1-pa):0)*255)],j);const light=pa?Math.round(sums[i+4]/pa*255):0;paint.data.set([light,light,light,Math.round(pa*255)],j);const alpha=paint.data[j+3]/255+fixed.data[j+3]/255*(1-paint.data[j+3]/255);maxAlphaError=Math.max(maxAlphaError,Math.abs(alpha-coverage[y*size+x]));if(alpha>=8/255){left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);bodyPixels++;}if(pa>=8/255)paintPixels++;}
  if(!bodyPixels||!paintPixels)throw Error('Empty material '+r.phase+' '+headings[r.d]);bounds.push({x:left,y:top,width:right-left+1,height:bottom-top+1});origins.push(frameOrigin);directions.push(r.d);
  const atlasPoint=p=>p.map((v,i)=>(v-landmarks.pivot[i])*factor+frameOrigin[i]);
  soles.push(atlasPoint(landmarks.sole));
  const restKey = r.phase + ':' + headings[r.d];
  const rest = bowRestLandmarks[restKey]?.point;
  if (!Array.isArray(rest) || rest.length !== 2 ||
      !rest.every((v, i) => Number.isFinite(v) && v >= 0 && v < [cell.w, cell.h][i])) {
    throw Error('Invalid source-cell bow rest for ' + restKey);
  }
  bowRests.push(atlasPoint(rest));
  // Axis-aligned simplified volumes in world heading coordinates, from posed bones and yumi.
  const volumes=r.model.shadowSegments.map(({a,b,radius})=>{const center=[(a[0]+b[0])/2*metresToWorld,(a[2]+b[2])/2*metresToWorld,(a[1]+b[1])/2*metresToWorld],sz=[Math.abs(a[0]-b[0])+radius*2,Math.abs(a[2]-b[2])+radius*2,Math.abs(a[1]-b[1])+radius*2].map(v=>v*metresToWorld);return{center,size:sz,yaw:0,pitch:0};});
  for(const bb of r.model.bowBoxes)volumes.push({center:[(bb.min[0]+bb.max[0])/2*metresToWorld,(bb.min[2]+bb.max[2])/2*metresToWorld,(bb.min[1]+bb.max[1])/2*metresToWorld],size:[Math.max(.018,bb.max[0]-bb.min[0]),Math.max(.018,bb.max[2]-bb.min[2]),Math.max(.018,bb.max[1]-bb.min[1])].map(v=>v*metresToWorld),yaw:0,pitch:0});
  // Registration grounds the visible sole; lower the proxy by its posed sole height.
  const soleHeight=r.model.sole.world[1]*metresToWorld;for(const v of volumes){v.center[2]-=soleHeight;v.center[2]=Math.max(v.size[2]/2,v.center[2]);}
  // User selected 40% smaller shadows: uniformly scale the model about its ground anchor.
  for(const v of volumes){v.center=v.center.map(n=>n*.6);v.size=v.size.map(n=>n*.6);}shadows.push(volumes);
  const {selectedPixels,...annotations}=landmarks;const ratio=landmarks.span*factor*worldScale/r.targetSpan;
  const sourceUpperBodyWorldPx=(landmarks.pelvis[1]-landmarks.crown[1])*factor*worldScale,modelUpperBodyWorldPx=(r.model.pelvis.pixel[1]-r.model.crown.pixel[1])/(720/(r.phase==='idle'||r.phase.startsWith('run')?3.4:4))*metresToWorld;
  audit.push({frameOrigin,sourceUpperBodyWorldPx,modelUpperBodyWorldPx,upperBodyResidualWorldPx:sourceUpperBodyWorldPx-modelUpperBodyWorldPx,heading:headings[r.d],phase:r.phase,page,frame,source:path.relative(root,r.s.file),sourceSha256:sha(r.s.file),sourceCell:cell.rect,canonical:r.s.canonical,landmarks:annotations,sourceToAtlasScale:factor,worldScale,modelProjectedBodySpan:r.model.projectedBodySpan,targetWorldBodySpan:r.targetSpan,actualWorldBodySpan:landmarks.span*factor*worldScale,modelCorrectedRatio:ratio,upperBodyResidualPercent:((landmarks.pelvis[1]-landmarks.crown[1])*factor*worldScale/((r.model.pelvis.pixel[1]-r.model.crown.pixel[1])/(720/(r.phase==='idle'||r.phase.startsWith('run')?3.4:4))*metresToWorld)-1)*100,residualPercent:(ratio-1)*100,bodyPixels,paintPixels});
 }
 const neutral=new PNG({width,height});neutral.data.set(composeTeamPaintRgba(fixed.data,paint.data,0xffffff));for(const [n,png]of Object.entries({fixed,paint,neutral}))outputs.set('generated/page-'+page+'-'+n+'.png',PNG.sync.write(png));
 const url='/assets/rigs/bow-disciple-full16-candidate-v1/generated/page-'+page+'-',version='bow-full16-candidate-4',strip={enabled:true,unit:'bow_novice',image:url+'neutral.png?v='+version,imageVersion:version+'-'+page,frameWidth:size,frameHeight:size,frameColumns:8,frameCount:40,worldScale,anchorX:.5,anchorY:.875,uprightBillboard:true,bowDiscipleGroundAlignment:true,suppressNativeShadow:true,groundContactShadow:false,bowFull16:true,bowCandidateFamily:'bow-full16-candidate',fps:4/.8666666746,directional:{directionCount:16,firstFacing:-Math.PI/2,storedDirections:Array.from({length:4},(_,i)=>page*4+i)},frameDirections:directions,frameOrigins:origins,poseGeometry:{frameBounds:bounds,soleByFrame:soles,bowRestByFrame:bowRests},shadowWorldSpace:true,shadowVolumesByFrame:shadows,teamPaint:{baseImage:url+'fixed.png?v='+version,paintImage:url+'paint.png?v='+version},targetColorAdjustment:{brightness:100,saturation:100,hue:100}};strips.push(strip);outputs.set('generated/page-'+page+'-strip.json',Buffer.from(JSON.stringify(strip,null,2)+'\n'));
}
if(maxAlphaError>2/255)throw Error('Alpha reconstruction mismatch '+maxAlphaError);
for(const a of audit){const prev=audit.find(b=>b.phase===a.phase&&b.heading===headings[(headings.indexOf(a.heading)+15)%16]),next=audit.find(b=>b.phase===a.phase&&b.heading===headings[(headings.indexOf(a.heading)+1)%16]);a.adjacentModelCorrectedRatioDifferencePercent=[(a.modelCorrectedRatio/prev.modelCorrectedRatio-1)*100,(a.modelCorrectedRatio/next.modelCorrectedRatio-1)*100];}
outputs.set('generated/registration.json',Buffer.from(JSON.stringify({status:'CANDIDATE, Lab only. Measurement is not appearance approval.',metresToWorld,annotationUncertaintyPixels:10,calibration:'Crown/sole spans from hair/cloth/foot measurement candidates; Uniform static source-view normalization to the matching posed model crown/sole span; one runtime worldScale for the whole family. RGB/alpha and proportions preserved, no runtime per-frame sizing. Crown/pelvis independent residuals and annotation uncertainty remain; fitted span equality is by construction, not independent proof of anatomical parity.',processing:'All source nonzero-alpha coverage retained; source-resolution fixed/paint split then premultiplied area filtering. No background color key or alpha cutoff applied to the matte.',shadow:'Same posed KinemIQ model bones and attached yumi, coarse body/limb/equipment boxes, world-oriented per heading. Posed sole height removed for render grounding; no per-foot circles.',maxAlphaError,frames:audit},null,2)+'\n'));
outputs.set('../../../src/renderer/rigs/bow_full16_candidate_metadata.js',Buffer.from('export const STRIPS = '+JSON.stringify(strips)+';\n'));
for(const [relative,bytes]of outputs){const file=path.resolve(root,relative);if(check){if(!fs.existsSync(file)||!fs.readFileSync(file).equals(bytes))throw Error('Rebuild differs '+file);}else{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,bytes);}}
console.log('Bow full16 pack '+(check?'verified':'written')+': 160 cells, 4 bounded pages, max alpha error '+maxAlphaError.toFixed(5));
