import fs from 'node:fs';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {PNG} from 'pngjs';
import {extractCell} from './kriegsia-angle-candidate-pixels.mjs';
import {rasterizeInfantryFrame} from './infantry-packing.mjs';
import {projectPoint} from './unit-pose-guide/geometry.mjs';
import {composeTeamPaintRgba} from '../../client/src/renderer/rigs/team_paint.js';

// Authoring-only, one-heading candidate. Reuse the shared material/area sampler.
const root = 'client/assets/rigs/mortar-directional-candidate-v1';
const check = process.argv.includes('--check');
const write = (file, bytes) => {
  if (check) assert.ok(fs.readFileSync(file).equals(Buffer.from(bytes)), `Stale ${file}`);
  else { fs.mkdirSync(file.slice(0, file.lastIndexOf('/')), {recursive:true}); fs.writeFileSync(file, bytes); }
};
const sourceFile = `${root}/sources/mortar-ne.png`;
const sourceBytes = fs.readFileSync(sourceFile);
const source = PNG.sync.read(sourceBytes);
const cell = extractCell(source);
assert.equal(cell.border, 0, 'Source clips canvas');
// Keep the entire generated soft matte, including alpha below the measurement threshold.
cell.body = [];
for (let p=0;p<source.width*source.height;p++) {
  if (!source.data[p*4+3]) continue;
  assert.ok(p%source.width>0 && p%source.width<source.width-1
    && Math.floor(p/source.width)>0 && Math.floor(p/source.width)<source.height-1,
  'Soft alpha clips source canvas');
  cell.body.push(p);
}
// Manually annotated outer wheel hub centres, ~8 source-pixel uncertainty.
// These correspond to the editable model's outer axle ends, not whole-image bounds.
const sourceHubs = [[495,555], [794,802]];
const modelHubs = [[-.3,-1,.48], [-.3,1,.48]];
const worldPerMetre = 14;
const projected = modelHubs.map(p => projectPoint(p, {heading:'ne', pixelsPerUnit:worldPerMetre}));
const sourceSpan = Math.hypot(...sourceHubs[1].map((v,i) => v-sourceHubs[0][i]));
const worldSpan = Math.hypot(...projected[1].map((v,i) => v-projected[0][i]).slice(0,2));
const worldPerSourcePixel = worldSpan/sourceSpan;
const sourcePivot = [0,1].map(i => (sourceHubs[0][i]+sourceHubs[1][i])/2
  - ((projected[0][i]+projected[1][i])/2-[512,470][i])/worldPerSourcePixel);
const size = 256, texturePivot = [128,160];
const target = Object.fromEntries(['fixed','paint','coverage'].map(k => [k,new PNG({width:size,height:size})]));
const packed = rasterizeInfantryFrame({cell,sourceWorldUnitsPerPixel:worldPerSourcePixel,
  sourcePivot,texturePivot,target,frame:0,columns:1,frameWidth:size});
let coverageError = 0;
for (const color of [0xffffff,0x0072b2,0xd55e00]) {
  const rgba = composeTeamPaintRgba(target.fixed.data,target.paint.data,color);
  for (let i=3;i<rgba.length;i+=4) coverageError=Math.max(coverageError,Math.abs(rgba[i]-target.coverage.data[i]));
}
assert.ok(coverageError<=1, 'Material split changes coverage');
assert.ok(target.fixed.data.some((v,i)=>i%4===3&&v>0), 'Empty fixed material');
assert.ok(target.paint.data.some((v,i)=>i%4===3&&v>0), 'Empty team material');
const neutral=new PNG({width:size,height:size});
neutral.data.set(composeTeamPaintRgba(target.fixed.data,target.paint.data,0xffffff));
for (const [name,png] of Object.entries({fixed:target.fixed,paint:target.paint,neutral}))
  write(`${root}/generated/${name}.png`,PNG.sync.write(png));
const url='/assets/rigs/mortar-directional-candidate-v1/generated/';
const strip={enabled:true,unit:'mortar_team',image:url+'neutral.png',imageVersion:'candidate-v1',
  frameWidth:size,frameHeight:size,frameCount:1,idleFrame:0,worldScale:.5,
  uprightBillboard:true,anchorX:.5,anchorY:.5,frameOrigins:[texturePivot],
  groundContactShadow:true,poseGeometry:{frameBounds:[packed.bounds]},
  teamPaint:{baseImage:url+'fixed.png',paintImage:url+'paint.png'},
  targetColorAdjustment:{brightness:100,saturation:100,hue:100}};
write('client/src/renderer/rigs/mortar_prototype_metadata.js',
  '// Authoring-only NE candidate; no directional or animation completeness claimed.\nexport const STRIP='+JSON.stringify(strip)+';\n');
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
write(`${root}/registration.json`,JSON.stringify({status:'candidate-awaiting-user-visual-review',heading:'ne',
  sourceSha256:hash(sourceBytes),modelSha256:hash(fs.readFileSync(`${root}/references/posed-model.json`)),
  referenceSha256:[`${root}/references/guide/guide-ne.png`,
    'client/assets/rigs/roster-team-color-review/source/mortar_team-v3.png'].map(path=>({path,sha256:hash(fs.readFileSync(path))})),
  sourceHubs,modelHubs,annotationUncertaintySourcePixels:8,worldPerMetre,worldPerSourcePixel,
  sourcePivot,texturePivot,packing:packed,maxCoverageError:coverageError,
  limitations:['Single assembled static prototype; no setup/recoil/locomotion animation.',
    'All bearings display the same NE candidate in the isolated Lab profile.',
    'Generic contact shadow only; model-derived directional shadows await approved design.']},null,2)+'\n');
console.log(JSON.stringify({check,heading:'ne',clipped:packed.clipped,coverageError,bounds:packed.bounds}));
