import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {STRIPS} from '../../client/src/renderer/rigs/anti_tank_all_painted_metadata.js';
import {Renderer} from '../../client/src/renderer/index.js';
import {selectFrameStripPage} from '../../client/src/renderer/rigs/frame_strip_page_selection.js';
import {frameStripFrameIndex,frameStripVisualFacing,renderFrameStripUnit} from '../../client/src/renderer/rigs/frame_strip_runtime.js';
import {frameStripShadowOverrides} from '../../client/src/renderer/frame_strip_shadow_overrides.js';
import {scaleAntiTankStrip} from '../../client/src/renderer/rigs/anti_tank_visual_scale.js';
import {createInspectionPngPixiFactory,FakeContainer} from '../helpers/rig_inspection_pixi.mjs';

const root='client/assets/rigs/anti-tank-all-painted-candidate-v1';
const approval=JSON.parse(fs.readFileSync(root+'/approval.json'));
assert.equal(approval.status,'user-approved');
for(const asset of approval.runtimeAssets)assert.equal(crypto.createHash('sha256').update(fs.readFileSync(asset.path)).digest('hex'),asset.sha256,'activation must use the previously approved layers');
const textures=new Map(STRIPS.map(strip=>[`anti-tank-approved-sixteen:${strip.imageVersion}`,{source:{},image:strip.image}]));
// Validate archived art through the explicit Lab page selector.
function _antiTankFrameStrip(entity, context = {}) {
  if (entity.kind !== "anti_tank_gun") return null;
  const directionalPages = STRIPS.map(source => {
    const strip = scaleAntiTankStrip(source);
    return { strip, texture: this._visualFrameStripTextureFor("anti-tank-approved-sixteen", strip) };
  });
  if (directionalPages.some(page => !page.texture)) return null;
  return selectFrameStripPage({ directionalPages }, entity, context);
}
const renderer={_visualFrameStripTextures:textures,
 _visualFrameStripTextureFor:Renderer.prototype._visualFrameStripTextureFor};
assert.equal(Renderer.prototype._antiTankFrameStrip, undefined);
assert.equal(_antiTankFrameStrip.call(renderer,{kind:'rifleman'}),null);
const loading={...renderer,_visualFrameStripTextures:new Map([...textures].slice(0,3)),_visualFrameStripTextureLoads:new Map([...textures.keys()].map(key=>[key,Promise.resolve()]))};
assert.equal(_antiTankFrameStrip.call(loading,{kind:'anti_tank_gun',facing:0}),null,'partial page readiness must not switch art for only some bearings');
assert.equal(loading._infantryStrips, undefined);
loading._visualFrameStripTextures=textures;
assert.ok(_antiTankFrameStrip.call(loading,{kind:'anti_tank_gun',facing:0}),'pending page load can recover');

const seen=new Set(),harness={_liveRigPools:{units:new Map()},_seen:{units:new Set()},layers:{units:new FakeContainer()},_rigPixiFactory:createInspectionPngPixiFactory()};
for(let h=0;h<16;h++){
 const facing=-Math.PI/2+h*Math.PI/8,other=facing+Math.PI/8;
 for(const[entity,context,frameFor]of[
  [{facing:other,weaponFacing:facing,setupState:'deployed'},{frameStripMoving:false},d=>4+d],
  [{facing,weaponFacing:other,state:'move',setupState:'packed'},{frameStripMoving:true},d=>d],
  [{facing:other,weaponFacing:other,setupFacing:facing,setupState:'setting_up'},{frameStripMoving:true,setupVisual:{frameProgress:3.5/8}},d=>8+d*8+3],
  [{facing:other,weaponFacing:facing,setupState:'deployed'},{frameStripMoving:true,recoilProgress:1,recoilPhase:1.5/4,recoilWeaponKind:'anti_tank_gun'},d=>40+d*4+1],
 ]){
  Object.assign(entity,{id:1,kind:'anti_tank_gun',x:2000,y:1940});
  const selected=_antiTankFrameStrip.call(renderer,entity,context),strip=selected.strip,d=strip.supportWeaponHeadingIndices.indexOf(h);
  assert.ok(d>=0);assert.equal(selected.texture.image,strip.image);assert.equal(frameStripFrameIndex(strip,entity,context),frameFor(d));
  assert.equal(strip.worldScale,.375);assert.ok(Math.abs(strip.wholeUnitRecoilPx-.6)<1e-9);assert.equal(frameStripVisualFacing(strip,entity,context),0,'do not rotate painted views');
  const raw=STRIPS.find(s=>s.supportWeaponHeadingIndices.includes(h));
  assert.deepEqual(strip,scaleAntiTankStrip(raw),'directional rendering and the reviewed Lab use the same single scale application');
  seen.add(selected.texture);
  const shadows=frameStripShadowOverrides({
   _rigRenderContextFor:()=>({...context}),_frameStripMovementVisual:()=>({moving:context.frameStripMoving})},[entity],new Map([[entity.kind, selected]]),{},{});
  assert.ok(Math.abs(shadows.get(1).facing-facing)<1e-9,'shadow page must follow body/setup/firing bearing');
  assert.ok(shadows.get(1).volumes.length>0);
  const instance=renderFrameStripUnit(harness,entity,strip,selected.texture,{poolName:'units',layerName:'units',renderContext:context});
  assert.ok(Number.isFinite(instance.visualTopY));assert.equal(instance.strip,strip);instance.destroy();harness._liveRigPools.units.clear();
 }
}
assert.equal(seen.size,4);
console.log('Directional AT16: exact approved pages, one scale application, all bearing/setup/recoil routes, atomic readiness, and matching shadows passed');
