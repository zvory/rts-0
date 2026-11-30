import {pointStats} from './infantry-static-review-pixels.mjs';
const median=values=>values.toSorted((a,b)=>a-b)[Math.floor(values.length/2)];

// A fixed crown region excludes the rifle, arms, coat tails and swinging boots.
// Measure in the original sheet; apply translations before the single final resample.
export function registerRiflemanRun(cells,heading,scale,previousPivots){
 const crownHeight={ne:30,se:38}[heading];
 if(!crownHeight)throw Error('Unsupported running reference '+heading);
 const crowns=cells.map(cell=>{
  const top=Math.min(...cell.paint.map(p=>Math.floor(p/cell.w)));
  const points=cell.paint.filter(p=>Math.floor(p/cell.w)<top+crownHeight);
  const stats=pointStats(points,cell.w);
  if(stats.count<100)throw Error('Missing helmet crown landmark');
  return {x:stats.cx,y:stats.cy};
 });
 // Retain the sheet's median body placement and existing vertical stride motion.
 // Only remove accidental horizontal shifts; never resize individual frames.
 const offset=median(crowns.map((point,i)=>point.x-previousPivots[i][0]));
 const pivots=crowns.map((point,i)=>[point.x-offset,previousPivots[i][1]]);
 const oldX=crowns.map((point,i)=>(point.x-previousPivots[i][0])*scale);
 const newX=crowns.map((point,i)=>(point.x-pivots[i][0])*scale);
 return {pivots,crowns,measurement:{landmark:'helmet crown, fixed upper-body region',crownHeightSourcePx:crownHeight,horizontalRangeBeforeWorldPx:Math.max(...oldX)-Math.min(...oldX),horizontalRangeAfterWorldPx:Math.max(...newX)-Math.min(...newX),perFrameScale:false}};
}
