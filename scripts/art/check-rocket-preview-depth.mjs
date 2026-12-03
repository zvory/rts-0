import assert from 'node:assert/strict';
import fs from 'node:fs';
import {rocketPreviewFarToNear}from './rocket-preview-depth.mjs';
const {records}=JSON.parse(fs.readFileSync('client/assets/rigs/rocket-truck-raised-eight-candidate-v2/loaded-preview/registration.json'));
assert.equal(records.length,8);
for(const view of records){
 const a=view.attachments;assert.equal(a.length,18);assert.equal(new Set(a.map(p=>`${p.row}:${p.rail}`)).size,18);
 for(let i=1;i<a.length;i++)assert(a[i].cameraDepth>=a[i-1].cameraDepth-1e-8);
 assert.deepEqual([...a].reverse().sort(rocketPreviewFarToNear),a);
 for(let row=0;row<3;row++){
  const b=a.filter(p=>p.row===row);
  if(view.heading==='east')assert.deepEqual(b.map(p=>p.rail),[5,4,3,2,1,0]);
  if(view.heading==='west')assert.deepEqual(b.map(p=>p.rail),[0,1,2,3,4,5]);
  if(['east','west'].includes(view.heading))for(let i=1;i<b.length;i++)assert(b[i].target[1]>b[i-1].target[1]);
 }
}
console.log('All eight headings have stable far-to-near ordering; E/W upper/far rails draw before lower/near rails.');
