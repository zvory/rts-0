import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {STRIPS} from '../../client/src/renderer/rigs/mortar_sixteen_metadata.js';
import {Renderer} from '../../client/src/renderer/index.js';
import {selectFrameStripPage} from '../../client/src/renderer/rigs/frame_strip_page_selection.js';
import {frameStripFrameIndex,frameStripVisualFacing,renderFrameStripUnit} from '../../client/src/renderer/rigs/frame_strip_runtime.js';
import {frameStripShadowOverrides} from '../../client/src/renderer/frame_strip_shadow_overrides.js';
import {composeTeamPaintRgba} from '../../client/src/renderer/rigs/team_paint.js';
import {createInspectionPngPixiFactory,FakeContainer} from '../helpers/rig_inspection_pixi.mjs';
import {PNG} from 'pngjs';

const root=new URL('../../client/assets/rigs/mortar-approved-sixteen-v1/',import.meta.url);
const read=name=>fs.readFileSync(new URL(name,root));
const registration=JSON.parse(read('registration.json')),approval=JSON.parse(read('approval.json'));
assert.equal(approval.status,'user-approved-all-sixteen');
const shadowSource=JSON.parse(fs.readFileSync(new URL('../../client/assets/rigs/mortar-approved-five-v1/shadow-model.json',import.meta.url)));
assert.equal(shadowSource.modelSha256,registration.modelSha256,'all sixteen views share the shadow source model');
const previous=JSON.parse(fs.readFileSync(new URL('../../client/assets/rigs/mortar-approved-five-v1/registration.json',import.meta.url)));
for(const old of previous.records){const current=registration.records.find(r=>r.heading===old.heading);assert.equal(current.worldPerSourcePixel,old.worldPerSourcePixel);assert.deepEqual(current.sourcePivot,old.sourcePivot);}
for(const record of registration.records){assert.equal(record.packed.clipped,0);assert.ok(record.maxCoverageError<=1);assert.ok(record.cornerResidualRmsWorldPixels<1.5);}
assert.ok(Math.abs(registration.worldPerMetre-7*1.15)<1e-12);
assert.deepEqual(STRIPS.map(s=>s.supportWeaponHeadingIndices[0]),Array.from({length:16},(_,i)=>i));
for(const[path,hash]of approval.sources.map(source=>[source.path,source.sha256]))assert.equal(
 crypto.createHash('sha256').update(fs.readFileSync(new URL('../../'+path,import.meta.url))).digest('hex'),hash);
const cache=new Map(STRIPS.map(strip=>[`mortar-approved-sixteen:${strip.imageVersion}`,{source:{},image:strip.image}]));
assert.equal(cache.size,16,'every heading needs a distinct loaded texture');
// Validate archived art through the explicit Lab page selector.
function _mortarFrameStrip(entity, context = {}) {
  if (entity.kind !== "mortar_team") return null;
  const directionalPages = STRIPS.map(source => {
    const strip = source;
    return { strip, texture: this._visualFrameStripTextureFor("mortar-approved-sixteen", strip) };
  });
  if (directionalPages.some(page => !page.texture)) return null;
  return selectFrameStripPage({ directionalPages }, entity, context);
}
const renderer={_visualFrameStripTextures:cache,
 _visualFrameStripTextureFor:Renderer.prototype._visualFrameStripTextureFor};
assert.equal(_mortarFrameStrip.call(renderer,{kind:'rifleman'}),null);
const seen=new Set();
for(let h=0;h<16;h++)for(const moving of[false,true]){
 const entity={id:1,kind:'mortar_team',x:2000,y:1940,facing:-Math.PI/2+h*Math.PI/8,state:moving?'move':'idle'};
 const context={frameStripMoving:moving,now:300};
 const selected=_mortarFrameStrip.call(renderer,entity,context);
 const nearest=h;
 assert.equal(selected.strip.supportWeaponHeadingIndices[0],nearest);
 assert.equal(selected.texture.image,selected.strip.image,'selected page must show that page’s pixels');
 assert.equal(frameStripFrameIndex(selected.strip,entity,context),0);
 assert.equal(frameStripVisualFacing(selected.strip,entity,context),0,'never spin an oblique bitmap');
 seen.add(selected.texture);
 const shadows=frameStripShadowOverrides({
  _rigRenderContextFor:()=>context,_frameStripMovementVisual:()=>({moving})},[entity],new Map([[entity.kind, selected]]),{},{});
 assert.equal(shadows.get(1).facing,selected.strip.directional.firstFacing,'shadows follow snapped sprite bearing');
 assert.ok(shadows.get(1).volumes.length>0);
 const harness={_liveRigPools:{units:new Map()},_seen:{units:new Set()},layers:{units:new FakeContainer()},_rigPixiFactory:createInspectionPngPixiFactory()};
 const instance=renderFrameStripUnit(harness,entity,selected.strip,selected.texture,{poolName:'units',layerName:'units',renderContext:context});
 const strip=selected.strip,bounds=strip.poseGeometry.frameBounds[0];
 assert.ok(Math.abs(instance.visualTopY-(entity.y+(bounds.y-strip.frameOrigins[0][1])*strip.worldScale))<1e-8);
 instance.destroy();
}
assert.equal(seen.size,16);
for(let h=0;h<16;h++){
 const facing=-Math.PI/2+h*Math.PI/8;
 for(const[entity,context]of[
  [{kind:'mortar_team',facing:0,weaponFacing:facing,state:'idle'},{frameStripMoving:false}],
  [{kind:'mortar_team',facing,weaponFacing:facing+Math.PI,state:'move'},{frameStripMoving:true}],
  [{kind:'mortar_team',facing:0,weaponFacing:0,setupFacing:facing,setupState:'setting_up',state:'idle'},{}],
 ])assert.deepEqual(_mortarFrameStrip.call(renderer,entity,context).strip.supportWeaponHeadingIndices,[h]);
}
for(const strip of STRIPS){
 const heading=strip.imageVersion.split('-').at(-1);
 const fixed=PNG.sync.read(fs.readFileSync(new URL('../../client'+strip.teamPaint.baseImage,import.meta.url)));
 const paint=PNG.sync.read(fs.readFileSync(new URL('../../client'+strip.teamPaint.paintImage,import.meta.url)));
 const neutral=PNG.sync.read(fs.readFileSync(new URL('../../client'+strip.image,import.meta.url)));
 for(const[material,path]of[['fixed',strip.teamPaint.baseImage],['paint',strip.teamPaint.paintImage],['neutral',strip.image]])
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(new URL('../../client'+path,import.meta.url))).digest('hex'),approval.reviewedLayerSha256[heading][material]);
 assert.ok(fixed.width<=2048&&fixed.height<=2048);
 for(const color of[0xffffff,0x0072b2,0xd55e00]){
  const rgba=composeTeamPaintRgba(fixed.data,paint.data,color);
  for(let i=3;i<rgba.length;i+=4)assert.equal(rgba[i],neutral.data[i]);
 }
}
console.log('Approved mortar sixteen: every exact bearing/texture, model scale, shadows, HP and palette alpha passed.');
