import fs from 'node:fs';
import crypto from 'node:crypto';
import { PNG } from 'pngjs';
import { extractCell, materialMask } from './kriegsia-angle-candidate-pixels.mjs';
import { renderGuide } from './unit-pose-guide/geometry.mjs';
import { projectPoint } from './unit-pose-guide/geometry.mjs';
import { composeTeamPaintRgba } from '../../client/src/renderer/rigs/team_paint.js';

// Restores the legacy scout/tank body silhouette area ratio across all 16 headings.
// Measured by measure-scout-relative-scale.mjs against the unscaled size-review-2 strip.
const relativeScale = 0.5283464534962455;
const root = 'client/assets/rigs/kriegsia-scout-sixteen-v1';
const registrationData=JSON.parse(fs.readFileSync(`${root}/registration.json`));
const contract={headings:registrationData.views.map(v=>v.heading)};
const size=320,worldScale=.5,worldPerMetre=16,width=1920,height=1920;
const fixed=new PNG({width,height}),paint=new PNG({width,height});
const expected=new Uint8Array(width*height),records=[],origins=[],bounds=[];
const gunModel=JSON.parse(fs.readFileSync(`${root}/references/machine_gun/posed-model.json`));
const gunBodyModel={...gunModel,primitives:gunModel.primitives.filter(p=>['receiver','ammo-box'].includes(p.id))};
const rearDeck={modelCorners:registrationData.deckCorners,sourceCorners:registrationData.views.map(v=>v.bodyCorners)};
const mountModel=JSON.parse(fs.readFileSync(`${root}/references/mount/posed-model.json`));
const sha256=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const inside=(x,y,polygon)=>{let hit=false;for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){const a=polygon[i],b=polygon[j];if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])hit=!hit;}return hit;};
const area=ps=>Math.abs(ps.reduce((s,p,i)=>{const q=ps[(i+1)%ps.length];return s+p[0]*q[1]-p[1]*q[0];},0))/2;
const sourceBytes=Object.fromEntries(['body','gun'].flatMap(part=>['even','odd'].map(family=>{const key=`${part}-${family}`,bytes=fs.readFileSync(`${root}/sources/${key}.png`);if(sha256(bytes)!==registrationData.sources[key])throw Error(`Stale registration ${key}`);return[key,bytes];})));
for (const [partIndex, part] of ['body','machine_gun'].entries()) {
  const gm = JSON.parse(fs.readFileSync(`${root}/references/${part}/manifest.json`));
  for (const [direction, heading] of contract.headings.entries()) {
    const view=registrationData.views[direction],source=view.cell,sourceKey=`${part==='body'?'body':'gun'}-${view.sourceSet}`;
    const raw=PNG.sync.read(sourceBytes[sourceKey]);
    const src = extractCell(raw, { column: source % 4, row: Math.floor(source / 4), columns: 4, rows: 2 });
    const guide = extractCell(PNG.sync.read(fs.readFileSync(`${root}/references/${part}/guide-${heading}.png`)));
    const principalExtentScale = guide.stats.principalExtent / src.stats.principalExtent / gm.pixelsPerUnit * worldPerMetre / worldScale;
    let scale, registration;
    if(part==='body'){
      const corners=view.bodyScaleCorners;
      const sourceArea=area(corners);
      const targetArea=area(registrationData.bodyScaleModelCorners.map(p=>projectPoint(p,{heading,elevationAboveGround:55,pixelsPerUnit:worldPerMetre/worldScale})));
      scale=Math.sqrt(targetArea/sourceArea);
      registration={method:'large-upper-body-model-area-rear-deck-pinned',corners,sourceArea,targetArea};
    }else{
      const polygon=view.gunBodyPolygon;
      const selected=src.core.filter(p=>inside(p%src.w+src.sourceCell.left,Math.floor(p/src.w)+src.sourceCell.top,polygon));
      const sourceArea=selected.length;
      const component=renderGuide(gunBodyModel,{heading,elevationAboveGround:55,pixelsPerUnit:gm.pixelsPerUnit,size:1024,padding:16});
      const targetArea=component.pixels/gm.pixelsPerUnit**2*(worldPerMetre/worldScale)**2;
      scale=Math.sqrt(targetArea/sourceArea);
      registration={method:'receiver-and-feed-box-model-silhouette-area',polygon,sourceArea,modelArea:component.pixels,targetArea};

    }
    const bodyCenter=part==='body'?rearDeck.sourceCorners[direction].reduce((a,p)=>a.map((v,i)=>v+p[i]/4),[0,0]):null;
    const pivot = (bodyCenter??view.pole).map((n,i) => n - (i ? src.sourceCell.top : src.sourceCell.left));
    const projected = projectPoint(part==='body'?[-1.2,0,.95]:[-1.2,0,1.01], { heading, elevationAboveGround: 55, pixelsPerUnit: worldPerMetre / worldScale });
    const sourcePivot = [pivot[0] - (projected[0] - 512) / scale, pivot[1] - (projected[1] - 470) / scale];
    const target = [160,176], frame = partIndex * 16 + direction;
    const ox = target[0] - sourcePivot[0] * scale, oy = target[1] - sourcePivot[1] * scale;
    const sums = new Float64Array(size * size * 6); let clipped = 0;
    for (const p of src.body) {
      const i = p * 4, r = src.rgba[i] / 255, g = src.rgba[i+1] / 255, b = src.rgba[i+2] / 255;
      const alpha = src.rgba[i+3] / 255, m = materialMask(r*255,g*255,b*255), pa = alpha*m, fa = alpha-pa;
      const layers = [(r-(r-g)*m)*fa,g*fa,(b-(b-g)*m)*fa,fa,Math.max(r,g,b)*pa,pa];
      const x0 = p % src.w * scale + ox, y0 = Math.floor(p / src.w) * scale + oy, x1 = x0+scale, y1 = y0+scale;
      if (x0 < 0 || y0 < 0 || x1 > size || y1 > size) clipped++;
      for (let y = Math.max(0,Math.floor(y0)); y < Math.min(size,Math.ceil(y1)); y++) {
        for (let x = Math.max(0,Math.floor(x0)); x < Math.min(size,Math.ceil(x1)); x++) {
          const coverage = Math.max(0,Math.min(x1,x+1)-Math.max(x0,x))*Math.max(0,Math.min(y1,y+1)-Math.max(y0,y));
          const j = (y*size+x)*6; for (let c=0;c<6;c++) sums[j+c] += layers[c]*coverage;
        }
      }
    }
    if(part==='body'){
      // Deck-to-plate lines terminate at the actual brown-deck corners in the source art.
      const signs=[[1,-1],[1,1],[-1,1],[-1,-1]];
      const toFrame=p=>[target[0]+(p[0]-src.sourceCell.left-sourcePivot[0])*scale,target[1]+(p[1]-src.sourceCell.top-sourcePivot[1])*scale];
      for(let corner=0;corner<4;corner++){
        const end=toFrame(rearDeck.sourceCorners[direction][corner]);
        const [f,r]=signs[corner],q=projectPoint([-1.2+f*.4,r*.4,.96],{heading,elevationAboveGround:55,pixelsPerUnit:worldPerMetre/worldScale});
        const start=[target[0]+q[0]-512,target[1]+q[1]-470],dx=end[0]-start[0],dy=end[1]-start[1],length2=dx*dx+dy*dy;
        for(let y=Math.floor(Math.min(start[1],end[1])-1);y<=Math.ceil(Math.max(start[1],end[1])+1);y++)for(let x=Math.floor(Math.min(start[0],end[0])-1);x<=Math.ceil(Math.max(start[0],end[0])+1);x++){
          if(x<0||y<0||x>=size||y>=size)throw Error('Clipped deck line');let coverage=0;
          for(let sy=0;sy<4;sy++)for(let sx=0;sx<4;sx++){
            const px=x+(sx+.5)/4,py=y+(sy+.5)/4,t=Math.max(0,Math.min(1,((px-start[0])*dx+(py-start[1])*dy)/length2));
            if(Math.hypot(px-start[0]-t*dx,py-start[1]-t*dy)<=.45)coverage+=1/16;
          }
          if(!coverage)continue;const i=(y*size+x)*6;
          for(let c=0;c<6;c++)sums[i+c]*=1-coverage;
          for(let c=0;c<3;c++)sums[i+c]+=[196,183,160][c]/255*coverage;sums[i+3]+=coverage;
        }
      }
      const plate=renderGuide(mountModel,{heading,elevationAboveGround:55,pixelsPerUnit:worldPerMetre/worldScale*4,size:1024,padding:16}).png;
      const native=new Float64Array(size*size*4);
      for(let y=0;y<1024;y++)for(let x=0;x<1024;x++){
        const i=(y*1024+x)*4;if(!plate.data[i+3])continue;
        const dx=Math.floor(target[0]+(x-512)/4),dy=Math.floor(target[1]+(y-470)/4);
        if(dx<0||dy<0||dx>=size||dy>=size)throw Error('Clipped native mount');
        const j=(dy*size+dx)*4,a=plate.data[i+3]/255/16;
        for(let c=0;c<3;c++)native[j+c]+=plate.data[i+c]/255*a;
        native[j+3]+=a;
      }
      for(let p=0;p<size*size;p++){
        const i=p*6,j=p*4,a=native[j+3];if(!a)continue;
        for(let c=0;c<6;c++)sums[i+c]*=1-a;
        for(let c=0;c<3;c++)sums[i+c]+=native[j+c];sums[i+3]+=a;
      }
    }
    if (clipped) throw Error(`Clipped ${part} ${heading}`);
    let l=size,t=size,r=-1,b=-1;
    for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
      const i=(y*size+x)*6,p=(Math.floor(frame/6)*size+y)*width+(frame%6)*size+x,j=p*4,fa=sums[i+3],pa=sums[i+5];
      if (fa+pa<=0) continue;
      fixed.data.set([fa?Math.round(sums[i]/fa*255):0,fa?Math.round(sums[i+1]/fa*255):0,fa?Math.round(sums[i+2]/fa*255):0,Math.round((pa<1?fa/(1-pa):0)*255)],j);
      const light=pa?Math.round(sums[i+4]/pa*255):0; paint.data.set([light,light,light,Math.round(pa*255)],j);
      expected[p]=Math.round((fa+pa)*255);
      if (fa+pa>8/255) {l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);}
    }
    origins.push(target); bounds.push({x:l,y:t,width:r-l+1,height:b-t+1});
    records.push({part,heading,frame,sourceKey,sourceCellIndex:source,sourceCell:src.sourceCell,sourcePivot,
      attachmentPoint:pivot,texturePivot:target,scale,principalExtentScale,worldScale,worldPerMetre,
      registration,clipped,sourceSha256:sha256(sourceBytes[sourceKey]),
      principalAngleErrorDegrees:Math.abs(((src.stats.principalAngleDegrees-guide.stats.principalAngleDegrees+270)%180)-90)});
  }
}
let maxError=0;
for (const team of [0xffffff,0x0072b2,0xd55e00]) {
  const rgba=composeTeamPaintRgba(fixed.data,paint.data,team);
  for (let p=0;p<expected.length;p++) maxError=Math.max(maxError,Math.abs(rgba[p*4+3]-expected[p]));
}
if (maxError>1) throw Error('Alpha error');
const neutral=new PNG({width,height}); neutral.data.set(composeTeamPaintRgba(fixed.data,paint.data,0xffffff));
const url='/assets/rigs/kriegsia-scout-sixteen-v1/review/',version='scout-sixteen-size-review-2';
const spec={enabled:true,unit:'scout_car',image:url+`scout-neutral.png?v=${version}`,imageVersion:version,
  frameWidth:size,frameHeight:size,frameColumns:6,frameCount:32,idleFrame:0,
  directional:{firstFacing:-Math.PI/2,directionCount:16,runFrames:0,firingFrames:0},uprightBillboard:true,
  worldScale:worldScale*relativeScale,anchorX:0.5,anchorY:0.5,frameOrigins:origins,groundContactShadow:true,
  tankDirectionalParts:true,rotationPivot:[-1.2,0,1.01],worldPerMetre:worldPerMetre*relativeScale,fixedMount:{plateCenter:[-1.2,0,.97],plateSize:[.8,.8,.06],contact:[-1.2,0,1.01]},
  poseGeometry:{frameBounds:bounds,topByDirection:Array.from({length:16},(_,i)=>Math.min(bounds[i].y,bounds[i+16].y))},
  teamPaint:{baseImage:url+`scout-fixed.png?v=${version}`,paintImage:url+`scout-paint.png?v=${version}`},
  targetColorAdjustment:{brightness:100,saturation:100,hue:100}};
