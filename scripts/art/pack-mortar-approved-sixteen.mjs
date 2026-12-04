import fs from 'node:fs';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {PNG} from 'pngjs';
import {projectPoint} from './unit-pose-guide/geometry.mjs';
import {extractCell} from './kriegsia-angle-candidate-pixels.mjs';
import {rasterizeInfantryFrame} from './infantry-packing.mjs';
import {STRIPS as PREVIOUS} from '../../client/src/renderer/rigs/mortar_approved_metadata.js';
import {composeTeamPaintRgba} from '../../client/src/renderer/rigs/team_paint.js';

const root='client/assets/rigs/mortar-approved-sixteen-v1',check=process.argv.includes('--check');
const write=(path,data)=>{if(check)assert.ok(fs.readFileSync(path).equals(Buffer.from(data)),path);else{fs.mkdirSync(path.slice(0,path.lastIndexOf('/')),{recursive:true});fs.writeFileSync(path,data);}};
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const approved=JSON.parse(fs.readFileSync('client/assets/rigs/mortar-approved-five-v1/registration.json'));
const annotation=JSON.parse(fs.readFileSync(root+'/annotations.json'));
const names=['north','nne','ne','ene','east','ese','se','sse','south','ssw','sw','wsw','west','wnw','nw','nnw'];
const modelBytes=fs.readFileSync(root+'/references/posed-model.json'),model=JSON.parse(modelBytes),mount=model.primitives.find(p=>p.id==='mount');
const [f,r,z]=mount.center,[df,dr,dz]=mount.size;
const modelCorners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>[f+a*df/2,r+b*dr/2,z+dz/2]);
const area=p=>Math.abs(p.reduce((sum,a,i)=>{const b=p[(i+1)%p.length];return sum+a[0]*b[1]-b[0]*a[1];},0))/2;
const center=p=>[0,1].map(k=>p.reduce((sum,v)=>sum+v[k],0)/p.length);
const worldPerMetre=8.05,worldScale=.5,size=160,origin=[80,100],strips=[],records=[];
const board=new PNG({width:640,height:640});
for(const[index,heading]of names.entries()){
 const old=approved.records.find(v=>v.heading===heading),fresh=annotation.views.find(v=>v.index===index);
 let sourceFile,cell,sourceCorners;
 if(old){
  sourceFile=heading==='ne'?'client/assets/rigs/mortar-directional-candidate-v1/sources/mortar-ne.png':'client/assets/rigs/mortar-approved-five-v1/sources/cardinals.png';
  const raw=PNG.sync.read(fs.readFileSync(sourceFile));
  cell=heading==='ne'?extractCell(raw):extractCell(raw,{column:old.cell%2,row:Math.floor(old.cell/2),columns:2,rows:2});
  sourceCorners=old.sourceCorners;
 }else{
  assert.ok(fresh,heading);sourceFile=`${root}/sources/${fresh.sheet}.png`;
  const layout=JSON.parse(fs.readFileSync(`${root}/references/${fresh.sheet}/layout.json`));
  cell=extractCell(PNG.sync.read(fs.readFileSync(sourceFile)),{column:fresh.cell%layout.columns,row:Math.floor(fresh.cell/layout.columns),columns:layout.columns,rows:layout.rows});
  sourceCorners=fresh.corners;
 }
 assert.equal(cell.border,0,heading+' clipped source');cell.body=[];
 for(let p=0;p<cell.w*cell.h;p++)if(cell.rgba[p*4+3])cell.body.push(p);
 const projected=modelCorners.map(p=>projectPoint(p,{heading,elevationAboveGround:55,pixelsPerUnit:worldPerMetre,anchor:[0,0,0]}).slice(0,2));
 const modelArea=area(projected),sourceArea=area(sourceCorners),worldPerSourcePixel=Math.sqrt(modelArea/sourceArea);
 const sc=center(sourceCorners),mc=center(projected),sourcePivot=sc.map((n,k)=>n-(mc[k]-[512,470][k])/worldPerSourcePixel);
 const target=Object.fromEntries(['fixed','paint','coverage'].map(k=>[k,new PNG({width:size,height:size})]));
 const packed=rasterizeInfantryFrame({cell,sourceWorldUnitsPerPixel:worldPerSourcePixel,sourcePivot,texturePivot:origin,target,frame:0,columns:1,frameWidth:size});
 let coverageError=0;for(const color of[0xffffff,0x0072b2,0xd55e00]){const rgba=composeTeamPaintRgba(target.fixed.data,target.paint.data,color);for(let p=3;p<rgba.length;p+=4)coverageError=Math.max(coverageError,Math.abs(rgba[p]-target.coverage.data[p]));}assert.ok(coverageError<=1);
 const neutral=new PNG({width:size,height:size});neutral.data.set(composeTeamPaintRgba(target.fixed.data,target.paint.data,0xffffff));
 for(const[name,png]of Object.entries({fixed:target.fixed,paint:target.paint,neutral})){
  const bytes=PNG.sync.write(png);
  if(old)assert.ok(fs.readFileSync(`client/assets/rigs/mortar-approved-five-v1/generated/${heading}-${name}.png`).equals(bytes),'Prior approved pixels changed: '+heading+' '+name);
  else write(`${root}/generated/${heading}-${name}.png`,bytes);
 }
 PNG.bitblt(neutral,board,0,0,size,size,index%4*size,Math.floor(index/4)*size);
 const spriteCorners=sourceCorners.map(p=>p.map((n,k)=>(n-sourcePivot[k])*packed.scale+origin[k]));
 const targetCorners=projected.map(p=>p.map((n,k)=>(n-[512,470][k])/worldScale+origin[k]));
 let residual=Infinity;
 for(const reversed of[false,true])for(let shift=0;shift<4;shift++){
  const ordered=reversed?[...targetCorners].reverse():targetCorners;
  residual=Math.min(residual,Math.sqrt(spriteCorners.reduce((sum,p,i)=>sum+p.reduce((s,n,k)=>s+(n-ordered[(i+shift)%4][k])**2,0),0)/4)*worldScale);
 }
 assert.ok(residual<1.5,heading+' bad carriage projection: '+residual);
 const url=`/assets/rigs/mortar-approved-sixteen-v1/generated/${heading}-`;
 const prior=PREVIOUS.find(p=>p.supportWeaponHeadingIndices[0]===index);
 strips.push(prior||{...PREVIOUS[0],image:url+'neutral.png',imageVersion:'mortar-approved-sixteen-v1-'+heading,frameOrigins:[origin],supportWeaponHeadingIndices:[index],directional:{firstFacing:-Math.PI/2+index*Math.PI/8,directionCount:1,runFrames:0,firingFrames:0},poseGeometry:{frameBounds:[packed.bounds]},teamPaint:{baseImage:url+'fixed.png',paintImage:url+'paint.png'}});
 records.push({heading,index,status:'user-approved-static-art',sourceFile,sourceSha256:sha(fs.readFileSync(sourceFile)),sourceCell:cell.sourceCell,sourceCorners,modelCorners,worldPerSourcePixel,sourcePivot,cornerResidualRmsWorldPixels:residual,annotationUncertaintySourcePixels:old?old.annotationUncertaintySourcePixels:annotation.annotationUncertaintySourcePixels,packed,maxCoverageError:coverageError});
}
write(root+'/review/neutral-sixteen.png',PNG.sync.write(board));
write(root+'/registration.json',JSON.stringify({status:'user-approved-all-sixteen',worldPerMetre,worldScale,headingOrder:names,firstFacing:-Math.PI/2,step:Math.PI/8,modelSha256:sha(modelBytes),method:'Uniform carriage-top area scale and common-model ground registration; no silhouette fit, stretching or bitmap rotation.',records},null,2)+'\n');
write('client/src/renderer/rigs/mortar_sixteen_metadata.js','// User-approved sixteen-direction static mortar family.\nexport const STRIPS='+JSON.stringify(strips)+';\n');
console.log(JSON.stringify({check,views:records.map(v=>({heading:v.heading,residual:v.cornerResidualRmsWorldPixels})),worldPerMetre}));
