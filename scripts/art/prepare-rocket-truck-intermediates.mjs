import fs from 'node:fs';import {PNG}from 'pngjs';import {buildGuideFiles,parseArgs}from './render-unit-pose-guide.mjs';
const root='client/assets/rigs/rocket-truck-intermediate-eight-candidate-v1',model='client/assets/rigs/rocket-truck-raised-model-candidate-v4/truck-empty.json';
const headings=['nne','ene','ese','sse','ssw','wsw','wnw','nnw'],neighbors=[['north','ne'],['ne','east'],['east','se'],['se','south'],['south','sw'],['sw','west'],['west','nw'],['nw','north']];
const {files}=buildGuideFiles(parseArgs(['--model',model,'--heading',headings.join(','),'--pixels-per-unit','110']));
for(const[n,b]of files)fs.writeFileSync(`${root}/references/${n}`,b);
const guide=new PNG({width:2048,height:1024}),style=new PNG({width:2048,height:1024});
for(const[i,h]of headings.entries()){
 const p=PNG.sync.read(files.get(`guide-${h}.png`));for(let y=0;y<512;y++)for(let x=0;x<512;x++)guide.data.set(p.data.subarray((y*2*p.width+x*2)*4,(y*2*p.width+x*2)*4+4),((Math.floor(i/4)*512+y)*2048+i%4*512+x)*4);
 for(const[j,n]of neighbors[i].entries()){
  const a=PNG.sync.read(fs.readFileSync(`client/assets/rigs/rocket-truck-raised-eight-candidate-v1/sprites/truck/${n}.png`));
  for(let y=0;y<256;y++)for(let x=0;x<256;x++){const sx=Math.floor(x*a.width/256),sy=Math.floor(y*a.height/256),t=((Math.floor(i/4)*512+128+y)*2048+i%4*512+j*256+x)*4;style.data.set(a.data.subarray((sy*a.width+sx)*4,(sy*a.width+sx)*4+4),t);}
 }
}
fs.writeFileSync(`${root}/references/intermediate-guides.png`,PNG.sync.write(guide));fs.writeFileSync(`${root}/references/neighbor-style-pairs.png`,PNG.sync.write(style));
fs.copyFileSync('client/assets/rigs/rocket-truck-raised-eight-candidate-v1/sources/truck-eight.png',`${root}/references/approved-base-eight.png`);
fs.copyFileSync('client/assets/rigs/rocket-truck-raised-eight-candidate-v1/references/empty-low-profile/guide-east.png',`${root}/references/empty-low-profile.png`);
fs.writeFileSync(`${root}/heading-contract.json`,JSON.stringify({status:'fresh intermediate candidates; basic eight approved separately',headingOrder:headings,nearestApprovedHeadings:neighbors,camera:{elevationAboveGround:55,tiltFromVertical:35},launcherPitchDegrees:30,loaded:false},null,2)+'\n');
console.log('Prepared eight intermediate geometry guides and their approved neighboring style references.');
