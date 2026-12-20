import { TERRAIN } from '../protocol.js';

// Renderer-only underlay: continue the nearest surrounding material beneath the
// clipped cliff. Keep the authoritative terrain/collision array untouched.
export function buildCliffGroundMap(map, grassUnderlay = []) {
  const terrain=Array.from(map.terrain),owners=new Int32Array(terrain.length).fill(-1),queue=[];
  // The warped loam edge reveals grass underneath its authored dirt cells.
  for (const tile of grassUnderlay) terrain[tile] = TERRAIN.GRASS;
  for(let i=0;i<terrain.length;i++) if(terrain[i]!==TERRAIN.ROCK){owners[i]=i;queue.push(i);}
  for(let p=0;p<queue.length;p++) {
    const i=queue[p],x=i%map.width,y=Math.floor(i/map.width);
    for(const [dx,dy] of [[0,1],[1,0],[-1,0],[0,-1]]) {
      const nx=x+dx,ny=y+dy,j=ny*map.width+nx;
      if(nx<0||ny<0||nx>=map.width||ny>=map.height||owners[j]>=0)continue;
      owners[j]=owners[i];terrain[j]=terrain[owners[i]];queue.push(j);
    }
  }
  for(let i=0;i<terrain.length;i++) if(owners[i]<0)terrain[i]=TERRAIN.GRASS;
  return {...map,terrain};
}
