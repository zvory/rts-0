import fs from 'node:fs';
import {PNG} from 'pngjs';
import {pose} from './build-at-gun-pair-guides.mjs';
import {renderGuide} from './unit-pose-guide/geometry.mjs';
const root='client/assets/rigs/anti-tank-pair-candidate-v2';
const sheet=new PNG({width:1536,height:1024});
for(let d=0;d<2;d++)for(let part=0;part<3;part++){
 const model=pose(1,0);
 if(part>0)model.primitives=model.primitives.filter(p=>part===1?p.group!=='recoil':p.group==='recoil');
 const guide=renderGuide(model,{heading:['ne','sw'][d],size:512,pixelsPerUnit:75,elevationAboveGround:55});
 PNG.bitblt(guide.png,sheet,0,0,512,512,part*512,d*512);
}
fs.writeFileSync(root+'/references/layer-guide.png',PNG.sync.write(sheet));
fs.copyFileSync('client/assets/rigs/anti-tank-pair-candidate-v1/references/rig.json',root+'/references/rig.json');
console.log('Rendered assembled / fixed carriage and legs / sliding recoil assembly at 55 degrees.');
