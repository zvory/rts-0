import assert from 'node:assert/strict';
import{STRIPS,RACK_POSES}from'../../client/src/renderer/rigs/rocket_truck_gameplay_metadata.js';
import{frameStripFrameIndex}from'../../client/src/renderer/rigs/frame_strip_runtime.js';
import{_experimentalTankFrameStrip}from'../../client/src/renderer/experimental_graphics.js';
import{rocketRackSlot,rocketMount,rocketFlightPose}from'../../client/src/renderer/rocket_truck_flight.js';
import{ROCKET_BARRAGE_ROCKETS}from'../../client/src/config.js';
assert.equal(ROCKET_BARRAGE_ROCKETS,18);
const renderer={_visualFrameStripTextureFor:()=>({source:{}})};
for(let direction=0;direction<16;direction++){
 const facing=-Math.PI/2+direction*Math.PI/8;
 for(let ammo=0;ammo<=18;ammo++){
  const entity={kind:'rocket_launcher',facing,rocketRackCount:ammo},page=_experimentalTankFrameStrip.call(renderer,entity),frame=frameStripFrameIndex(page.strip,entity);
  assert.equal(page.strip,STRIPS[Math.floor(ammo/7)]);assert.equal(frame,direction+(ammo%7)*16);assert(frame<page.strip.frameCount);
 }
 assert.equal(new Set(RACK_POSES[direction].slots.map(p=>`${p.x},${p.y}`)).size,18);
 for(let slot=0;slot<18;slot++){
  const source=rocketRackSlot(slot),shot={shooterX:100,shooterY:200,fromX:100+source.x*Math.cos(facing)-source.y*Math.sin(facing),fromY:200+source.x*Math.sin(facing)+source.y*Math.cos(facing),facing,toX:600,toY:500,createdAt:0,durationMs:1200};
  const mount=rocketMount(shot),start=rocketFlightPose(shot,0),end=rocketFlightPose(shot,1200),before=rocketFlightPose(shot,119.999),after=rocketFlightPose(shot,120.001);
  assert.equal(mount.index,slot);assert(Math.abs(start.x-100-RACK_POSES[direction].slots[slot].x)<1e-8);assert(Math.abs(start.y-200-RACK_POSES[direction].slots[slot].y)<1e-8);
  assert.deepEqual([end.x,end.y],[600,500]);assert(Math.hypot(before.x-after.x,before.y-after.y)<.01,'slide/curve transition continuous');
 }
}
console.log('18-round gameplay rack pages, all 288 launch pivots, continuous flight and impact endpoints passed');
