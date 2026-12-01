import assert from 'node:assert/strict';
import {STRIP as SOURCE_STRIP} from '../../client/src/renderer/rigs/anti_tank_layered_candidate_metadata.js';
import {scaleAntiTankStrip} from '../../client/src/renderer/rigs/anti_tank_visual_scale.js';
const STRIP=scaleAntiTankStrip(SOURCE_STRIP);
import {AT_GROUNDING_CANDIDATES} from '../../client/src/renderer/rigs/anti_tank_grounding_candidates.js';
import {frameStripFrameIndex} from '../../client/src/renderer/rigs/frame_strip_runtime.js';
import {SETUP} from '../../client/src/protocol.js';
import {STRIP as APPROVED_STRIP} from '../../client/src/renderer/rigs/anti_tank_approved_pair.js';
import {getVisualProfile} from '../../client/src/visual_profiles.js';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

assert.equal(AT_GROUNDING_CANDIDATES.length,5);
for(const candidate of AT_GROUNDING_CANDIDATES){
 const strip=candidate.strip;
 for(const key of ['image','imageVersion','frameOrigins','worldScale','directional'])assert.equal(strip[key],STRIP[key],'shadow comparison cannot change artwork, registration, scale or animation');
 assert.equal(strip.poseGeometry.frameBounds,STRIP.poseGeometry.frameBounds);
 assert.deepEqual(strip.poseGeometry.muzzleByFrame,STRIP.poseGeometry.muzzleByFrame);
 assert.equal(strip.shadowVolumesByFrame.length,STRIP.frameCount);
 for(const facing of [-Math.PI/4,3*Math.PI/4])for(const setupState of [SETUP.PACKED,SETUP.SETTING_UP,SETUP.DEPLOYED]){
  const entity={facing,weaponFacing:facing,setupState},context={setupVisual:{frameProgress:.5}};
  assert.equal(frameStripFrameIndex(strip,entity,context),frameStripFrameIndex(STRIP,entity,context));
 }
}
const [low,flat,slope,feet,contact]=AT_GROUNDING_CANDIDATES.map(c=>c.strip);
for(let frame=0;frame<STRIP.frameCount;frame++){
 STRIP.shadowVolumesByFrame[frame].forEach((part,index)=>assert(Math.abs(low.shadowVolumesByFrame[frame][index].center[2]-part.center[2]*.35)<1e-10));
 for(const part of flat.shadowVolumesByFrame[frame].filter(p=>p.id.endsWith('-beam')))assert.equal(part.center[2]-part.size[2]/2,0);
 for(const part of slope.shadowVolumesByFrame[frame].filter(p=>p.id.endsWith('-beam'))){
  assert(part.pitch>0,'trail rises toward its front hinge');
  const rearBottom=part.center[2]-part.size[0]/2*Math.sin(part.pitch)-part.size[2]/2*Math.cos(part.pitch);
  assert(rearBottom<=.05,'sloped trail reaches the ground at its outer foot');
 }
 for(const part of slope.shadowVolumesByFrame[frame].filter(p=>p.id.endsWith('-grounded-spade')))assert(Math.abs(part.center[2]-part.size[2]/2)<1e-9);
 assert(!feet.shadowVolumesByFrame[frame].some(p=>p.id.endsWith('-beam')));
 assert.equal(contact.shadowVolumesByFrame[frame].length,0);
 for(const strip of [slope,feet,contact])assert.equal(strip.groundContactPointsByFrame[frame].length,4,'both wheels and both feet have contact pads');
 for(const point of contact.groundContactPointsByFrame[frame].filter(p=>p.sourcePoint)){
  const angle=-Math.PI/4+STRIP.frameDirections[frame]*Math.PI;
  const x=(point.x*Math.cos(angle)-point.y*Math.sin(angle))/STRIP.worldScale+96;
  const y=(point.x*Math.sin(angle)+point.y*Math.cos(angle))*Math.sin(55*Math.PI/180)/STRIP.worldScale+96;
  assert(Math.abs(x-point.sourcePoint[0])<1e-8&&Math.abs(y-point.sourcePoint[1])<1e-8,'raster contact registers to the visible spade interior');
 }
}
console.log('Anti-tank grounding comparisons: five shadow-only variants, grounded spades and shared body/animation contracts passed');

assert.equal(APPROVED_STRIP,slope,'approved profile must reuse exact reviewed variant');
assert.equal(getVisualProfile('anti-tank-pair').frameStripOverrides[0].strip,slope);
const approval=JSON.parse(readFileSync(new URL('../../client/assets/rigs/anti-tank-pair-candidate-v2/approval.json',import.meta.url)));
for(const [path,hash] of Object.entries(approval.sha256))assert.equal(createHash('sha256').update(readFileSync(new URL('../../'+path,import.meta.url))).digest('hex'),hash,`reviewed source changed: ${path}`);
