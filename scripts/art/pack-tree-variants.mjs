import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import puppeteer from 'puppeteer-core';
import crypto from 'node:crypto';
import { TREE_ART } from '../../client/src/renderer/tree_art.js';
const root=process.cwd(), base=path.join(root,'client/assets/doodads/trees-v3');
const rootAnchors=JSON.parse(await fs.readFile(path.join(base,'root-anchors.json'),'utf8'));
const entries=JSON.parse(await fs.readFile(path.join(base,'generation-manifest.json'),'utf8'));
if (process.argv.includes('--check')) {
 const hashes=JSON.parse(await fs.readFile(path.join(base,'sha256.json'),'utf8'));
 for (const [file,expected] of Object.entries(hashes)) {
  const actual=crypto.createHash('sha256').update(await fs.readFile(path.join(base,file))).digest('hex');
  if(actual!==expected) throw new Error(`Tree asset changed: ${file}`);
 }
 console.log('Approved tree asset hashes verified.'); process.exit(0);
}
const originals=JSON.parse(await fs.readFile('client/assets/doodads/trees-v2/normalization.json','utf8'));
const baked=JSON.parse(await fs.readFile(path.join(base,'bake-evidence.json'),'utf8')).captures;
const server=http.createServer(async(req,res)=>{try{if(req.url==='/'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><body></body>');return;}const f=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);if(!f.startsWith(root+'/'))throw Error('path');res.setHeader('Content-Type',f.endsWith('.png')?'image/png':f.endsWith('.html')?'text/html':'application/octet-stream');res.end(await fs.readFile(f));}catch{res.writeHead(404).end();}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
 browser=await puppeteer.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});const page=await browser.newPage();await page.goto(`http://127.0.0.1:${server.address().port}/`);
 const packed=[];
 for(const e of entries){
  console.log('packing',e.id);
  const result=await page.evaluate(async({id,rootAnchor})=>{
   const image=new Image();image.src=`/client/assets/doodads/trees-v3/${id}/source.png`;await image.decode();
   const source=document.createElement('canvas');source.width=image.width;source.height=image.height;const sc=source.getContext('2d');sc.drawImage(image,0,0);const raw=sc.getImageData(0,0,image.width,image.height).data;
   let left=image.width,top=image.height,right=0,bottom=0;for(let y=0;y<image.height;y++)for(let x=0;x<image.width;x++)if(raw[(y*image.width+x)*4+3]>40){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
   const w=right-left+1,h=bottom-top+1,scale=Math.min(120/(rootAnchor.x-left),120/(right-rootAnchor.x),270/(rootAnchor.y-top),bottom>rootAnchor.y?32/(bottom-rootAnchor.y):Infinity);
   const canvas=document.createElement('canvas');canvas.width=256;canvas.height=320;const ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(source,left,top,w,h,128+(left-rootAnchor.x)*scale,280+(top-rootAnchor.y)*scale,w*scale,h*scale);
   const pixels=ctx.getImageData(0,0,256,320).data;let area=0;for(let y=0;y<280;y++)for(let x=0;x<256;x++)area+=pixels[(y*256+x)*4+3]/255;
   const worldScale=Math.sqrt(6400/area);return{png:canvas.toDataURL().split(',')[1],sourceWidth:image.width,sourceHeight:image.height,sourceBounds:{left,top,right,bottom},canopyAlphaAreaPixels:area,widthPx:256*worldScale,heightPx:320*worldScale,anchorY:280/320,rootAnchor,worldCanopyArea:6400};
  },{...e,rootAnchor:rootAnchors[e.id]});
  await fs.writeFile(path.join(base,e.id,'sprite.png'),Buffer.from(result.png,'base64'));delete result.png;
  const old=originals.find(o=>o.species===e.species), model=baked.find(m=>m.id===e.id);
  packed.push({...result,id:e.id,species:e.species,variant:e.variant,rotationDegrees:e.rotationDegrees,modelScale:TREE_ART[e.species].modelScale*(result.heightPx*result.anchorY)/(old.heightPx*(310/320)),cards:model.cards,status:'user visually approved',shadowScaleMethod:'Match the original species root-to-crown-top vertical span ratio, anchored at the visible bark root rather than foliage outline; rotate model and shadow-card geometry together.'});
 }
 await fs.writeFile(path.join(base,'normalization.json'),JSON.stringify(packed,null,2)+'\n');
 await fs.writeFile('client/src/renderer/tree_variant_metadata.js', '// User-approved packed tree geometry; provenance in assets/doodads/trees-v3.\nexport const TREE_VARIANT_METADATA = Object.freeze('+JSON.stringify(packed,null,2)+');\n');
 const sheets=await page.evaluate(async(data)=>{
  const canvas=document.createElement('canvas');canvas.width=1020;canvas.height=1540;const ctx=canvas.getContext('2d');ctx.fillStyle='#20271f';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#f1eddc';ctx.font='bold 25px sans-serif';ctx.fillText('Approved tree variations',24,36);ctx.font='17px sans-serif';ctx.fillText('Existing approved',156,72);ctx.fillText('Approved alternate 2',460,72);ctx.fillText('Approved alternate 3',760,72);
  const species=['oak','pine','spruce','alder','birch'];
  for(let row=0;row<species.length;row++){const s=species[row],y=100+row*280;ctx.fillStyle=row%2?'#2b3326':'#303929';ctx.fillRect(16,y,988,268);ctx.fillStyle='#dddacb';ctx.font='bold 19px sans-serif';ctx.fillText(s[0].toUpperCase()+s.slice(1),28,y+26);
   for(let v=1;v<=3;v++){const im=new Image();im.src=v===1?`/client/assets/doodads/tree-${s}.png`:`/client/assets/doodads/trees-v3/${s}-${v}/sprite.png`;await im.decode();const e=v===1?data.originals.find(e=>e.species===s):data.packed.find(e=>e.id===`${s}-${v}`);const size=1.45;ctx.drawImage(im,110+(v-1)*300+(220-e.widthPx*size)/2,y+245-e.heightPx*(e.anchorY||310/320)*size,e.widthPx*size,e.heightPx*size);}
  }
  return canvas.toDataURL().split(',')[1];
 },{originals,packed});await fs.writeFile(path.join(base,'comparison.png'),Buffer.from(sheets,'base64'));
 const roots=JSON.parse(await fs.readFile(path.join(base,'root-anchors.json'),'utf8'));
 const rootSheet=await page.evaluate(async({entries,roots})=>{const c=document.createElement('canvas');c.width=800;c.height=2000;const x=c.getContext('2d');x.fillStyle='#303929';x.fillRect(0,0,800,2000);for(let i=0;i<entries.length;i++){const e=entries[i],im=new Image();im.src=`/client/assets/doodads/trees-v3/${e.id}/source.png`;await im.decode();const ox=(i%2)*400,oy=Math.floor(i/2)*400;x.drawImage(im,ox,oy,400,400);const root=roots[e.id];x.strokeStyle='#ff5555';x.lineWidth=2;const px=ox+root.x/im.width*400,py=oy+root.y/im.height*400;x.beginPath();x.moveTo(px-10,py);x.lineTo(px+10,py);x.moveTo(px,py-10);x.lineTo(px,py+10);x.stroke();x.fillStyle='white';x.font='20px sans-serif';x.fillText(e.id,ox+12,oy+24);}return c.toDataURL().split(',')[1];},{entries,roots});await fs.writeFile(path.join(base,'root-check.png'),Buffer.from(rootSheet,'base64'));
 const hashes={};for(const e of entries)for(const file of ['source.png','guide.png','sprite.png','cards.png','shadow.glb','prompt.json']){const p=`${e.id}/${file}`;hashes[p]=crypto.createHash('sha256').update(await fs.readFile(path.join(base,p))).digest('hex');}
 await fs.writeFile(path.join(base,'sha256.json'),JSON.stringify(hashes,null,2)+'\n');
 console.log('Packed 10 transparent candidates; all canopy areas normalized to 6400 square world pixels; comparison.png and provenance hashes saved.');
}finally{await browser?.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
