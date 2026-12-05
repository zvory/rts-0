import fs from 'node:fs';
const root='/Users/az/Code/rts-0/artifacts/gunworks-machinery-v3';
const model=JSON.parse(fs.readFileSync(`${root}/original-model.json`));
model.name='Gun Works A1 — heavy workshop revision';
model.description='Same hall and exact disassembled AT gun; larger forward presses, hydraulic cylinders, tool boards, machining bench, stocks and tool carts replace the visually empty workshop.';
model.primitives=model.primitives.filter(p=>!p.id.startsWith('press-'));
const steel=[75,90,94],light=[157,166,164],paint=[195,30,157],dark=[35,40,42],wood=[122,88,54];
const box=(id,center,size,color=steel)=>model.primitives.push({id,shape:'box',center,size,color});
const tube=(id,start,end,radius,color=light)=>model.primitives.push({id,shape:'tube',start,end,radius,color});
for(const [side,x] of [['left',-3.85],['right',3.85]]) {
 const y=2.5;
 box(`${side}-press-base`,[x,y,.4],[2.55,1.85,.8]);
 for(const sign of [-1,1]) box(`${side}-press-column-${sign}`,[x+sign*.98,y,2.3],[.4,1.45,3.8]);
 box(`${side}-press-crosshead`,[x,y,4.35],[2.55,1.8,.7],paint);
 tube(`${side}-hydraulic-cylinder`,[x,y,2.6],[x,y,4.1],.38);
 box(`${side}-moving-platen`,[x,y,2.5],[1.65,1.5,.3]);
 box(`${side}-lower-die`,[x,y,1.05],[1.3,1.35,.5],dark);
 box(`${side}-control-box`,[x+1.05,y+.95,1.6],[.4,.3,.8],paint);
 tube(`${side}-hydraulic-line`,[x-.75,y+.78,1.2],[x-.75,y+.78,4.35],.065,dark);
 box(`${side}-tool-board`,[x,y-.95,2.6],[2.1,.12,1.7],dark);
 for(let i=0;i<5;i++)tube(`${side}-hanging-tool-${i}`,[x-.75+i*.35,y-.85,2.85],[x-.75+i*.35,y-.85,2.25],.06);
}
box('machining-bench',[0,.45,.9],[3.6,1.2,.25],wood);
for(const x of [-1.4,1.4])box('bench-leg-'+x,[x,.45,.4],[.18,.9,.8]);
box('lathe-bed',[0,.45,1.25],[3.0,.75,.35]);
box('lathe-headstock',[-1.2,.45,1.65],[.65,.85,.75],paint);
tube('lathe-workpiece',[-.85,.45,1.65],[1.15,.45,1.65],.15);
box('lathe-tailstock',[1.2,.45,1.5],[.4,.65,.55]);
for(const [j,x] of [[0,-2.6],[1,2.7]]) {
 box('tool-cart-'+j,[x,4.4,.7],[.8,.7,1.2],paint);
 for(let k=0;k<3;k++)box(`drawer-${j}-${k}`,[x,4.76,.45+k*.3],[.65,.035,.04],light);
 tube('spanner-'+j,[x-.25,4.3,1.35],[x+.25,4.5,1.35],.045);
}
for(let i=0;i<4;i++)tube('stock-blank-'+i,[-2.5+i*.24,3.8,.23],[-2.5+i*.24,5.2,.23],.095);
box('parts-bin',[2.6,5.05,.25],[1,.65,.45],wood);
for(let i=0;i<3;i++)box('steel-die-'+i,[2.3+i*.28,5.05,.56],[.2,.3,.2],light);
fs.writeFileSync(`${root}/source-model.json`,JSON.stringify(model,null,2)+'\n');
