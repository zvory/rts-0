// Neutral-id gait samples verify authored order; formation offsets have separate contracts.
import assert from 'node:assert/strict';
import {infantryPoseFrame,experimentalInfantryMuzzle} from '../client/src/renderer/rigs/infantry_pose_animation.js';
import {experimentalInfantryShadowVolumes} from '../client/src/renderer/infantry_shadow_pose.js';
import {SETUP,WEAPON_KIND} from '../client/src/protocol.js';
for(let d=0;d<16;d++){
 const e={x:100,y:100,kind:'machine_gunner',facing:Math.PI/2+d*Math.PI/8,weaponFacing:Math.PI/2+d*Math.PI/8,setupState:SETUP.PACKED},mg={strip:{infantryAnimation:'machine_gunner'}},pf={strip:{infantryAnimation:'panzerfaust'}};
 assert.equal(infantryPoseFrame(mg,e,{now:0,frameStripMoving:false}),d*16);
 for(let p=0;p<6;p++)assert.equal(infantryPoseFrame(mg,e,{now:p*90,frameStripMoving:true}),d*16+1+p);
 for(const[progress,pose]of[[0,0],[.25,7],[.45,8],[.65,9],[1,10]])assert.equal(infantryPoseFrame(mg,{...e,setupState:SETUP.SETTING_UP},{setupVisual:{frameProgress:progress}}),d*16+pose);
 for(const[progress,pose]of[[1,10],[.65,9],[.45,8],[.25,7],[0,0]])assert.equal(infantryPoseFrame(mg,{...e,setupState:SETUP.TEARING_DOWN},{setupVisual:{frameProgress:progress}}),d*16+pose);
 const fire={recoilProgress:1,recoilWeaponKind:WEAPON_KIND.MACHINE_GUNNER_MG};
 assert.equal(infantryPoseFrame(mg,e,fire),d*16,'MG cannot hip-fire');
 assert.equal(infantryPoseFrame(mg,{...e,setupState:SETUP.DEPLOYED},fire),d*16+11);
 assert.equal(infantryPoseFrame(mg,{...e,setupState:SETUP.DEPLOYED},{...fire,occupiedTrench:true}),d*16+15);
 for(const[progress,pose]of[[0,12],[.3,13],[.6,14],[1,14]])assert.equal(infantryPoseFrame(mg,{...e,setupState:SETUP.SETTING_UP},{occupiedTrench:true,setupVisual:{frameProgress:progress}}),d*16+pose);
 for(let p=0;p<6;p++)assert.equal(infantryPoseFrame(pf,e,{now:p*90,frameStripMoving:true}),d*16+2+p);
 for(const[progress,pose]of[[0,8],[.3,9],[.6,10],[1,11]])assert.equal(infantryPoseFrame(pf,{...e,panzerfaustWindupProgress:progress},{}),d*16+pose);
 for(const[phase,pose]of[[0,12],[.3,13],[.8,14]])assert.equal(infantryPoseFrame(pf,e,{recoilProgress:1,recoilPhase:phase,recoilWeaponKind:WEAPON_KIND.PANZERFAUST_LOADED_SHOT}),d*16+pose);
 assert.equal(infantryPoseFrame(pf,e,{recoilProgress:1,recoilPhase:.9,recoilWeaponKind:WEAPON_KIND.RIFLEMAN_RIFLE}),d*16+15);
 assert.equal(infantryPoseFrame(pf,{...e,facing:e.facing+Math.PI},{now:0,frameStripMoving:true}),((d+8)%16)*16+2,'movement uses body rather than weapon bearing');
 const stopped={...e,facing:e.facing+Math.PI,panzerfaustWindupProgress:.6};
 assert.equal(infantryPoseFrame(pf,stopped,{frameStripMoving:true}),d*16+10,'launcher windup uses weapon bearing despite lingering movement');
 assert.equal(infantryPoseFrame(pf,{...stopped,panzerfaustWindupProgress:undefined},{frameStripMoving:true,recoilProgress:1,recoilPhase:0,recoilWeaponKind:WEAPON_KIND.PANZERFAUST_LOADED_SHOT}),d*16+12,'launcher release uses weapon bearing despite lingering movement');
}
assert.deepEqual(experimentalInfantryMuzzle({poseGeometry:{muzzleByFrame:[{x:8,y:-20}]}},{x:100,y:200},0,.5,true,10),{x:104,y:195});
assert.equal(experimentalInfantryShadowVolumes({kind:'rifleman'}),null);
assert.equal(experimentalInfantryShadowVolumes({kind:'machine_gunner',setupState:SETUP.PACKED}),null);
const prone=experimentalInfantryShadowVolumes({kind:'machine_gunner',setupState:SETUP.DEPLOYED});assert.deepEqual(prone[0].size,[40,10,2.5]);assert.equal(prone[0].center[2],prone[0].size[2]/2,'prone box touches ground');
assert.deepEqual(experimentalInfantryShadowVolumes({kind:'machine_gunner',setupState:SETUP.DEPLOYED,occupiedTrenchId:4})[0].size,[12,10,7]);
console.log('Infantry animation contracts: all headings, gait, MG setup/teardown/trench/no hip fire, launcher handling, muzzle and grounded shadows passed');

