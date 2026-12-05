import assert from 'node:assert/strict';
import {infantryGroundAnchor} from '../../client/src/renderer/rigs/infantry_ground_alignment.js';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {PNG} from 'pngjs';
import {KIND,STATE} from '../../client/src/protocol.js';
import {_experimentalRiflemanFrameStrip as route} from '../../client/src/renderer/experimental_graphics.js';
import {STRIP as DIAGONAL} from '../../client/src/renderer/rigs/sword_disciple_lowered_candidate_metadata.js';
import {STRIP} from '../../client/src/renderer/rigs/sword_disciple_cardinal_candidate_metadata.js';
import {STRIPS as LIVE_STRIPS} from '../../client/src/renderer/rigs/sword_disciple_sixteen_metadata.js';
const LIVE_STRIP=LIVE_STRIPS[0];
import {WARRIOR_PNG_FRAME_STRIP} from '../../client/src/renderer/rigs/warrior_png_strip.js';
import {frameStripFrameIndex,frameStripVisualFacing,renderFrameStripUnit} from '../../client/src/renderer/rigs/frame_strip_runtime.js';
import {selectionProxyForEntity} from '../../client/src/input/selection_projection.js';
import {updateUprightUnitSprite} from '../../client/src/renderer/upright_unit_sprite.js';
import {destroyItemRadiance} from '../../client/src/renderer/item_radiance.js';
import {createInspectionPngPixiFactory,FakeContainer} from '../helpers/rig_inspection_pixi.mjs';

const asset = new URL('../../client/assets/rigs/sword-disciple-cardinal-candidate-v1/',import.meta.url);
const diagonal = new URL('../../client/assets/rigs/sword-disciple-lowered-idle-candidate-v2/',import.meta.url);
const previous = new URL('../../client/assets/rigs/sword-disciple-eight-candidate-v1/',import.meta.url);
const diagonalApproval=JSON.parse(fs.readFileSync(new URL('approval.json',diagonal)));
for(const [file,hash] of Object.entries(diagonalApproval.sourceAndRuntimeHashes)) {
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(new URL(file,diagonal))).digest('hex'),hash);
}
const approval=JSON.parse(fs.readFileSync(new URL('approval.json',asset)));
assert.equal(approval.status,'user-approved');
for(const [file,hash] of Object.entries(approval.sourceAndRuntimeHashes)) {
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(new URL(file,asset))).digest('hex'),hash,
    `runtime integration preserves the exact approved ${file}`);
}
assert.deepEqual(STRIP,JSON.parse(fs.readFileSync(new URL('generated/strip.json',asset))));
assert.equal(STRIP.worldScale,approval.worldScale);
assert.deepEqual(STRIP.frameOrigins,approval.frameOrigins);
for(const name of ['fixed','paint','neutral']) {
  const current=PNG.sync.read(fs.readFileSync(new URL(`generated/${name}.png`,asset)));
  const prior=PNG.sync.read(fs.readFileSync(new URL(`generated/${name}.png`,previous)));
  assert.equal(current.width,STRIP.frameWidth*STRIP.frameColumns);
  assert.equal(current.height,STRIP.frameHeight*2);
  const oldDiagonal=PNG.sync.read(fs.readFileSync(new URL(`generated/${name}.png`,diagonal)));
  assert.deepEqual(oldDiagonal.data.subarray(128*512*4),prior.data.subarray(128*512*4),
    'all four original diagonal running poses remain preserved');
  for(let row=0;row<2;row++) for(let d=0;d<4;d++) {
    const oldFrame=row*4+d,newFrame=row*8+d*2+1;
    assert.deepEqual(STRIP.frameOrigins[newFrame],DIAGONAL.frameOrigins[oldFrame]);
    assert.deepEqual(STRIP.poseGeometry.frameBounds[newFrame],DIAGONAL.poseGeometry.frameBounds[oldFrame]);
    for(let y=0;y<128;y++) {
      const a=((row*128+y)*current.width+(d*2+1)*128)*4;
      const b=((row*128+y)*oldDiagonal.width+d*128)*4;
      assert.deepEqual(current.data.subarray(a,a+128*4),oldDiagonal.data.subarray(b,b+128*4),
        `retained diagonal ${name} frame ${oldFrame} row ${y} is pixel-identical`);
    }
  }
}

const entity={id:1,kind:KIND.WARRIOR,state:STATE.IDLE,x:100,y:200,facing:0,weaponFacing:0};
let ready=false;
const renderer={_experimentalGraphicsEnabled:false,_visualFrameStripTextureFor:()=>ready?{source:{}}:null};
assert.equal(route.call(renderer,entity),null,'normal graphics keeps its original strip');
renderer._experimentalGraphicsEnabled=true;
assert.equal(route.call(renderer,entity),null,'pending atlas keeps normal art');
ready=true;
assert.equal(route.call(renderer,entity).strip.image,LIVE_STRIP.image,'a previously pending atlas can become ready');
for(const kind of [KIND.BOW_NOVICE,KIND.WIND_ADEPT,KIND.WAR_ADEPT,KIND.MAGIC_ADEPT]) {
  assert.equal(route.call(renderer,{...entity,kind}),null,'other disciples retain their existing family');
}
assert.equal(route.call(renderer,entity,{recoilProgress:1,recoilWeaponKind:'warrior_sword'}).strip.image,LIVE_STRIP.image,
  'real sword feedback uses the separately approved attack sequence');
