import fs from 'node:fs';
import crypto from 'node:crypto';
import { PNG } from 'pngjs';
import { extractCell, materialMask } from './kriegsia-angle-candidate-pixels.mjs';
import { projectPoint } from './unit-pose-guide/geometry.mjs';
import { composeTeamPaintRgba } from '../../client/src/renderer/rigs/team_paint.js';

const root = 'client/assets/rigs/kriegsia-tank-eight-review-v1';
const contract = JSON.parse(fs.readFileSync(`${root}/heading-contract.json`));
const deckLandmarks = JSON.parse(fs.readFileSync(`${root}/references/hull-deck-landmarks.json`));
const hullModel = JSON.parse(fs.readFileSync(`${root}/references/hull/posed-model.json`));
const deck = hullModel.primitives.find(p => p.id === deckLandmarks.provenance.primitiveId);
if (!deck || deck.shape !== 'box' || deck.yaw || deck.pitch) throw Error('Expected the unrotated upper deck box');
const size = 320, worldScale = 0.5, worldPerMetre = 11, width = 1280, height = 1280;
const fixed = new PNG({ width, height }), paint = new PNG({ width, height });
const expected = new Uint8Array(width * height), records = [], origins = [], bounds = [];
const sourceIndex = { hull: [4, 5, 6, 3, 0, 1, 2, 7], turret: [0, 1, 2, 3, 4, 5, 6, 7] };
const ringLandmarks = {
  hull: [[222,194],[660,193],[1109,195],[1552,198],[222,640],[659,640],[1104,643],[1561,645]],
  turret: [[221,274],[625,264],[1052,250],[1533,245],[221,645],[681,666],[1147,680],[1598,677]],
};
const tips = [[222,54],[764,93],[1285,220],[1686,346],[221,832],[544,777],[924,652],[1443,540]];
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const area = points => Math.abs(points.reduce((sum, p, i) => {
  const q = points[(i + 1) % points.length]; return sum + p[0] * q[1] - p[1] * q[0];
}, 0)) / 2;
const deckCorners = [[1,-1],[1,1],[-1,1],[-1,-1]].map(([f,r]) => [
  deck.center[0] + f * deck.size[0] / 2,
  deck.center[1] + r * deck.size[1] / 2,
  deck.center[2] + deck.size[2] / 2,
]);
const sourceBytes = Object.fromEntries(['hull','turret'].map(part => [part, fs.readFileSync(`${root}/sources/${part}-eight.png`)]));
if (sha256(sourceBytes.hull) !== deckLandmarks.provenance.sourceSha256) throw Error('Hull landmarks do not match source bytes');