import {experimentalGraphicsFromSearch} from "../client/src/experimental_graphics_settings.js";
assert.equal(experimentalGraphicsFromSearch("?rtsExperimentalGraphics=1"),true);assert.equal(experimentalGraphicsFromSearch("?rtsExperimentalGraphics=0"),false);assert.equal(experimentalGraphicsFromSearch("?rtsExperimentalGraphics=oops"),null);

import {selectionProxyForEntity} from "../client/src/input/selection_projection.js";
for(const kind of ["rifleman","machine_gunner","panzerfaust"]){const e={id:9,kind,x:200,y:300,facing:0};const before=selectionProxyForEntity(e),after=selectionProxyForEntity(e,32,null,true);assert.deepEqual(after.footprint,before.footprint);assert.equal(after.uprightClick,true);}
assert.equal(selectionProxyForEntity({id:10,kind:"machine_gunner",x:200,y:300,facing:0,setupState:SETUP.DEPLOYED},32,null,true).uprightClick,false);

import {_experimentalRiflemanFrameStrip} from '../client/src/renderer/experimental_graphics.js';
import {PANZERFAUST_COMBINED_PAGES} from '../client/src/renderer/rigs/panzerfaust_combined_review.js';
import {interactLaunchUrl} from '../scripts/interact/game_launch_url.ts';
const loads=[],renderer={_experimentalGraphicsEnabled:false,_visualFrameStripTextureFor(key,strip){loads.push(key+':'+strip.imageVersion);return{source:{}};}};
assert.equal(_experimentalRiflemanFrameStrip.call(renderer,{kind:'machine_gunner'}),null);assert.equal(loads.length,0,'default-off preference must not load experimental art');
renderer._experimentalGraphicsEnabled=true;
const rifle=_experimentalRiflemanFrameStrip.call(renderer,{kind:'rifleman'}).strip,gunner=_experimentalRiflemanFrameStrip.call(renderer,{kind:'machine_gunner'}).strip,loaded=_experimentalRiflemanFrameStrip.call(renderer,{kind:'panzerfaust',panzerfaustLoaded:true}).strip;
assert.equal(rifle.riflemanEightAnimation,true);assert.equal(gunner.mgHumanAnimation,true);assert.equal(loaded.panzerfaustCardinalAnimation,true);
assert.equal(_experimentalRiflemanFrameStrip.call(renderer,{kind:'panzerfaust',panzerfaustLoaded:false},{recoilWeaponKind:WEAPON_KIND.PANZERFAUST_LOADED_SHOT,recoilProgress:1}).strip,loaded,'launch recovery survives the authoritative loaded flag being consumed');
assert.equal(_experimentalRiflemanFrameStrip.call(renderer,{kind:'panzerfaust',panzerfaustLoaded:false},{}).strip,loaded,'spent launcher keeps its approved Panzerfaust uniform');
assert.equal(_experimentalRiflemanFrameStrip.call(renderer,{kind:'tank'}),null);assert.equal(new Set(loads).size,2+PANZERFAUST_COMBINED_PAGES.length,'each unit and Panzerfaust page owns a distinct experimental texture cache key');
for(const strip of [rifle,gunner,loaded]){
 const count=strip===rifle?320:strip===gunner?160:96,headings=strip===loaded?4:16;
 assert.equal(strip.frameCount,count);assert(strip.frameWidth*strip.frameColumns<=2048);assert(strip.frameHeight*Math.ceil(strip.frameCount/strip.frameColumns)<=2048);assert.equal(strip.directional.directionCount,headings);
 assert.equal(strip.frameOrigins.length,count);assert.equal(strip.poseGeometry.muzzleByFrame.length,count);
 for(let f=0;f<count;f++){const b=strip.poseGeometry.frameBounds[f];assert(b.width>0&&b.height>0&&b.x>=0&&b.y>=0&&b.x+b.width<=strip.frameWidth&&b.y+b.height<=strip.frameHeight);assert(strip.frameOrigins[f].every(Number.isFinite));assert(Number.isFinite(strip.poseGeometry.muzzleByFrame[f].x)&&Number.isFinite(strip.poseGeometry.muzzleByFrame[f].y));}
}
renderer._experimentalGraphicsEnabled=false;assert.equal(_experimentalRiflemanFrameStrip.call(renderer,{kind:'machine_gunner'}),null);
const prior=process.env.RTS_INTERACT_EXPERIMENTAL_GRAPHICS;
try{process.env.RTS_INTERACT_EXPERIMENTAL_GRAPHICS='1';const url=interactLaunchUrl({mode:'lab',baseUrl:'http://127.0.0.1:9000',room:'test',map:'1v1-no-terrain',opponent:'',seed:'1',scenario:'blank',devScenario:{id:'',unit:'',count:0,blocker:'',case:''}});assert.equal(new URL(url).searchParams.get('rtsExperimentalGraphics'),'1');}
finally{if(prior===undefined)delete process.env.RTS_INTERACT_EXPERIMENTAL_GRAPHICS;else process.env.RTS_INTERACT_EXPERIMENTAL_GRAPHICS=prior;}
console.log('Experimental infantry routing: opt-in, distinct caches, spent-launcher recovery, complete packed geometry and Lab startup passed');

