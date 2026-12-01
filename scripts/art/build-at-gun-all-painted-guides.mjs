import fs from 'node:fs';
import {PNG} from 'pngjs';
import {pose} from './build-at-gun-pair-guides.mjs';
import {renderGuide} from './unit-pose-guide/geometry.mjs';
const root='client/assets/rigs/anti-tank-all-painted-candidate-v1';
for(const dir of ['references','sources','prompts','generated'])fs.mkdirSync(root+'/'+dir,{recursive:true});
fs.copyFileSync('client/assets/rigs/anti-tank-pair-candidate-v1/references/rig.json',root+'/references/rig.json');
for(const [pair,headings] of Object.entries({ns:['north','south'],ew:['east','west'],nesw:['ne','sw'],nwse:['nw','se'],nnwsse:['nnw','sse'],nnessw:['nne','ssw'],enewsw:['ene','wsw'],esewnw:['ese','wnw']})){
 for(const action of ['layers','setup']){
  const columns=action==='layers'?3:4,rows=action==='layers'?2:4,sheet=new PNG({width:columns*512,height:rows*512});
  for(let d=0;d<2;d++)for(let phase=0;phase<(action==='layers'?3:8);phase++){
   const model=pose(action==='layers'?1:phase/7,0);
   if(action==='layers'&&phase>0)model.primitives=model.primitives.filter(p=>phase===1?p.group!=='recoil':p.group==='recoil');
   const index=d*(action==='layers'?3:8)+phase;
   const rendered=renderGuide(model,{heading:headings[d],size:512,pixelsPerUnit:70,elevationAboveGround:55});
   PNG.bitblt(rendered.png,sheet,0,0,512,512,index%columns*512,Math.floor(index/columns)*512);
  }
  fs.writeFileSync(root+'/references/'+pair+'-'+action+'-guide.png',PNG.sync.write(sheet));
 }
}
fs.writeFileSync(root+'/references/camera.json',JSON.stringify({elevationAboveGround:55,tiltFromVertical:35,guidePixelsPerMetre:70,worldPixelsPerMetre:14,cellSize:512,anchor:[256,235],pairs:{ns:['north','south'],ew:['east','west'],nesw:['ne','sw'],nwse:['nw','se'],nnwsse:['nnw','sse'],nnessw:['nne','ssw'],enewsw:['ene','wsw'],esewnw:['ese','wnw']},model:'rig.json'},null,2)+'\n');
