import assert from'node:assert/strict';import fs from'node:fs';import{PNG}from'pngjs';import{STRIPS}from'../../client/src/renderer/rigs/sword_disciple_sixteen_metadata.js';import{frameStripFrameIndex}from'../../client/src/renderer/rigs/frame_strip_runtime.js';import{selectFrameStripPage}from'../../client/src/renderer/rigs/frame_strip_page_selection.js';import{KIND,STATE,WEAPON_KIND}from'../../client/src/protocol.js';import{_experimentalRiflemanFrameStrip as route}from'../../client/src/renderer/experimental_graphics.js';
const root=new URL('../../client/assets/rigs/sword-disciple-sixteen-v1/',import.meta.url),mapping=JSON.parse(fs.readFileSync(new URL('generated/registration.json',root))).sourceMapping,pages=STRIPS.map(strip=>({strip,texture:{}})),sources=new Map();
assert.equal(STRIPS.length,2);assert.equal(mapping.length,160);assert.equal(new Set(mapping.map(m=>m.bearing)).size,16);
for(let page=0;page<2;page++){
 const s=STRIPS[page];assert.equal(s.groundContactShadow,false);for(const k of['groundContactPoints','groundContactPointsByFrame','groundContactFacingByFrame','reviewFrameSequence'])assert.equal(s[k],undefined);
 const layers=Object.fromEntries(['fixed','paint','neutral'].map(l=>[l,PNG.sync.read(fs.readFileSync(new URL(`generated/page-${page}-${l}.png`,root)))]));
 for(const m of mapping.filter(m=>m.page===page)){
  if(!sources.has(m.source)){const r=new URL('../'+m.source+'/',root);sources.set(m.source,{strip:JSON.parse(fs.readFileSync(new URL('generated/strip.json',r))),layers:Object.fromEntries(['fixed','paint','neutral'].map(l=>[l,PNG.sync.read(fs.readFileSync(new URL('generated/'+l+'.png',r)))]))});}
  const old=sources.get(m.source),f=m.sourceFrame;assert.deepEqual(s.frameOrigins[m.frame],old.strip.frameOrigins[f]);assert.deepEqual(s.poseGeometry.frameBounds[m.frame],old.strip.poseGeometry.frameBounds[f]);
  for(const l of Object.keys(layers)){const a=old.layers[l],b=layers[l];assert(b.width<=2048&&b.height<=2048);for(let y=0;y<192;y++){const i=((Math.floor(f/old.strip.frameColumns)*192+y)*a.width+f%old.strip.frameColumns*160)*4,j=((Math.floor(m.frame/8)*192+y)*b.width+m.frame%8*160)*4;assert.deepEqual(a.data.subarray(i,i+640),b.data.subarray(j,j+640),'approved visible RGBA preserved');}}
 }
}
for(let bearing=0;bearing<16;bearing++)for(const wrap of[-Math.PI*2,0,Math.PI*2]){
 const facing=-Math.PI/2+bearing*Math.PI/8+wrap,e={kind:KIND.WARRIOR,state:STATE.MOVE,facing,weaponFacing:facing},entry={directionalPages:pages},page=selectFrameStripPage(entry,e,{frameStripMoving:true}),s=page.strip,slot=bearing%8;assert.equal(page,pages[Math.floor(bearing/8)]);assert.equal(frameStripFrameIndex(s,e,{frameStripMoving:false}),slot);assert.equal(frameStripFrameIndex(s,e,{frameStripMoving:false,swordReadyNearEnemy:true}),72+slot);
 for(let phase=0;phase<4;phase++){assert.equal(frameStripFrameIndex(s,e,{frameStripMoving:true,now:phase*200}),8+slot*4+phase);assert.equal(frameStripFrameIndex(s,e,{frameStripMoving:true,recoilProgress:1,recoilPhase:(phase+.1)/4,recoilWeaponKind:WEAPON_KIND.WARRIOR_SWORD}),40+phase*8+slot);}
 const renderer={_experimentalGraphicsEnabled:true,_visualFrameStripTextureFor:()=>({})};assert.equal(route.call(renderer,e,{frameStripMoving:true}).strip,s);
}
// During attacks and rest, weapon-facing selects both page and frame; movement uses body-facing.
const e={facing:-Math.PI/2,weaponFacing:Math.PI/2,state:STATE.MOVE};assert.equal(selectFrameStripPage({directionalPages:pages},e,{frameStripMoving:true}),pages[0]);assert.equal(selectFrameStripPage({directionalPages:pages},e,{frameStripMoving:false}),pages[1]);assert.equal(selectFrameStripPage({directionalPages:pages},e,{frameStripMoving:true,recoilProgress:1,recoilWeaponKind:WEAPON_KIND.WARRIOR_SWORD}),pages[1]);
console.log('Sword Disciple16-bearing contracts passed (160 exact RGBA cells, origin/bounds, page+pose priority, no foot circles)');
