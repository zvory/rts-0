import fs from 'node:fs';import{PNG}from 'pngjs';
const root='client/assets/rigs/rocket-truck-sixteen-review-v2',r=JSON.parse(fs.readFileSync(`${root}/loaded-preview/registration.json`)),out=new PNG({width:1280,height:1280});for(let i=0;i<out.data.length;i+=4)out.data.set([232,235,227,255],i);
function line(a,b,color,frame){const ox=frame%4*320,oy=Math.floor(frame/4)*320,steps=Math.ceil(Math.max(Math.abs(b[0]-a[0]),Math.abs(b[1]-a[1]))*2);for(let i=0;i<=steps;i++){const x=Math.round(a[0]+(b[0]-a[0])*i/steps),y=Math.round(a[1]+(b[1]-a[1])*i/steps);if(x>=0&&y>=0&&x<320&&y<320)out.data.set([...color,255],((oy+y)*1280+ox+x)*4);}}
for(const v of r.records){const src=PNG.sync.read(fs.readFileSync(v.frame%2?`client/assets/rigs/rocket-truck-intermediate-eight-candidate-v1/sprites/${v.heading}.png`:`client/assets/rigs/rocket-truck-raised-eight-candidate-v1/sprites/truck/${v.heading}.png`)),ox=v.frame%4*320,oy=Math.floor(v.frame/4)*320;
 for(let y=0;y<320;y++)for(let x=0;x<320;x++){const sx=Math.floor(v.sourcePivot[0]+(x-160)/v.scale),sy=Math.floor(v.sourcePivot[1]+(y-176)/v.scale);if(sx<0||sy<0||sx>=src.width||sy>=src.height)continue;const j=(sy*src.width+sx)*4,k=((oy+y)*1280+ox+x)*4,a=src.data[j+3]/255*.65;for(let c=0;c<3;c++)out.data[k+c]=Math.round(src.data[j+c]*a+out.data[k+c]*(1-a));}
 const model=v.bodyRegistration.model.polygon.map(p=>[(p[0]-512)*v.bodyRegistration.targetPixelsPerMetre/v.bodyRegistration.modelPixelsPerMetre+160,(p[1]-470)*v.bodyRegistration.targetPixelsPerMetre/v.bodyRegistration.modelPixelsPerMetre+176]),sprite=v.bodyRegistration.source.polygon.map(p=>[(p[0]-v.sourcePivot[0])*v.scale+160,(p[1]-v.sourcePivot[1])*v.scale+176]);
 for(let i=0;i<sprite.length;i++)line(sprite[i],sprite[(i+1)%sprite.length],[220,105,20],v.frame);
 for(let i=0;i<model.length;i++)line(model[i],model[(i+1)%model.length],[0,130,160],v.frame);
 line([155,176],[165,176],[0,0,0],v.frame);line([160,171],[160,181],[0,0,0],v.frame);
}
fs.writeFileSync(`${root}/loaded-preview/body-model-overlay.png`,PNG.sync.write(out));
