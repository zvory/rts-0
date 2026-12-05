import fs from 'node:fs';
import {PNG} from 'pngjs';
import puppeteer from 'puppeteer-core';
const dir='client/assets/rigs/resource-depot-warehouse-v1';
const src=PNG.sync.read(fs.readFileSync(`${dir}/source.png`));
const fixed=new PNG({width:src.width,height:src.height}),paint=new PNG({width:src.width,height:src.height});
const smooth=(lo,hi,v)=>{const t=Math.max(0,Math.min(1,(v-lo)/(hi-lo)));return t*t*(3-2*t);};
let paintPixels=0;
for(let i=0;i<src.data.length;i+=4){
 const [r,g,b,a0]=src.data.subarray(i,i+4),a=a0<16?0:a0/255;
 const chroma=Math.max(0,Math.min(r,b)-g)/255;
 const purity=smooth(.18,.28,(b-g)/Math.max(2.55,r-g));
 const mask=purity*smooth(.025,.09,chroma),p=a*mask,ba=p<1?(a-p)/(1-p):0;
 fixed.data.set([Math.round(r-(r-g)*mask),g,Math.round(b-(b-g)*mask),Math.round(ba*255)],i);
 const light=Math.max(r,g,b);paint.data.set([light,light,light,Math.round(p*255)],i);
 if(p>.5)paintPixels++;
}
const browser=await puppeteer.launch({executablePath:process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
try{
 const page=await browser.newPage();
 const bytes=await page.evaluate(async({fixed,paint})=>{
  const c=document.createElement('canvas');c.width=768;c.height=384;const ctx=c.getContext('2d');
  for(const [n,data]of [fixed,paint].entries()){
   const image=new Image();image.src='data:image/png;base64,'+data;await image.decode();
   // Ground-slab centre (627,707), rather than whole-image centre, fixes the world anchor.
   ctx.drawImage(image,n*384+192-627*.32,192-707*.32,image.width*.32,image.height*.32);
  }
  return c.toDataURL().split(',')[1];
 },{fixed:PNG.sync.write(fixed).toString('base64'),paint:PNG.sync.write(paint).toString('base64')});
 const atlas=Buffer.from(bytes,'base64');
 if(process.argv.includes('--check')) { if(!fs.readFileSync(`${dir}/atlas.png`).equals(atlas)) throw Error('Stale depot atlas'); } else fs.writeFileSync(`${dir}/atlas.png`,atlas);
 const manifest=JSON.stringify({status:'user approved for integration on 2026-12-04',source:'source.png',sourceGeneration:'slabless-prototypes source, edit of warehouse-v4 candidate-2',sourceSize:[src.width,src.height],atlasSize:[768,384],frameSize:[384,384],frames:['fixed','team-paint'],method:'Cultivator chroma/purity split at source resolution, then alpha-aware canvas downsample',sourceGroundAnchor:[627,707],uniformScale:.32,paintPixels},null,2)+'\n';
 if(process.argv.includes('--check')) {if(fs.readFileSync(`${dir}/manifest.json`,'utf8')!==manifest)throw Error('Stale depot manifest');}else fs.writeFileSync(`${dir}/manifest.json`,manifest);
 console.log({paintPixels,atlas:`${dir}/atlas.png`});
}finally{await browser.close();}
