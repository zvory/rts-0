import fs from 'node:fs';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {PNG} from 'pngjs';
import {projectPoint,renderGuide} from './unit-pose-guide/geometry.mjs';
import {extractCell} from './kriegsia-angle-candidate-pixels.mjs';
import {rasterizeInfantryFrame} from './infantry-packing.mjs';
import {composeTeamPaintRgba} from '../../client/src/renderer/rigs/team_paint.js';

const root='client/assets/rigs/mortar-approved-five-v1',check=process.argv.includes('--check');
const write=(path,data)=>{if(check)assert.ok(fs.readFileSync(path).equals(Buffer.from(data)),path);else{fs.mkdirSync(path.slice(0,path.lastIndexOf('/')),{recursive:true});fs.writeFileSync(path,data);}};
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const sheetFile=root+'/sources/cardinals.png',neFile='client/assets/rigs/mortar-directional-candidate-v1/sources/mortar-ne.png';
const sheetBytes=fs.readFileSync(sheetFile),neBytes=fs.readFileSync(neFile);
const sheet=PNG.sync.read(sheetBytes),ne=PNG.sync.read(neBytes);
// Clockwise screen-space corners of the SAME upper carriage surface, not its
// lower extrusion or wheel/barrel silhouette. Occluded corners are inferred from
// adjoining straight edges. Keep their annotation uncertainty explicit.
const views=[
 {heading:'north',index:0,cell:0,corners:[[230,275],[395.5,275],[395.5,380],[230,380]]},
 {heading:'ne',index:2,cell:null,corners:[[460,627.5],[606.5,513.5],[796,655.5],[649.5,769.5]]},
 {heading:'east',index:4,cell:1,corners:[[850,230],[984.5,230],[984.5,369.5],[850,369.5]]},
 {heading:'south',index:8,cell:2,corners:[[220,852.5],[399.5,852.5],[399.5,960.5],[220,960.5]]},
 {heading:'west',index:12,cell:3,corners:[[853.5,846],[994,846],[994,990],[853.5,990]]},
];
const modelPath=root+'/references/hollow-guide/posed-model.json',modelBytes=fs.readFileSync(modelPath),model=JSON.parse(modelBytes);
const mount=model.primitives.find(p=>p.id==='mount');assert.equal(mount.shape,'box');
const [f,r,z]=mount.center,[df,dr,dz]=mount.size;
const corners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>[f+a*df/2,r+b*dr/2,z+dz/2]);
const area=p=>Math.abs(p.reduce((sum,a,i)=>{const b=p[(i+1)%p.length];return sum+a[0]*b[1]-b[0]*a[1];},0))/2;
const center=p=>[0,1].map(k=>p.reduce((sum,v)=>sum+v[k],0)/p.length);
const worldPerMetre=8.05,worldScale=.5,size=160,origin=[80,100],strips=[],records=[];
const scale3=point=>point.map(n=>n*worldPerMetre);
const tubeBox=(id,start,end,radius)=>{
 const delta=end.map((v,i)=>v-start[i]),length=Math.hypot(...delta);
 return{id,center:scale3(start.map((v,i)=>(v+end[i])/2)),
  size:scale3([length,2*radius,2*radius]),yaw:Math.atan2(delta[1],delta[0]),
  pitch:Math.atan2(delta[2],Math.hypot(delta[0],delta[1]))};
};
const shadowBoxes=[];
for(const part of model.primitives){
 if(part.shape==='box')shadowBoxes.push({id:part.id,center:scale3(part.center),size:scale3(part.size),yaw:part.yaw||0,pitch:part.pitch||0});
 else if(part.shape==='tube')shadowBoxes.push(tubeBox(part.id,part.start,part.end,part.radius));
 else if(part.id==='tube-outer-wall'){
  const ring=(mesh,parity)=>[0,1,2].map(k=>mesh.vertices.filter((_,i)=>i%2===parity).reduce((sum,p)=>sum+p[k],0)/(mesh.vertices.length/2));
  const rim=model.primitives.find(p=>p.id==='muzzle-outer-rim');
  const start=ring(part,0),end=ring(rim,1),rimStart=ring(rim,0);
  const radius=Math.max(Math.hypot(...part.vertices[0].map((v,i)=>v-start[i])),Math.hypot(...rim.vertices[0].map((v,i)=>v-rimStart[i])));
  shadowBoxes.push(tubeBox('tube-and-rim',start,end,radius));
 }
}
const contactPoints=model.primitives.filter(p=>p.id?.startsWith('tire-')).map(p=>({
 x:(p.start[0]+p.end[0])/2*worldPerMetre,y:(p.start[1]+p.end[1])/2*worldPerMetre,
 rx:p.radius*worldPerMetre*.7,ry:Math.abs(p.end[1]-p.start[1])*worldPerMetre*.65,
}));
write(root+'/shadow-model.json',JSON.stringify({modelPath,modelSha256:sha(modelBytes),worldPerMetre,
 method:'Boxes derived from model box dimensions and tube endpoints/radii; outer tube mesh ring centres supply the combined tube/rim box. Interior bore surfaces do not cast separate boxes.',boxes:shadowBoxes,contactPoints},null,2)+'\n');