import {tiltScreen} from '../client/src/camera_tilt.js';
import {MapTiltPresentation,presentBattlefield} from '../client/src/renderer/map_tilt.js';
const priorPixi=globalThis.PIXI;let texturesDestroyed=0,meshesDestroyed=0,resizes=0;
try{
 globalThis.PIXI={RenderTexture:{create(options){return{...options,source:{resolution:options.resolution},resize(w,h,resolution){this.width=w;this.height=h;this.source.resolution=resolution;resizes++;},destroy(){texturesDestroyed++;}};}},PerspectiveMesh:class{constructor(options){Object.assign(this,options);this.geometry={uvs:new Float32Array([0,0,.5,.5,1,1])};}setCorners(...points){assert(points.every(Number.isFinite));}destroy(){meshesDestroyed++;}}};
 const app={renderer:{screen:{width:1100,height:900},resolution:1,render({target}){assert.equal(target.source.resolution,this.resolution);}},stage:{addChildAt(){}},render(){}},plane=new MapTiltPresentation(app),world={visible:true,x:61.25,y:-6.5,position:{set(x,y){world.x=x;world.y=y;}}};
 plane.present(world,35);const texture=plane.texture,mesh=plane.mesh;
 app.renderer.resolution=2;plane.present(world,35);app.renderer.screen.width=1000;plane.present(world,35);
 assert.equal(plane.texture,texture,'DPR/viewport changes must preserve the texture source referenced by cached GPU bind groups');assert.equal(plane.mesh,mesh);assert.equal(resizes,2);assert.equal(texturesDestroyed,0);
 const owner={app,world,_mapTiltDegrees:0,_mapTiltPresentation:plane};presentBattlefield(owner);assert.equal(plane.mesh.visible,false);assert.equal(world.visible,true);owner._mapTiltDegrees=35;presentBattlefield(owner);assert.equal(plane.texture,texture);assert.equal(plane.mesh.visible,true);
 // Every viewport corner must land inside the padded sheet. Remapping from
 // the same original UVs on every resize prevents cumulative drift.
 for(const [w,h,resolution,degrees] of [[1920,1080,2,35],[799,1111,1.25,45],[2559,987,1.5,.1],[1920,1080,2,35]]){
   app.renderer.screen={width:w,height:h};
   app.renderer.resolution=resolution;
   let left,top;
   app.renderer.render=()=>{left=61.25-world.x;top=-6.5-world.y;};
   plane.present(world,degrees);
   assert.equal(world.x,61.25);assert.equal(world.y,-6.5);
   for(const offset of [left,top])assert(Math.abs(offset*resolution-Math.round(offset*resolution))<1e-6);
   for(const x of [0,w])for(const y of [0,h]){
     const ground=tiltScreen({viewW:w,viewH:h,mapTilt:degrees},{x,y},true);
     const tx=ground.x+w/2-left,ty=ground.y+h/2-top;
     assert(tx>=1/resolution&&tx<=texture.width-1/resolution);
     assert(ty>=1/resolution&&ty<=texture.height-1/resolution);
   }
   if(degrees===35)assert(texture.width*texture.height<1.5*w*h);
   const uvs=mesh.geometry.uvs;
   for(let i=0;i<=2;i++){
     assert(Math.abs(uvs[2*i]*texture.width+left-i*w)<.001);
     assert(Math.abs(uvs[2*i+1]*texture.height+top-i*h)<.001);
   }
   plane.present(world,degrees);
   assert.equal(mesh.geometry.uvs,uvs);
 }
 app.render=()=>{throw new Error('presentation failed');};
 assert.throws(()=>plane.present(world,35),/presentation failed/);
 assert.equal(world.x,61.25);assert.equal(world.y,-6.5);assert.equal(world.visible,true);
 plane.destroy();assert.equal(texturesDestroyed,1);assert.equal(meshesDestroyed,1);
}finally{if(priorPixi===undefined)delete globalThis.PIXI;else globalThis.PIXI=priorPixi;}