for (const [partIndex, part] of ['hull','turret'].entries()) {
  const raw = PNG.sync.read(sourceBytes[part]);
  const gm = JSON.parse(fs.readFileSync(`${root}/references/${part}/manifest.json`));
  for (const [direction, heading] of contract.headings.entries()) {
    const source = sourceIndex[part][direction];
    const src = extractCell(raw, { column: source % 4, row: Math.floor(source / 4), columns: 4, rows: 2 });
    const guide = extractCell(PNG.sync.read(fs.readFileSync(`${root}/references/${part}/guide-${heading}.png`)));
    const principalExtentScale = guide.stats.principalExtent / src.stats.principalExtent / gm.pixelsPerUnit * worldPerMetre / worldScale;
    let scale, registration;
    if (part === 'hull') {
      const corners = deckLandmarks.headings.find(row => row.heading === heading)?.corners;
      if (!corners || corners.length !== 4) throw Error(`Missing deck corners for ${heading}`);
      const sourceArea = area(corners);
      const targetArea = area(deckCorners.map(p => projectPoint(p, {
        heading, elevationAboveGround: 55, pixelsPerUnit: worldPerMetre / worldScale,
      })));
      scale = Math.sqrt(targetArea / sourceArea);
      registration = { method: 'upper-deck-model-area', sourceArea, targetArea,
        deckCorners: corners, modelDeckAreaWorldPixels: targetArea * worldScale ** 2,
        previousDeckAreaWorldPixels: sourceArea * (principalExtentScale * worldScale) ** 2,
        packedDeckAreaWorldPixels: sourceArea * (scale * worldScale) ** 2 };
    } else {
      // The gun barrel's length/occlusion must not resize the rotating turret body.
      if (!src.paint.length || !guide.paint.length) throw Error(`Missing turret paint footprint for ${heading}`);
      scale = Math.sqrt(guide.paint.length / src.paint.length) / gm.pixelsPerUnit * worldPerMetre / worldScale;
      registration = { method: 'painted-turret-model-area', sourceArea: src.paint.length,
        guideArea: guide.paint.length,
        targetArea: guide.paint.length / gm.pixelsPerUnit ** 2 * (worldPerMetre / worldScale) ** 2 };
    }
    const pivot = ringLandmarks[part][source].map((n,i) => n - (i ? src.sourceCell.top : src.sourceCell.left));
    const projected = projectPoint([0.25,0,1.56], { heading, elevationAboveGround: 55, pixelsPerUnit: worldPerMetre / worldScale });
    const sourcePivot = [pivot[0] - (projected[0] - 512) / scale, pivot[1] - (projected[1] - 470) / scale];
    const target = [160,176], frame = partIndex * 8 + direction;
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
    if (clipped) throw Error(`Clipped ${part} ${heading}`);
    let l=size,t=size,r=-1,b=-1;
    for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
      const i=(y*size+x)*6,p=(Math.floor(frame/4)*size+y)*width+(frame%4)*size+x,j=p*4,fa=sums[i+3],pa=sums[i+5];
      if (fa+pa<=0) continue;
      fixed.data.set([fa?Math.round(sums[i]/fa*255):0,fa?Math.round(sums[i+1]/fa*255):0,fa?Math.round(sums[i+2]/fa*255):0,Math.round((pa<1?fa/(1-pa):0)*255)],j);
      const light=pa?Math.round(sums[i+4]/pa*255):0; paint.data.set([light,light,light,Math.round(pa*255)],j);
      expected[p]=Math.round((fa+pa)*255);
      if (fa+pa>8/255) {l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);}
    }
    origins.push(target); bounds.push({x:l,y:t,width:r-l+1,height:b-t+1});
    records.push({part,heading,frame,sourceCellIndex:source,sourceCell:src.sourceCell,sourcePivot,
      attachmentPoint:pivot,texturePivot:target,scale,principalExtentScale,worldScale,worldPerMetre,
      registration,clipped,sourceSha256:sha256(sourceBytes[part]),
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
const url='/assets/rigs/kriegsia-tank-eight-review-v1/review/',version='tank-eight-size-2';
const spec={enabled:true,unit:'tank',image:url+`tank-neutral.png?v=${version}`,imageVersion:version,
  frameWidth:size,frameHeight:size,frameColumns:4,frameCount:16,idleFrame:0,
  directional:{firstFacing:-Math.PI/2,directionCount:8,runFrames:0,firingFrames:0},uprightBillboard:true,
  worldScale,anchorX:0.5,anchorY:0.5,frameOrigins:origins,groundContactShadow:true,
  tankDirectionalParts:true,rotationPivot:[0.25,0,1.56],worldPerMetre,
  poseGeometry:{frameBounds:bounds,topByDirection:Array.from({length:8},(_,i)=>Math.min(bounds[i].y,bounds[i+8].y))},
  teamPaint:{baseImage:url+`tank-fixed.png?v=${version}`,paintImage:url+`tank-paint.png?v=${version}`},
  targetColorAdjustment:{brightness:100,saturation:100,hue:100}};
spec.muzzleOffsets=records.filter(r=>r.part==='turret').map((r,i)=>tips[i].map((n,c)=>(n-(c?r.sourceCell.top:r.sourceCell.left)-r.sourcePivot[c])*r.scale*worldScale));
const hullRows=records.filter(r=>r.part==='hull'),spread=values=>Math.max(...values)/Math.min(...values)-1;
const packing={status:'technical-checks-not-appearance-approval',hullHeadingRemap:sourceIndex.hull,
  reason:'Uniform physical model-area calibration, with ring-pinned registration; raw images are unchanged.',
  zeroClippedPixels:true,alphaCoverageErrorMax:maxError,
  hullDeckAreaSpreadBefore:spread(hullRows.map(r=>r.registration.previousDeckAreaWorldPixels)),
  hullDeckAreaSpreadAfter:spread(hullRows.map(r=>r.registration.packedDeckAreaWorldPixels)),records};
const write=(file,bytes)=>{if(process.argv.includes('--check')){if(!fs.existsSync(file)||!fs.readFileSync(file).equals(Buffer.from(bytes)))throw Error(`Stale generated file ${file}`);}else fs.writeFileSync(file,bytes);};
fs.mkdirSync(`${root}/review`,{recursive:true});
for (const [n,p] of Object.entries({fixed,paint,neutral})) write(`${root}/review/tank-${n}.png`,PNG.sync.write(p));
write(`${root}/review/strip.json`,JSON.stringify(spec,null,2)); write(`${root}/packing.json`,JSON.stringify(packing,null,2));
write('client/src/renderer/rigs/tank_eight_metadata.js','// Eight-direction tank approved for experimental graphics, 2026-11-29.\n// Uniform model-area normalization; N, NE, E, SE, S, SW, W, NW.\nexport const TANK_EIGHT_STRIP = '+JSON.stringify(spec,null,2)+';\n');
console.log(JSON.stringify({views:16,clipped:0,alphaError:maxError,deckAreaSpreadBefore:packing.hullDeckAreaSpreadBefore,deckAreaSpreadAfter:packing.hullDeckAreaSpreadAfter}));
