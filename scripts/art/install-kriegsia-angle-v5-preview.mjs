import fs from 'node:fs';
const root = 'client/assets/rigs/kriegsia-55-ne-sw-candidates-v5';
const backupFile = root + '/review/source-backups.json';
const previewFile = 'client/src/renderer/rigs/kriegsia_angle_preview.js';
if (fs.existsSync(backupFile) || fs.existsSync(previewFile)) {
  throw Error('Preview or recovery backup already exists. Restore the saved sources and remove the preview module and backup before installing again.');
}
const spec = JSON.parse(fs.readFileSync(root + '/review/strips.json'));
const backups = {}, patched = {};
function patch(file, from, to) {
  if (!(file in backups)) patched[file] = backups[file] = fs.readFileSync(file, 'utf8');
  const source = patched[file];
  if (!source.includes(from) || source.indexOf(from) !== source.lastIndexOf(from)) {
    throw Error('Expected one patch point in ' + file);
  }
  patched[file] = source.replace(from, to);
}
patch('client/src/experimental_graphics_settings.js','export function readExperimentalGraphicsEnabled(storage = undefined) {','export function readExperimentalGraphicsEnabled(storage = undefined) {\n return true;');
patch('client/src/renderer/index.js','import { presentBattlefield }','import { ANGLE_REVIEW_STRIPS } from "./rigs/kriegsia_angle_preview.js";\nimport { presentBattlefield }');
patch('client/src/renderer/index.js','this._liveFrameStripsByKind = createLiveFrameStrips();','this._liveFrameStripsByKind = new Map([...createLiveFrameStrips(),...Object.entries(ANGLE_REVIEW_STRIPS)]);');
patch('client/src/renderer/index.js','regularEntities, feedbackView.liveMortarShells(),','regularEntities.filter(e=>!this._liveFrameStripsByKind.get(e.kind)?.previewReview), feedbackView.liveMortarShells(),');
patch('client/src/renderer/units.js','const frameStripKey = liveFrameStripKeyForEntity(e);','const frameStripKey = this._liveFrameStripsByKind.has(e.kind) ? e.kind : liveFrameStripKeyForEntity(e);');
patch('client/src/renderer/units.js','this._experimentalRiflemanFrameStrip?.(e,experimentalContext)','null');
patch('client/src/renderer/rigs/frame_strip_runtime.js','  const idleFrame = validFrame(strip, strip?.idleFrame ?? 0);','  if(strip.previewReview) return reviewHeading(entity);\n  const idleFrame = validFrame(strip, strip?.idleFrame ?? 0);');
patch('client/src/renderer/rigs/frame_strip_runtime.js','export function frameStripSpriteOffset(strip, frameIndex, renderContext = {}) {','export function frameStripSpriteOffset(strip, frameIndex, renderContext = {}) {\n if(strip.previewReview){const p=strip.previewReview.texturePivots[frameIndex];return{x:(strip.frameWidth*strip.anchorX-p[0])*strip.worldScale,y:(strip.frameHeight*strip.anchorY-p[1])*strip.worldScale};}');
patch('client/src/renderer/rigs/frame_strip_runtime.js','  updateUprightUnitSprite(renderer, instance);','  updateUprightUnitSprite(renderer, instance);\n  updateReviewComponents(renderer,instance,entity);');
patch('client/src/renderer/rigs/frame_strip_runtime.js','    updateItemRadiance(this, entity, renderContext.now || 0);',`    if(this.strip.previewReview&&!this.silhouetteShadow&&!this.reviewGuide){
      const cross=entity.y>2300&&this.strip.previewReview.independentParts.length>0,heading=frameIndex===0?-Math.PI/4:3*Math.PI/4,guide=this._pixiFactory.createGraphics();
      const arrow=(angle,color,width)=>{const fx=Math.cos(angle),fy=Math.sin(angle);guide.moveTo(-70*fx,-70*fy).lineTo(82*fx,82*fy).stroke({color,width,alpha:.95});guide.moveTo(74*fx-5*fy,74*fy+5*fx).lineTo(82*fx,82*fy).lineTo(74*fx+5*fy,74*fy-5*fx).stroke({color,width:width+0.7,alpha:1});};
      arrow(heading,0xffee99,1);if(cross)arrow(heading+Math.PI,0x55ffff,1.7);guide.circle(0,0,2).fill({color:0xffee99});this.container.addChildAt(guide,0);this.reviewGuide=guide;
      const label=new PIXI.Text({text:this.strip.unit.replaceAll('_',' ').toUpperCase()+' '+(frameIndex===0?'NE':'SW')+(cross?' / WEAPON '+(frameIndex===0?'SW':'NE'):''),style:{fontFamily:'monospace',fontSize:12,fill:0xffffff,stroke:{color:0x000000,width:2}}});label.anchor.set(.5,0);label.position.set(0,90);this.container.addChild(label);
    }
    updateItemRadiance(this, entity, renderContext.now || 0);`);
