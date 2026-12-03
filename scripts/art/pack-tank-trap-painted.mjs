import fs from 'node:fs';import {PNG} from 'pngjs';
const dir=process.argv[2] || 'client/assets/rigs/tank-trap-grounded-v2';const source=PNG.sync.read(fs.readFileSync(dir+'/source.png')),views=JSON.parse(fs.readFileSync(dir+'/views.json')),cell=source.width/2,out=new PNG({width:1024,height:256});
for(let v=0;v<4;v++){const ox=v%2*cell,oy=Math.floor(v/2)*cell;let lx=cell,ly=cell,hx=0,hy=0;for(let y=0;y<cell;y++)for(let x=0;x<cell;x++)if(source.data[((y+oy)*source.width+x+ox)*4+3]>64){lx=Math.min(lx,x);ly=Math.min(ly,y);hx=Math.max(hx,x);hy=Math.max(hy,y);}
const b=views[v].bounds;
// All variants span exactly one 32px tile. Preserve proportions and register
// the lowest ground-contact tip, rather than fitting/centering the whole outline.
const framePpu=4.5,targetWidth=32*framePpu,scale=targetWidth/(hx-lx+1);
const modelScale=targetWidth/((b.right-b.left)/3),w=144,h=Math.round((hy-ly+1)*scale);
const dx=56,groundOrigin=165.5,guideGroundOrigin=117.5;
const targetBottom=groundOrigin+(b.bottom/3-guideGroundOrigin)*modelScale;
const dy=Math.round(targetBottom-h);
if(dx<1 || dy<1 || dx+w>255 || dy+h>255)throw Error(`Tank-trap view ${v} would clip the atlas frame`);

for(let y=0;y<h;y++)for(let x=0;x<w;x++){let a=0,r=0,g=0,bb=0;for(let j=0;j<4;j++)for(let k=0;k<4;k++){const sx=Math.min(hx,Math.floor(lx+(x+(k+.5)/4)/scale))+ox,sy=Math.min(hy,Math.floor(ly+(y+(j+.5)/4)/scale))+oy,i=(sy*source.width+sx)*4,aa=source.data[i+3]/255;a+=aa;r+=source.data[i]*aa;g+=source.data[i+1]*aa;bb+=source.data[i+2]*aa;}const i=((dy+y)*1024+v*256+dx+x)*4;out.data[i]=a?r/a:0;out.data[i+1]=a?g/a:0;out.data[i+2]=a?bb/a:0;out.data[i+3]=a*255/16;}}
fs.writeFileSync(dir+'/atlas.png',PNG.sync.write(out));
