import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { experimentalTankShadowVolumes } from '../../client/src/renderer/tank_shadow_pose.js';
import { TANK_SHADOW_MODEL as model } from '../../client/src/renderer/rigs/tank_shadow_metadata.js';
import { TANK_EIGHT_STRIP as strip } from '../../client/src/renderer/rigs/tank_eight_metadata.js';
import { modelTriangles } from '../../scripts/art/unit-pose-guide/geometry.mjs';
import { renderFrameStripUnit } from '../../client/src/renderer/rigs/frame_strip_runtime.js';
import { createInspectionPngPixiFactory, FakeContainer } from '../helpers/rig_inspection_pixi.mjs';
const record=JSON.parse(fs.readFileSync('client/assets/rigs/kriegsia-tank-eight-review-v1/shadow-model.json'));
assert.equal(model.parts.length,3,'bounded three-box model; no per-wheel or cosmetic shadow meshes');
assert.equal(experimentalTankShadowVolumes({kind:'worker'}),null);
for(const source of record.sources){assert.equal(crypto.createHash('sha256').update(fs.readFileSync(source.file)).digest('hex'),source.sha256);}
const sourceModels=record.sources.map(s=>JSON.parse(fs.readFileSync(s.file)));
for(const part of record.parts){
 const selected=sourceModels.flatMap(m=>m.primitives).filter(p=>part.sourcePrimitiveIds.includes(p.id));
 const points=modelTriangles({...sourceModels[0],primitives:selected}).flatMap(t=>t.points);
 for(const p of points)for(let k=0;k<3;k++)assert(p[k]>=part.center[k]-part.size[k]/2-1e-6 && p[k]<=part.center[k]+part.size[k]/2+1e-6,'proxy encloses its actual generation-model geometry');
}
const rotate=(x,y,a)=>[x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a)];
const worldCenter=(v,e)=>{const p=rotate(v.center[0],v.center[1],v.facing);return[e.x+p[0],e.y+p[1],v.center[2]];};
const ppu=strip.worldPerMetre;
const harness={_liveRigPools:{units:new Map()},_seen:{units:new Set()},layers:{units:new FakeContainer()},_rigPixiFactory:createInspectionPngPixiFactory()};
const texture={source:{}};
const count=strip.directional.directionCount;
for(let b=0;b<count;b++)for(let w=0;w<count;w++){
 const body=-Math.PI/2+b*Math.PI*2/count,weapon=-Math.PI/2+w*Math.PI*2/count;
 const entity={kind:'tank',x:240,y:350,facing:body,weaponFacing:weapon};
 const volumes=experimentalTankShadowVolumes(entity),ring=rotate(model.rotationPivot[0]*ppu,model.rotationPivot[1]*ppu,body);
 assert.equal(volumes[0].facing,body);assert.equal(volumes[1].facing,weapon);
 for(let i=1;i<3;i++){
  const p=model.parts[i],around=rotate((p.center[0]-model.rotationPivot[0])*ppu,(p.center[1]-model.rotationPivot[1])*ppu,weapon),actual=worldCenter(volumes[i],entity);
  assert(Math.abs(actual[0]-(entity.x+ring[0]+around[0]))<1e-8);
  assert(Math.abs(actual[1]-(entity.y+ring[1]+around[1]))<1e-8);
  assert.equal(actual[2],p.center[2]*ppu);
 }
 assert.deepEqual(volumes,experimentalTankShadowVolumes({...entity,facing:body+.1,weaponFacing:weapon-.1}), 'shadow uses same snapped direction as art between 22.5-degree steps');
 const instance=renderFrameStripUnit(harness,{...entity,id:1},strip,texture,{poolName:'units',layerName:'units',renderContext:{}});
 const ellipse=instance.groundShadow.commands.find(c=>c.op==='drawEllipse');
 assert.equal(ellipse.rx,model.parts[0].size[0]*ppu/2);
 assert.equal(ellipse.ry,model.parts[0].size[1]*ppu/2);
 assert.equal(instance.groundShadow.rotation,body,'contact shadow follows the hull when no sun-driven shadow is available');
 assert.equal(instance.groundShadow.clearCount,1,'unchanged contact dimensions reuse their geometry while turning');
}
harness._liveRigPools.units.get(1).destroy();
console.log('tank shadow: source geometry, three-box budget and all256 independent rotations passed');
