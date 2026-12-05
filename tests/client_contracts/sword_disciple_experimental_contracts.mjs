import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {PNG} from 'pngjs';
import {KIND,STATE} from '../../client/src/protocol.js';
import {_experimentalRiflemanFrameStrip as route} from '../../client/src/renderer/experimental_graphics.js';
import {STRIP} from '../../client/src/renderer/rigs/sword_disciple_lowered_candidate_metadata.js';
import {WARRIOR_PNG_FRAME_STRIP} from '../../client/src/renderer/rigs/warrior_png_strip.js';
import {frameStripFrameIndex,frameStripVisualFacing,renderFrameStripUnit} from '../../client/src/renderer/rigs/frame_strip_runtime.js';
import {selectionProxyForEntity} from '../../client/src/input/selection_projection.js';
import {updateUprightUnitSprite} from '../../client/src/renderer/upright_unit_sprite.js';
import {destroyItemRadiance} from '../../client/src/renderer/item_radiance.js';
import {createInspectionPngPixiFactory,FakeContainer} from '../helpers/rig_inspection_pixi.mjs';

const asset = new URL('../../client/assets/rigs/sword-disciple-lowered-idle-candidate-v2/',import.meta.url);
const previous = new URL('../../client/assets/rigs/sword-disciple-eight-candidate-v1/',import.meta.url);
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
  assert.deepEqual(current.data.subarray(128*512*4),prior.data.subarray(128*512*4),
    'all four running poses retain the previously reviewed decoded pixels');
}

const entity={id:1,kind:KIND.WARRIOR,state:STATE.IDLE,x:100,y:200,facing:0,weaponFacing:0};
let ready=false;
const renderer={_experimentalGraphicsEnabled:false,_visualFrameStripTextureFor:()=>ready?{source:{}}:null};
assert.equal(route.call(renderer,entity),null,'normal graphics keeps its original strip');
renderer._experimentalGraphicsEnabled=true;
assert.equal(route.call(renderer,entity),null,'pending atlas keeps normal art');
ready=true;
assert.equal(route.call(renderer,entity).strip,STRIP,'a previously pending atlas can become ready');
for(const kind of [KIND.BOW_NOVICE,KIND.WIND_ADEPT,KIND.WAR_ADEPT,KIND.MAGIC_ADEPT]) {
  assert.equal(route.call(renderer,{...entity,kind}),null,'other disciples retain their existing family');
}
assert.equal(route.call(renderer,entity,{recoilProgress:1,recoilWeaponKind:'warrior_sword'}),null,
  'real sword feedback retains the original attack art');
assert.equal(route.call(renderer,entity,{occupiedTrench:true}),null,'trench art remains unchanged');
assert.equal(route.call(renderer,{...entity,occupiedTrenchId:5}),null);
assert.equal(route.call(renderer,entity,{recoilProgress:1,recoilWeaponKind:'disciple_arrow'}).strip,STRIP,
  'unrelated weapon feedback does not hide the new art');
assert.equal(route.call(renderer,{...entity,state:STATE.ATTACK},{}).strip,STRIP,
  'an attack order alone does not invent a sword strike');
renderer._experimentalGraphicsEnabled=false;
assert.equal(route.call(renderer,entity),null,'cached experimental art respects an immediate opt-out');

for(let direction=0;direction<4;direction++) {
  const facing=-Math.PI/4+direction*Math.PI/2;
  for(const wrap of [-Math.PI*2,0,Math.PI*2]) for(const offset of [-.01,0,.01]) {
    const subject={...entity,facing:facing+offset+wrap,weaponFacing:facing+offset+wrap};
    assert.equal(frameStripFrameIndex(STRIP,subject,{frameStripMoving:false}),direction);
    for(const state of [STATE.IDLE,STATE.MOVE,STATE.ATTACK]) for(const now of [0,299,1000,12345]) {
      const context={frameStripMoving:true,now};
      assert.equal(frameStripFrameIndex(STRIP,{...subject,state},context),4+direction,
        'movement, including automatic pursuit, holds one approved pose at every render time');
      assert.equal(frameStripVisualFacing(STRIP,subject,context),0,'pre-rendered headings never rotate as a flat bitmap');
    }
  }
}
for(let cardinal=0;cardinal<4;cardinal++) {
  const facing=cardinal*Math.PI/2;
  assert.equal(frameStripFrameIndex(STRIP,{...entity,facing,weaponFacing:facing}),((cardinal+1)%4),
    'cardinal bearings snap deterministically to the nearest available diagonal');
}
assert.equal(frameStripFrameIndex(STRIP,{...entity,facing:Math.PI/4,weaponFacing:-Math.PI/4},{frameStripMoving:true}),5);
assert.equal(frameStripFrameIndex(STRIP,{...entity,facing:Math.PI/4,weaponFacing:-Math.PI/4},{frameStripMoving:false}),0);

const normalProxy=selectionProxyForEntity(entity,32,null,false);
const experimentalProxy=selectionProxyForEntity(entity,32,null,true);
assert.deepEqual(experimentalProxy.footprint,normalProxy.footprint,'body clicks never change collision/marquee footprint');
assert.equal(experimentalProxy.uprightClick,true);
assert.deepEqual(experimentalProxy.uprightAnchor,{x:100,y:200,heightPx:0});
assert.equal(normalProxy.uprightClick,undefined);
assert.equal(selectionProxyForEntity({...entity,occupiedTrenchId:5},32,null,true).uprightClick,undefined);

const harness={_liveRigPools:{units:new Map()},_seen:{units:new Set()},layers:{units:new FakeContainer()},
  _rigPixiFactory:createInspectionPngPixiFactory()};
const texture={source:{}};
const options={poolName:'units',layerName:'units',renderContext:{now:0,frameStripMoving:false,teamColor:0x4488ff}};
const instance=renderFrameStripUnit(harness,entity,STRIP,texture,options);
assert.equal(instance.groundAnchor.y,entity.y,'the approved anchor does not inherit Rifleman grounding offsets');
assert.equal(instance.visualTopY,entity.y+(STRIP.poseGeometry.frameBounds[1].y-106)*.5,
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