patched['client/src/renderer/rigs/frame_strip_runtime.js'] += `
function reviewHeading(entity){return entity.x<2048?0:1;}
function updateReviewComponents(renderer,instance,entity){
 const spec=instance.strip.previewReview;if(!spec||instance.silhouetteShadow)return;
 const bodyHeading=reviewHeading(entity),bodyAngle=bodyHeading===0?-Math.PI/4:3*Math.PI/4;
 instance.reviewComponents ||= [];
 for(let part=1;part<spec.parts.length;part++){
  const independent=spec.independentParts.includes(spec.parts[part]),cross=independent&&entity.y>2300,heading=cross?1-bodyHeading:bodyHeading,angle=heading===0?-Math.PI/4:3*Math.PI/4,frame=part*2+heading;
  let child=instance.reviewComponents[part];if(!child){const sprite=instance._pixiFactory.createSprite(instance.frameTextures[frame]);sprite.anchor.set(instance.strip.anchorX,instance.strip.anchorY);instance.container.addChild(sprite);child={container:instance.container,sprite,strip:instance.strip,silhouetteShadow:false};instance.reviewComponents[part]=child;}
  child.sprite.texture=instance.frameTextures[frame];child.sprite.scale.set(instance.strip.worldScale);const offset=frameStripSpriteOffset(instance.strip,frame);
  if(cross){const [f,r]=spec.rotationPivot,ppu=spec.worldPerMetre,elevation=55*Math.PI/180;offset.x+=((f*Math.cos(bodyAngle)-r*Math.sin(bodyAngle))-(f*Math.cos(angle)-r*Math.sin(angle)))*ppu;offset.y+=((f*Math.sin(bodyAngle)+r*Math.cos(bodyAngle))-(f*Math.sin(angle)+r*Math.cos(angle)))*Math.sin(elevation)*ppu;}
  child.sprite.position.set(offset.x,offset.y);child.sprite.tint=instance.sprite.tint;child.sprite.visible=true;updateUprightUnitSprite(renderer,child);
 }
}
`;
// Finish every patch in memory and persist recovery data before touching renderer sources.
fs.writeFileSync(backupFile, JSON.stringify(backups), { flag: 'wx' });
let previewCreated = false;
try {
  fs.writeFileSync(previewFile, '// LOCAL CANDIDATE REVIEW ONLY.\nexport const ANGLE_REVIEW_STRIPS=' + JSON.stringify(spec) + ';\n', { flag: 'wx' });
  previewCreated = true;
  for (const [file, source] of Object.entries(patched)) fs.writeFileSync(file, source);
} catch (error) {
  for (const [file, source] of Object.entries(backups)) fs.writeFileSync(file, source);
  if (previewCreated) fs.unlinkSync(previewFile);
  fs.unlinkSync(backupFile);
  throw error;
}
console.log('Installed local independent-component preview; recovery sources: ' + backupFile);
