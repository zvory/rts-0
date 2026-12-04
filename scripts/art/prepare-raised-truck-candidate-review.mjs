import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import {PNG}from 'pngjs';
const root='client/assets/rigs/rocket-truck-raised-eight-candidate-v1',headings=['north','ne','east','se','south','sw','west','nw'],check=process.argv.includes('--check');
const write=(file,bytes)=>{bytes=Buffer.from(bytes);if(check){if(!fs.existsSync(file)||!fs.readFileSync(file).equals(bytes))throw Error('Stale '+file);}else{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,bytes);}};
const records=[];
for(const family of ['truck','rocket']){
 const bytes=fs.readFileSync(`${root}/sources/${family}-eight.png`),source=PNG.sync.read(bytes),sheet=new PNG({width:source.width,height:source.height});
 let transparent=0;for(let i=3;i<source.data.length;i+=4)if(source.data[i]===0)transparent++;if(!transparent)throw Error('Source has no transparency');
 for(const [index,heading]of headings.entries()){
  const left=Math.round(index%4*source.width/4),right=Math.round((index%4+1)*source.width/4),top=Math.round(Math.floor(index/4)*source.height/2),bottom=Math.round((Math.floor(index/4)+1)*source.height/2),w=right-left,h=bottom-top;
  const image=new PNG({width:w,height:h});for(let y=0;y<h;y++)source.data.copy(image.data,y*w*4,((top+y)*source.width+left)*4,((top+y)*source.width+right)*4);
  const n=w*h,seen=new Uint8Array(n);let largest=[];
  const red=p=>{const i=p*4;return image.data[i]>180&&image.data[i+1]<100&&image.data[i+2]<110;};
  const neighbors=p=>{const x=p%w,y=Math.floor(p/w);return[x?p-1:-1,x+1<w?p+1:-1,y?p-w:-1,y+1<h?p+w:-1].filter(i=>i>=0);};
  for(let p=0;p<n;p++)if(!seen[p]&&image.data[p*4+3]>=64&&!red(p)){
   const c=[p];seen[p]=1;for(let j=0;j<c.length;j++)for(const q of neighbors(c[j]))if(!seen[q]&&image.data[q*4+3]>=64&&!red(q)){seen[q]=1;c.push(q);}if(c.length>largest.length)largest=c;
  }
  if(largest.length<100)throw Error('Empty '+family+' '+heading);
  const mask=new Uint8Array(n),body=[...largest];for(const p of body)mask[p]=1;
  // Grow through every nonzero alpha byte: retain the original connected soft matte.
  for(let j=0;j<body.length;j++)for(const q of neighbors(body[j]))if(!mask[q]&&image.data[q*4+3]>0&&!red(q)){mask[q]=1;body.push(q);}
  let removed=0,edge=0,soft=0,paint=0;for(let p=0;p<n;p++){
   const i=p*4,a=image.data[i+3];if(!mask[p]){if(a)removed++;image.data.fill(0,i,i+4);continue;}
   if(a>=64&&(p%w===0||p%w===w-1||Math.floor(p/w)===0||Math.floor(p/w)===h-1))edge++;
   if(a<255)soft++;if(image.data[i]>image.data[i+1]+30&&image.data[i+2]>image.data[i+1]+30)paint++;
  }
  if(edge||!paint)throw Error('Clipped or missing team paint '+family+' '+heading);
  write(`${root}/sprites/${family}/${heading}.png`,PNG.sync.write(image));
  PNG.bitblt(image,sheet,0,0,w,h,left,top);records.push({family,heading,sourceCell:{left,top,width:w,height:h},bodyPixels:body.length,removedArtifactPixels:removed,softAlphaPixels:soft,magentaPixels:paint,clippedOpaquePixels:edge});
 }
 write(`${root}/review/${family}-transparent-contact.png`,PNG.sync.write(sheet));
 for(let i=0;i<sheet.data.length;i+=4){const a=sheet.data[i+3]/255;for(let c=0;c<3;c++)sheet.data[i+c]=Math.round(sheet.data[i+c]*a+[229,232,224][c]*(1-a));sheet.data[i+3]=255;}
 write(`${root}/review/${family}-contact.png`,PNG.sync.write(sheet));
}
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(`${root}/${file}`)).digest('hex');
write(`${root}/technical-review.json`,JSON.stringify({status:'candidate; technical checks do not approve appearance',headingOrder:headings,processing:'no resizing, rotation, stretching or per-heading fitting; remove disconnected components and red generator artifacts, preserve every connected nonzero alpha byte',sourceSha256:{truck:hash('sources/truck-eight.png'),rocket:hash('sources/rocket-eight.png')},records},null,2)+'\n');
console.log(JSON.stringify({status:check?'verified':'prepared',truckDirections:8,separateRocketDirections:8,zeroClippedOpaquePixels:true,softAlphaPreserved:true}));