const board=new PNG({width:size*2*views.length,height:size*4});
const line=(png,a,b,color)=>{const length=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])*2));for(let i=0;i<=length;i++){const x=Math.round(a[0]+(b[0]-a[0])*i/length),y=Math.round(a[1]+(b[1]-a[1])*i/length);if(x>=0&&x<png.width&&y>=0&&y<png.height)png.data.set([...color,255],(y*png.width+x)*4);}};
for(const [viewIndex,v]of views.entries()){
 const cell=v.cell===null?extractCell(ne):extractCell(sheet,{column:v.cell%2,row:Math.floor(v.cell/2),columns:2,rows:2});
 assert.equal(cell.border,0);cell.body=[];for(let p=0;p<cell.w*cell.h;p++)if(cell.rgba[p*4+3])cell.body.push(p);
 const sourceCorners=v.corners.map(p=>[p[0]-cell.sourceCell.left,p[1]-cell.sourceCell.top]);
 const projected=corners.map(p=>projectPoint(p,{heading:v.heading,elevationAboveGround:55,pixelsPerUnit:worldPerMetre,anchor:[0,0,0]}).slice(0,2));
 const modelArea=area(projected),sourceArea=area(sourceCorners),worldPerSourcePixel=Math.sqrt(modelArea/sourceArea);
 const sc=center(sourceCorners),mc=center(projected);
 const sourcePivot=sc.map((n,k)=>n-(mc[k]-[512,470][k])/worldPerSourcePixel);
 const target=Object.fromEntries(['fixed','paint','coverage'].map(k=>[k,new PNG({width:size,height:size})]));
 const packed=rasterizeInfantryFrame({cell,sourceWorldUnitsPerPixel:worldPerSourcePixel,sourcePivot,texturePivot:origin,target,frame:0,columns:1,frameWidth:size});
 let coverageError=0;for(const color of[0xffffff,0x0072b2,0xd55e00]){const rgba=composeTeamPaintRgba(target.fixed.data,target.paint.data,color);for(let p=3;p<rgba.length;p+=4)coverageError=Math.max(coverageError,Math.abs(rgba[p]-target.coverage.data[p]));}assert.ok(coverageError<=1);
 const neutral=new PNG({width:size,height:size});neutral.data.set(composeTeamPaintRgba(target.fixed.data,target.paint.data,0xffffff));
 for(const[name,png]of Object.entries({fixed:target.fixed,paint:target.paint,neutral}))write(`${root}/generated/${v.heading}-${name}.png`,PNG.sync.write(png));
 const spriteCorners=sourceCorners.map(p=>p.map((n,k)=>(n-sourcePivot[k])*packed.scale+origin[k]));
 const modelCorners=projected.map(p=>p.map((n,k)=>(n-[512,470][k])/worldScale+origin[k]));
 let bestResidual=Infinity;
 for(const reversed of[false,true])for(let shift=0;shift<4;shift++){
  const ordered=(reversed?[...modelCorners].reverse():modelCorners);
  const residual=Math.sqrt(spriteCorners.reduce((sum,p,i)=>sum+p.reduce((s,n,k)=>s+(n-ordered[(i+shift)%4][k])**2,0),0)/4)*worldScale;
  bestResidual=Math.min(bestResidual,residual);
 }
 assert.ok(bestResidual<1.5,'Carriage corner residual exceeds 1.5 world pixels');
 const overlay=new PNG({width:size,height:size});overlay.data.set(neutral.data);
 for(let i=0;i<4;i++){line(overlay,spriteCorners[i],spriteCorners[(i+1)%4],[255,180,0]);line(overlay,modelCorners[i],modelCorners[(i+1)%4],[0,255,255]);}
 // Geometry comparison uses the same physical scale and common ground anchor.
 const framedModel={...model,anchor:[0,0,(origin[1]-size*470/1024)/(Math.cos(55*Math.PI/180)*(worldPerMetre/worldScale))]};
 const guide=renderGuide(framedModel,{heading:v.heading,elevationAboveGround:55,pixelsPerUnit:worldPerMetre/worldScale,size,padding:1}).png;
 for(let y=0;y<size*2;y++)for(let x=0;x<size*2;x++)for(const[row,png]of[[0,overlay],[1,guide]]){
  const src=(Math.floor(y/2)*size+Math.floor(x/2))*4,dst=((row*size*2+y)*board.width+viewIndex*size*2+x)*4;
  board.data.set(png.data.subarray(src,src+4),dst);
 }
 const url=`/assets/rigs/mortar-approved-five-v1/generated/${v.heading}-`;
 strips.push({enabled:true,unit:'mortar_team',image:url+'neutral.png',imageVersion:'mortar-approved-five-v1-'+v.heading,frameWidth:size,frameHeight:size,frameCount:1,idleFrame:0,worldScale,uprightBillboard:true,anchorX:.5,anchorY:.5,frameOrigins:[origin],supportWeaponHeadingIndices:[v.index],directional:{firstFacing:-Math.PI/2+v.index*Math.PI/8,directionCount:1,runFrames:0,firingFrames:0},frameDirections:[0],groundContactShadow:true,groundContactPoints:contactPoints,shadowVolumesByFrame:[shadowBoxes],poseGeometry:{frameBounds:[packed.bounds]},teamPaint:{baseImage:url+'fixed.png',paintImage:url+'paint.png'},targetColorAdjustment:{brightness:100,saturation:100,hue:100}});
 assert.ok(Math.abs(sourceArea*worldPerSourcePixel**2-modelArea)<1e-8);
 records.push({...v,sourceCorners,sourceSha256:sha(v.cell===null?neBytes:sheetBytes),modelCorners:corners,projectedModelCorners:projected,sourceArea,modelArea,worldPerSourcePixel,sourcePivot,annotationUncertaintySourcePixels:v.heading==='ne'?10:6,cornerResidualRmsWorldPixels:bestResidual,packed,maxCoverageError:coverageError});
}
write(root+'/review/comparison.png',PNG.sync.write(board));
write(root+'/registration.json',JSON.stringify({method:'Uniform scale from corresponding carriage-top polygon area; translate corresponding polygon centroids to the model ground origin. No bitmap rotation, nonuniform scaling, whole-outline fitting or heading-specific physical model scale.',worldPerMetre,worldScale,modelSha256:sha(modelBytes),modelPath,records},null,2)+'\n');
write('client/src/renderer/rigs/mortar_approved_metadata.js','// Five user-approved static mortar views, +15 percent model-calibrated scale.\nexport const STRIPS='+JSON.stringify(strips)+';\n');
console.log(JSON.stringify({check,views:records.map(v=>({heading:v.heading,worldPerSourcePixel:v.worldPerSourcePixel,cornerResidualWorldPixels:v.cornerResidualRmsWorldPixels}))}));
