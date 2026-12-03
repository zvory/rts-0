import fs from 'node:fs';import{PNG}from 'pngjs';import{extractCell}from './kriegsia-angle-candidate-pixels.mjs';
const root='client/assets/rigs/rocket-truck-intermediate-eight-candidate-v1',headings=['nne','ene','ese','sse','ssw','wsw','wnw','nnw'];
const first=PNG.sync.read(fs.readFileSync(`${root}/sources/first-eight-candidate.png`)),correction=PNG.sync.read(fs.readFileSync(`${root}/sources/near-east-west-correction.png`)),correctionMap={ene:0,ese:1,wsw:2,wnw:3},nnw=PNG.sync.read(fs.readFileSync(`${root}/sources/nnw-correction.png`));
const sheet=new PNG({width:2048,height:1084}),records=[];for(let i=0;i<sheet.data.length;i+=4)sheet.data.set([228,232,224,255],i);
const font={N:['10001','11001','10101','10011','10001'],E:['11111','10000','11110','10000','11111'],S:['11111','10000','11111','00001','11111'],W:['10001','10001','10101','10101','01010']};
fs.mkdirSync(`${root}/sprites`,{recursive:true});fs.mkdirSync(`${root}/review`,{recursive:true});
for(const[i,h]of headings.entries()){
 const corrected=correctionMap[h]!=null,source=h==='nnw'?nnw:corrected?correction:first,index=h==='nnw'?0:corrected?correctionMap[h]:i,cols=h==='nnw'?1:corrected?2:4;
 const cell=extractCell(source,{column:index%cols,row:Math.floor(index/cols),columns:cols,rows:h==='nnw'?1:2}),image=new PNG({width:cell.w,height:cell.h}),mask=new Uint8Array(cell.w*cell.h),body=[...cell.core];for(const p of body)mask[p]=1;
 const red=p=>{const j=p*4;return cell.rgba[j]>180&&cell.rgba[j+1]<100&&cell.rgba[j+2]<110;};
 for(let j=0;j<body.length;j++){const p=body[j],x=p%cell.w,y=Math.floor(p/cell.w);for(const q of[x?p-1:-1,x+1<cell.w?p+1:-1,y?p-cell.w:-1,y+1<cell.h?p+cell.w:-1])if(q>=0&&!mask[q]&&cell.rgba[q*4+3]>0&&!red(q)){mask[q]=1;body.push(q);}}
 for(const p of body)image.data.set(cell.rgba.subarray(p*4,p*4+4),p*4);
 if(cell.border)throw Error('Clipped '+h);fs.writeFileSync(`${root}/sprites/${h}.png`,PNG.sync.write(image));
 const ox=i%4*512,oy=Math.floor(i/4)*542+30;
 // Uniform canvas-based review scaling, not silhouette fitting or runtime registration.
 const scale=Math.min(512/image.width,512/image.height),sx=(512-image.width*scale)/2,sy=(512-image.height*scale)/2;
 for(let y=0;y<512;y++)for(let x=0;x<512;x++){
  const px=(x-sx)/scale,py=(y-sy)/scale;if(px<0||py<0||px>=image.width||py>=image.height)continue;
  const j=(Math.floor(py)*image.width+Math.floor(px))*4,k=((oy+y)*sheet.width+ox+x)*4,a=image.data[j+3]/255;for(let c=0;c<3;c++)sheet.data[k+c]=Math.round(image.data[j+c]*a+sheet.data[k+c]*(1-a));
 }
 let tx=ox+18;for(const c of h.toUpperCase()){for(let y=0;y<5;y++)for(let x=0;x<5;x++)if(font[c][y][x]==='1')for(let dy=0;dy<3;dy++)for(let dx=0;dx<3;dx++)sheet.data.set([45,52,47,255],((Math.floor(i/4)*542+9+y*3+dy)*sheet.width+tx+x*3+dx)*4);tx+=21;}
 records.push({heading:h,source:h==='nnw'?'nnw-correction.png':corrected?'near-east-west-correction.png':'first-eight-candidate.png',sourceCell:cell.sourceCell,nativeSprite:{width:image.width,height:image.height},reviewUniformScale:scale,clippedPixels:cell.border,magentaPixels:cell.paint.length});
}
fs.writeFileSync(`${root}/review/contact-eight.png`,PNG.sync.write(sheet));fs.writeFileSync(`${root}/review/cell-map.json`,JSON.stringify({status:'candidates; source canvas normalized for enlarged review, physical registration pending',records},null,2)+'\n');console.log(JSON.stringify({directions:8,correctedNearEastWest:4,zeroClippedCells:true}));
