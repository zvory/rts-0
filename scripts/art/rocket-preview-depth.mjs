import {projectPoint}from './unit-pose-guide/geometry.mjs';

// The annotated source-plane rail order is not necessarily anatomical left-to-right.
// Recover that correspondence from the projected model-right axis before computing depth.
export function rocketPreviewAttachmentDepth(heading,plane,sourceRail,u){
 const options={heading,elevationAboveGround:55,pixelsPerUnit:1},o=projectPoint([0,0,0],options),right=projectPoint([0,1,0],options);
 const across=[(plane[1][0]-plane[0][0]+plane[3][0]-plane[2][0])/2,(plane[1][1]-plane[0][1]+plane[3][1]-plane[2][1])/2];
 const sign=across[0]*(right[0]-o[0])+across[1]*(right[1]-o[1])>=0?1:-1;
 const angle=Math.PI/6,offset=.1175+.09;
 const position=[-2.95+u*Math.cos(angle)-offset*Math.sin(angle),sign*(sourceRail-2.5)*.335,1.5+u*Math.sin(angle)+offset*Math.cos(angle)];
 return{modelPosition:position,cameraDepth:projectPoint(position,options)[2],sourceRailToModelRightSign:sign};
}
export function rocketPreviewFarToNear(a,b){
 const delta=a.cameraDepth-b.cameraDepth;
 return Math.abs(delta)>1e-8?delta:a.row-b.row||a.rail-b.rail;
}