assert.equal(infantryPoseFrame({strip:{infantryAnimation:"machine_gunner"}},{kind:"machine_gunner",state:"move",facing:NaN,setupState:SETUP.PACKED},{now:0}),12*16+1);
assert.equal(infantryPoseFrame({strip:{infantryAnimation:"machine_gunner"}},{kind:"machine_gunner",state:"move",facing:0,setupState:SETUP.PACKED},{now:0,frameStripMoving:false}),12*16);

import {_drawPanzerfaustShots} from '../client/src/renderer/panzerfaust_feedback.js';
import {RecordingGraphics} from './client_contracts/pixi_fakes.mjs';
const launch = {from: 9, fromX: 200, fromY: 300, toX: 500, toY: 300, createdAt: 0, durationMs: 500};
const launchRenderer = {_experimentalGraphicsEnabled: true, _feedbackGfx: new RecordingGraphics(),
  _experimentalRiflemanFrameStrip: () => ({strip: loaded}),
  _unitRenderContexts: new Map([[9, {occupiedTrench: true}]]), visualNow: () => 100};
let visibleShooter = {id: 9, kind: 'panzerfaust'};
let liveLaunches = [launch];
const launchState = {livePanzerfaustShots: () => liveLaunches, entityById: () => visibleShooter};
_drawPanzerfaustShots.call(launchRenderer, launchState);
const initialFlight = structuredClone(launchRenderer._feedbackGfx.calls);
launchRenderer._unitRenderContexts.set(9, {occupiedTrench: false});
launchRenderer._feedbackGfx.calls = [];
// Presentation frames can reconstruct shot objects, so object identity is not a shot key.
liveLaunches = [{...launch}];
_drawPanzerfaustShots.call(launchRenderer, launchState);
assert.deepEqual(launchRenderer._feedbackGfx.calls, initialFlight, 'leaving a trench must not move an in-flight launch origin');
visibleShooter = null;
launchRenderer._feedbackGfx.calls = [];
_drawPanzerfaustShots.call(launchRenderer, launchState);
assert.deepEqual(launchRenderer._feedbackGfx.calls, initialFlight, 'losing sight of the shooter must not move an in-flight launch origin');
assert.deepEqual(launch, {from: 9, fromX: 200, fromY: 300, toX: 500, toY: 300, createdAt: 0, durationMs: 500}, 'rendering preserves authoritative shot geometry');
liveLaunches = [];
_drawPanzerfaustShots.call(launchRenderer, launchState);
assert.equal(launchRenderer._experimentalPanzerfaustOrigins.size, 0, 'expired launch geometry is released');
visibleShooter = {id: 9, kind: 'panzerfaust', panzerfaustLoaded: true};
liveLaunches = [launch];
launchRenderer._experimentalRiflemanFrameStrip = () => null;
_drawPanzerfaustShots.call(launchRenderer, launchState);
assert.deepEqual([...launchRenderer._experimentalPanzerfaustOrigins.values()], [{x: 200, y: 300}], 'unavailable launcher atlas keeps normal-art launch geometry');
launchRenderer._experimentalRiflemanFrameStrip = () => ({strip: loaded});
_drawPanzerfaustShots.call(launchRenderer, launchState);
assert.deepEqual([...launchRenderer._experimentalPanzerfaustOrigins.values()], [{x: 200, y: 300}], 'loading the launcher atlas must not move an existing flight');
console.log('Experimental launcher flight remains stable across trench exit, shooter disappearance and reconstructed presentation frames');

import {getVisualProfile} from "../client/src/visual_profiles.js";
const reviewProfile=getVisualProfile("infantry-animation-55");assert(reviewProfile);assert.equal(reviewProfile.frameStripOverrides,undefined);assert.equal(reviewProfile.staticSamples,undefined);assert.equal(reviewProfile.grassTechnique,undefined);assert.deepEqual(reviewProfile.initialCamera.focus,{x:2016,y:1900});