assert.equal(route.call(renderer,entity,{occupiedTrench:true}),null,'trench art remains unchanged');
assert.equal(route.call(renderer,{...entity,occupiedTrenchId:5}),null);
assert.equal(route.call(renderer,entity,{recoilProgress:1,recoilWeaponKind:'disciple_arrow'}).strip.image,LIVE_STRIP.image,
  'unrelated weapon feedback does not hide the new art');
assert.equal(route.call(renderer,{...entity,state:STATE.ATTACK},{}).strip.image,LIVE_STRIP.image,
  'an attack order alone does not invent a sword strike');
renderer._experimentalGraphicsEnabled=false;
assert.equal(route.call(renderer,entity),null,'cached experimental art respects an immediate opt-out');

for(let direction=0;direction<8;direction++) {
  const facing=-Math.PI/2+direction*Math.PI/4;
  for(const wrap of [-Math.PI*2,0,Math.PI*2]) for(const offset of [-.01,0,.01]) {
    const subject={...entity,facing:facing+offset+wrap,weaponFacing:facing+offset+wrap};
    assert.equal(frameStripFrameIndex(STRIP,subject,{frameStripMoving:false}),direction);
    for(const state of [STATE.IDLE,STATE.MOVE,STATE.ATTACK]) for(const now of [0,299,1000,12345]) {
      const context={frameStripMoving:true,now};
      assert.equal(frameStripFrameIndex(STRIP,{...subject,state},context),8+direction,
        'movement, including automatic pursuit, holds one approved pose at every render time');
      assert.equal(frameStripVisualFacing(STRIP,subject,context),0,'pre-rendered headings never rotate as a flat bitmap');
    }
  }
}
assert.equal(frameStripFrameIndex(STRIP,{...entity,facing:Math.PI/4,weaponFacing:-Math.PI/4},{frameStripMoving:true}),11);
assert.equal(frameStripFrameIndex(STRIP,{...entity,facing:Math.PI/4,weaponFacing:-Math.PI/4},{frameStripMoving:false}),1);

const normalProxy=selectionProxyForEntity(entity,32,null,false);
const experimentalProxy=selectionProxyForEntity(entity,32,null,true);
assert.deepEqual(experimentalProxy.footprint,normalProxy.footprint,'body clicks never change collision/marquee footprint');
assert.equal(experimentalProxy.uprightClick,true);
assert.deepEqual(experimentalProxy.uprightAnchor,{...infantryGroundAnchor(entity),heightPx:0});
assert.equal(normalProxy.uprightClick,undefined);
assert.equal(selectionProxyForEntity({...entity,occupiedTrenchId:5},32,null,true).uprightClick,undefined);

const harness={_liveRigPools:{units:new Map()},_seen:{units:new Set()},layers:{units:new FakeContainer()},
  _rigPixiFactory:createInspectionPngPixiFactory()};
const texture={source:{}};
const options={poolName:'units',layerName:'units',renderContext:{now:0,frameStripMoving:false,teamColor:0x4488ff}};
const instance=renderFrameStripUnit(harness,entity,STRIP,texture,options);
assert.equal(instance.groundAnchor.y,infantryGroundAnchor(entity).y,'visible lower edge follows the unchanged selection oval bottom');
assert.equal(instance.visualTopY,instance.groundAnchor.y-STRIP.poseGeometry.frameBounds[2].height*.5,
  'visible frame bounds expose the correct upright HP/Dao anchor');
const restored=renderFrameStripUnit(harness,entity,WARRIOR_PNG_FRAME_STRIP,texture,options);
assert.notEqual(restored,instance);
assert.equal(instance._destroyed,true,'switching to combat or normal art releases the previous sprite instance');
restored.destroy();

// The body mesh must retain item rim filters and a halo at exactly the same
// prewarped anchor, rather than leaving the visible effect on the tilted ground.
const oldPixi=globalThis.PIXI;
try {
  globalThis.PIXI={PerspectiveMesh:class{setCorners(...corners){this.corners=corners;}}};
  const bodyFilters=[{destroy(){}}],haloFilters=[{destroy(){}}];
  const unit={strip:STRIP,container:{x:100,y:200,scale:{x:1},addChild(){},addChildAt(){}},
    sprite:{anchor:{x:.5,y:STRIP.anchorY},scale:{x:.5,y:.5},x:0,y:0,texture:{},tint:0xffffff,filters:bodyFilters},
    itemGlow:{visible:true,texture:{},tint:0xffc34f,alpha:.6,blendMode:'add',filters:haloFilters}};
  const view={_mapTiltDegrees:35,app:{renderer:{screen:{width:1000,height:700}}},world:{x:400,y:150,scale:{x:1.5}}};
  updateUprightUnitSprite(view,unit);
  assert.equal(unit.sprite.visible,false);
  assert.equal(unit.uprightMesh.filters,bodyFilters);
  assert.equal(unit.itemGlow.visible,false);
  assert.equal(unit.uprightGlowMesh.visible,true);
  assert.equal(unit.uprightGlowMesh.filters,haloFilters);
  assert.deepEqual(unit.uprightGlowMesh.corners,unit.uprightMesh.corners);
  updateUprightUnitSprite(view,unit);
  assert.equal(unit.uprightGlowMesh.visible,false,'an absent halo is not left visible');
  destroyItemRadiance(unit);
  assert.equal(unit.uprightMesh.filters,null);
  assert.equal(unit.uprightGlowMesh.filters,null);
}finally{if(oldPixi===undefined)delete globalThis.PIXI;else globalThis.PIXI=oldPixi;}
console.log('sword_disciple_experimental_contracts: approved pixels, routing, headings, anchors, body clicks and upright item effects passed');
