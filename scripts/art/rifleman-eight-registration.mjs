import fs from 'node:fs';import {PNG} from 'pngjs';import {extractCell,pointStats,standingLandmarks} from './infantry-static-review-pixels.mjs';
const median=a=>a.toSorted((a,b)=>a-b)[Math.floor(a.length/2)];
const base='client/assets/rigs/rifleman-c-eight-cartoon-v1';
const original=JSON.parse(fs.readFileSync(base+'/references/selected-ne-se-registrations.json'));
const cells=(file,action)=>{const png=PNG.sync.read(fs.readFileSync(file)),count=action==='idle'?4:8,columns=action==='idle'?2:4;return Array.from({length:count},(_,n)=>extractCell(png,{columns,rows:2,column:n%columns,row:Math.floor(n/columns)}));};
const paintHeight=c=>pointStats(c.paint,c.w).height;
export function eightDirectionRegistration(heading,action,sourceCells){
 const existing=original.filter(r=>r.heading===heading&&r.action===action);
 if(existing.length)return {factor:existing[0].scale,pivots:existing.map(r=>r.sourcePivot),method:'Exact reuse of user-selected NE/SE registrations'};
 // Cloth/helmet measurements exclude the rifle, so a foreshortened or raised
 // muzzle cannot make the body shrink. One scale is used for the whole sheet.
 const ratios=[];for(const h of ['ne','se']){const art=cells(base+'/sources/'+action+'-'+h+'.png',action),guides=cells(base+'/references/'+action+'-'+h+'-guide.png',action);for(let n=0;n<art.length;n++){const reg=original.find(r=>r.heading===h&&r.action===action&&r.pose===n);ratios.push(paintHeight(art[n])*reg.scale/paintHeight(guides[n]));}}
 const guideCells=cells(base+'/references/'+action+'-'+heading+'-guide.png',action),guideToAtlas=median(ratios),factor=guideToAtlas*median(guideCells.map(paintHeight))/median(sourceCells.map(paintHeight));
 if(action!=='run')return {factor,pivots:null,method:'Shared model-guide cloth scale; soles register idle/shoot'};
 const crown=cell=>{const top=Math.min(...cell.paint.map(p=>Math.floor(p/cell.w))),points=cell.paint.filter(p=>Math.floor(p/cell.w)<top+34),p=pointStats(points,cell.w);return{x:p.cx,y:p.cy};};
 const crowns=sourceCells.map(crown),targets=guideCells.map(crown),targetX=median(targets.map(p=>(p.x-256)*guideToAtlas));
 const idleCells=cells(base+'/sources/idle-'+heading+'.png','idle'),idleReg=eightDirectionRegistration(heading,'idle',idleCells),idleCrowns=idleCells.map(crown);
 const targetY=median(idleCrowns.map((p,i)=>(p.y-(idleReg.pivots?.[i]?.[1]??standingLandmarks(idleCells[i],'rifleman').pivot.y))*idleReg.factor))+3;
 const pivotY=median(crowns.map(p=>p.y))-targetY/factor;
 return {factor,pivots:crowns.map(p=>[p.x-targetX/factor,pivotY]),method:'Shared model-guide cloth scale; stable upper body aligned to standing height with a small running dip',crowns};
}
