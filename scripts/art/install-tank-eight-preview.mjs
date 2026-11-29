import fs from'node:fs';const root='client/assets/rigs/kriegsia-tank-eight-review-v1',spec=JSON.parse(fs.readFileSync(root+'/review/strip.json')),backups={},changed={};function patch(f,from,to){if(!(f in backups))backups[f]=fs.readFileSync(f,'utf8');const s=changed[f]??backups[f];if(!s.includes(from))throw Error('Missing patch point '+f);changed[f]=s.replace(from,to);}
patch('client/src/experimental_graphics_settings.js','export function readExperimentalGraphicsEnabled(storage = undefined) {','export function readExperimentalGraphicsEnabled(storage = undefined) {\n return true;');
patch('client/src/renderer/index.js','import { presentBattlefield }','import { TANK_EIGHT_REVIEW } from "./rigs/tank_eight_preview.js";\nimport { presentBattlefield }');
patch('client/src/renderer/index.js','this._liveFrameStripsByKind = createLiveFrameStrips();','this._liveFrameStripsByKind = new Map([...createLiveFrameStrips(),["tank",TANK_EIGHT_REVIEW]]);');
patch('client/src/renderer/units.js','const frameStripKey = liveFrameStripKeyForEntity(e);','const frameStripKey = this._liveFrameStripsByKind.has(e.kind) ? e.kind : liveFrameStripKeyForEntity(e);');
patch('client/src/renderer/units.js','this._experimentalRiflemanFrameStrip?.(e,experimentalContext)','(e.kind === "tank" ? null : this._experimentalRiflemanFrameStrip?.(e,experimentalContext))');
patch('client/src/renderer/rigs/frame_strip_runtime.js','  const idleFrame = validFrame(strip, strip?.idleFrame ?? 0);','  if(strip.tankEightReview) return tankEightDirection(entity.facing);\n  const idleFrame = validFrame(strip, strip?.idleFrame ?? 0);');
patch('client/src/renderer/rigs/frame_strip_runtime.js','  updateUprightUnitSprite(renderer, instance);','  updateUprightUnitSprite(renderer, instance);\n  updateTankEightTurret(renderer,instance,entity,renderContext);');
changed['client/src/renderer/rigs/frame_strip_runtime.js']+=`
function tankEightDirection(angle){return ((Math.round(((Number.isFinite(angle)?angle:0)+Math.PI/2)/(Math.PI/4))%8)+8)%8;}
function updateTankEightTurret(renderer,instance,entity,context){
 if(!instance.strip.tankEightReview||instance.silhouetteShadow)return;
 const body=tankEightDirection(entity.facing),weapon=tankEightDirection(entity.weaponFacing??entity.facing),ba=-Math.PI/2+body*Math.PI/4,wa=-Math.PI/2+weapon*Math.PI/4,frame=8+weapon;
 if(!instance.reviewTurret){const sprite=instance._pixiFactory.createSprite(instance.frameTextures[frame]);sprite.anchor.set(.5);instance.container.addChild(sprite);instance.reviewTurret={container:instance.container,sprite,strip:instance.strip,silhouetteShadow:false};}
 const child=instance.reviewTurret,offset=frameStripSpriteOffset(instance.strip,frame),ppu=11,forward=.25,recoil=Math.max(0,Number(context.recoilProgress)||0)*1.5;
 offset.x+=forward*(Math.cos(ba)-Math.cos(wa))*ppu-Math.cos(wa)*recoil;
 offset.y+=forward*(Math.sin(ba)-Math.sin(wa))*Math.sin(55*Math.PI/180)*ppu-Math.sin(wa)*Math.sin(55*Math.PI/180)*recoil;
 child.sprite.texture=instance.frameTextures[frame];child.sprite.scale.set(instance.strip.worldScale);child.sprite.position.set(offset.x,offset.y);child.sprite.tint=instance.sprite.tint;child.sprite.visible=true;updateUprightUnitSprite(renderer,child);
 if(!instance.reviewGuide){instance.reviewGuide=instance._pixiFactory.createGraphics();instance.container.addChildAt(instance.reviewGuide,0);}
 const g=instance.reviewGuide;g.clear();const arrow=(a,color,length,width)=>{const fx=Math.cos(a),fy=Math.sin(a);g.moveTo(-length*.6*fx,-length*.6*fy).lineTo(length*fx,length*fy).stroke({color,width,alpha:.9});g.moveTo((length-8)*fx-5*fy,(length-8)*fy+5*fx).lineTo(length*fx,length*fy).lineTo((length-8)*fx+5*fy,(length-8)*fy-5*fx).stroke({color,width,alpha:.9});};arrow(entity.facing,0xffee99,64,1);arrow(entity.weaponFacing??entity.facing,0x55ffff,80,1.4);
}
`;
patch('client/src/renderer/muzzle_feedback.js','    const experimental = this._experimentalRiflemanFrameStrip?.(attacker);','    const experimental = this._experimentalRiflemanFrameStrip?.(attacker);\n    const tankReview = this._liveFrameStripsByKind.get(attacker.kind)?.tankEightReview ? this._liveFrameStripsByKind.get(attacker.kind) : null;');
patch('client/src/renderer/muzzle_feedback.js','    const mx = origin.x;',`    if(tankReview){
      const d=a=>((Math.round(((a??0)+Math.PI/2)/(Math.PI/4))%8)+8)%8,body=d(attacker.facing),weapon=d(attacker.weaponFacing??attacker.facing),ba=-Math.PI/2+body*Math.PI/4,wa=-Math.PI/2+weapon*Math.PI/4,off=tankReview.muzzleOffsets[weapon],coax=f.weaponKind===WEAPON_KIND.TANK_COAX?.55:1;
      origin=uprightWorldPoint(this,attacker,{x:attacker.x+off[0]*coax+.25*(Math.cos(ba)-Math.cos(wa))*11,y:attacker.y+off[1]*coax+.25*(Math.sin(ba)-Math.sin(wa))*Math.sin(55*Math.PI/180)*11});
    }
    const mx = origin.x;`);
patch('client/src/renderer/muzzle_feedback.js','const sx = experimental ? mx : f.shotOrigin[0], sy = experimental ? my : f.shotOrigin[1];','const sx = experimental || tankReview ? mx : f.shotOrigin[0], sy = experimental || tankReview ? my : f.shotOrigin[1];');
patch('client/src/renderer/muzzle_feedback.js','const rigOwnsTankCannonFlash = attacker.kind === KIND.TANK &&','const rigOwnsTankCannonFlash = !tankReview && attacker.kind === KIND.TANK &&');
fs.writeFileSync(root+'/review/source-backups.json',JSON.stringify(backups));for(const[f,s]of Object.entries(changed))fs.writeFileSync(f,s);fs.writeFileSync('client/src/renderer/rigs/tank_eight_preview.js','// LOCAL UNAPPROVED TANK EIGHT REVIEW ONLY\nexport const TANK_EIGHT_REVIEW='+JSON.stringify(spec)+';\n');console.log('Installed temporary tank eight-direction review');
