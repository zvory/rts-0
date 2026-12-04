import assert from 'node:assert/strict';
import {TERRAIN as T} from '../../client/src/protocol.js';
import {buildCliffGroundMap} from '../../client/src/renderer/cliff_ground.js';
import {shorelineField} from '../../client/src/renderer/shoreline.js';
import {shoreDistances} from '../../client/src/renderer/water.js';
for(const material of [T.GRASS,T.DIRT_C,T.ROAD_BARE,T.ROAD_HORIZONTAL,T.WATER].filter(Number.isInteger)) {
 const map={width:3,height:3,tileSize:32,terrain:Array(9).fill(T.ROCK)};map.terrain[4]=material;
 const before=[...map.terrain],ground=buildCliffGroundMap(map);
 assert(ground.terrain.every(c=>c===material));assert.deepEqual(map.terrain,before);
}
const map={width:3,height:1,tileSize:32,terrain:[T.ROCK,T.WATER,T.GRASS]};
map.cliffGroundMap=buildCliffGroundMap(map);
const field=shorelineField(map),at=(tile,sample,c)=>field.pixels[(tile*8+sample)*4+c];
assert.equal(at(1,0,2),255,'water beside a cliff has no shoreline overlay');
assert.equal(at(1,7,2),0,'water beside grass retains ordinary shoreline');
const cliffWater=shoreDistances({width:2,height:1,tileSize:32,terrain:[T.ROCK,T.WATER],cliffGroundMap:{}});
assert.equal(cliffWater.pixels[8*4],255,'cliff boundary does not force shallow water');
const grassWater=shoreDistances({width:2,height:1,tileSize:32,terrain:[T.GRASS,T.WATER]});
assert(grassWater.pixels[8*4]<255,'ordinary shore still creates shallow water');
assert(shoreDistances({width:2,height:1,tileSize:32,terrain:[T.ROCK,T.WATER]}).pixels[8*4]<255,'flat graphics retain legacy water edges');
console.log('Cliff ground continuation and water-edge contracts passed');

const {setExperimentalGraphicsEnabled}=await import('../../client/src/renderer/experimental_graphics.js');
let rebuilds=0,shadowRefreshes=0;
const renderer={_map:{},_experimentalGraphicsEnabled:false,previewStaticTerrain(){rebuilds++;},_projectedUnitShadows:{setMap(){shadowRefreshes++;}},_experimentalRiflemanFrameStrip(){},_experimentalTankFrameStrip(){}};
for(const enabled of [false,true,true,false])setExperimentalGraphicsEnabled.call(renderer,enabled);
assert.equal(rebuilds,2,'only graphics-mode changes rebuild terrain');
assert.equal(shadowRefreshes,2,'graphics-mode changes refresh static cliff casters');