spec.muzzleOffsets=records.filter(r=>r.part==='machine_gun').map((r,i)=>registrationData.views[i].tip.map((n,c)=>(n-(c?r.sourceCell.top:r.sourceCell.left)-r.sourcePivot[c])*r.scale*worldScale*relativeScale));
const packing={status:'candidate-local-preview-only-not-appearance-approved',records,alphaCoverageErrorMax:maxError};
const write=(file,bytes)=>{if(process.argv.includes('--check')){if(!fs.existsSync(file)||!fs.readFileSync(file).equals(Buffer.from(bytes)))throw Error(`Stale generated file ${file}`);}else fs.writeFileSync(file,bytes);};
fs.mkdirSync(`${root}/review`,{recursive:true});
for (const [n,p] of Object.entries({fixed,paint,neutral})) write(`${root}/review/scout-${n}.png`,PNG.sync.write(p));
write(`${root}/review/strip.json`,JSON.stringify(spec,null,2)); write(`${root}/packing.json`,JSON.stringify(packing,null,2));
write('client/src/renderer/rigs/scout_sixteen_metadata.js','// Generated by scripts/art/pack-scout-sixteen.mjs; sixteen independent body/weapon headings.\nexport const SCOUT_SIXTEEN_STRIP = '+JSON.stringify(spec,null,2)+';\n');
console.log(JSON.stringify({views:32,clipped:0,alphaError:maxError}));
