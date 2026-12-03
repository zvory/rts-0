import { RACK_POSES } from './rigs/rocket_truck_gameplay_metadata.js';
import { gfxStrokeLine } from './native_graphics.js';
export function rocketRackSlot(index) {
 const column=2-Math.floor(Math.min(17,Math.max(0,index))/6),rail=index%6;
 return{x:-3.5-column*9.8,y:-7.9+rail*2.8};
}
export function rocketMount(shot,projectPoint=(_anchor,p)=>p){
 const facing=Number.isFinite(shot.facing)?shot.facing:Math.atan2(shot.toY-shot.fromY,shot.toX-shot.fromX);
 const direction=((Math.round((facing+Math.PI/2)/(Math.PI*2)*16)%16)+16)%16,pose=RACK_POSES[direction];
 if(!Number.isFinite(shot.shooterX)||!Number.isFinite(shot.shooterY))return{x:shot.fromX,y:shot.fromY,angle:facing};
 const dx=shot.fromX-shot.shooterX,dy=shot.fromY-shot.shooterY,c=Math.cos(facing),s=Math.sin(facing),local={x:dx*c+dy*s,y:-dx*s+dy*c};
 let index=0,best=Infinity;for(let i=0;i<18;i++){const slot=rocketRackSlot(i),d=(slot.x-local.x)**2+(slot.y-local.y)**2;if(d<best){best=d;index=i;}}
 const slot=pose.slots[index],anchor={x:shot.shooterX,y:shot.shooterY},point=projectPoint(anchor,{x:anchor.x+slot.x,y:anchor.y+slot.y}),tip=projectPoint(anchor,{x:anchor.x+slot.x+Math.cos(pose.angle)*5,y:anchor.y+slot.y+Math.sin(pose.angle)*5});
 return{...point,angle:Math.atan2(tip.y-point.y,tip.x-point.x),index};
}
export function rocketFlightPose(shot,now,projectPoint){
 const t=Math.max(0,Math.min(1,(now-shot.createdAt)/Math.max(1,shot.durationMs))),a=rocketMount(shot,projectPoint),dir=[Math.cos(a.angle),Math.sin(a.angle)],end=[shot.toX,shot.toY],distance=Math.hypot(end[0]-a.x,end[1]-a.y),slide=Math.min(5,distance*.05),start=[a.x+dir[0]*slide,a.y+dir[1]*slide];
 let p,v;if(t<.1){p=[a.x+dir[0]*slide*t/.1,a.y+dir[1]*slide*t/.1];v=dir;}else{const u=(t-.1)/.9,w=1-u,b=[start[0]+dir[0]*Math.min(50,distance*.25),start[1]+dir[1]*Math.min(50,distance*.25)],c=[end[0],end[1]-Math.min(100,Math.max(30,distance*.18))];p=start.map((x,i)=>x*w**3+3*b[i]*w*w*u+3*c[i]*w*u*u+end[i]*u**3);v=start.map((x,i)=>3*(b[i]-x)*w*w+6*(c[i]-b[i])*w*u+3*(end[i]-c[i])*u*u);}
 const facing=Math.atan2(v[1],v[0]);return{x:p[0],y:p[1],facing,ux:Math.cos(facing),uy:Math.sin(facing),t,travelFade:1,tail:10,expired:now-shot.createdAt>=shot.durationMs};
}
export function drawRocketExhaust(g,pose){const{x,y,ux,uy}=pose;gfxStrokeLine(g,x-ux*13,y-uy*13,x-ux*3,y-uy*3,2.8,0xf13b22,.9);gfxStrokeLine(g,x-ux*9,y-uy*9,x-ux*3,y-uy*3,1.1,0xffd36a,1);}
