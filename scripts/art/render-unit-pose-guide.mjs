#!/usr/bin/env node
// Geometry references only. Image generation and user visual approval remain separate steps.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {PNG} from 'pngjs';
import {HEADINGS,DEFAULT_ELEVATION_ABOVE_GROUND,headingRadians,renderGuide,validateModel} from './unit-pose-guide/geometry.mjs';
import {GUIDE_PRESETS,guidePreset} from './unit-pose-guide/models.mjs';
import {PROJECTED_UNIT_SHADOW_MODEL_CANDIDATES} from '../../client/src/renderer/projected_unit_shadow_model_candidates.js';
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const json=value=>Buffer.from(JSON.stringify(value,null,2)+'\n');
export function parseArgs(args){
 const options={heading:'ne',elevationAboveGround:DEFAULT_ELEVATION_ABOVE_GROUND,size:1024,padding:16,check:false};
 const flags=new Map([['--heading','heading'],['--preset','preset'],['--model','model'],['--proxy-kind','proxyKind'],['--proxy-candidate','proxyCandidate'],['--out','out'],['--elevation-above-ground','elevationAboveGround'],['--pixels-per-unit','pixelsPerUnit'],['--size','size'],['--padding','padding']]);
 const numeric=new Set(['elevationAboveGround','pixelsPerUnit','size','padding']);
 for(let i=0;i<args.length;i++){
  const flag=args[i];if(flag==='--check'){options.check=true;continue;}if(flag==='--help'||flag==='-h'){options.help=true;continue;}
  const key=flags.get(flag);if(!key)throw Error('Unknown option: '+flag);
  if(i+1>=args.length||args[i+1].startsWith('--'))throw Error('Missing value for '+flag);
  const value=args[++i];options[key]=numeric.has(key)?Number(value):value;
  if(numeric.has(key)&&!Number.isFinite(options[key]))throw Error('Invalid number for '+flag);
 }
 if([options.preset,options.model,options.proxyKind].filter(Boolean).length>1)throw Error('Choose one of --preset, --model or --proxy-kind');
 if(options.proxyCandidate&&!options.proxyKind)throw Error('--proxy-candidate requires --proxy-kind');
 options.preset=options.preset||(!options.model&&!options.proxyKind?'mg-prone':null);
 if(options.preset&&!GUIDE_PRESETS.includes(options.preset))throw Error('Unknown preset: '+options.preset);
 options.headings=options.heading==='all'?[...HEADINGS]:options.heading.split(',');
 if(!options.headings.length||new Set(options.headings).size!==options.headings.length)throw Error('Headings must be unique');
 options.headings.forEach(headingRadians);
 options.out=options.out||'target/unit-pose-guides';
 return options;
}
export function loadGuideModel(options){
 if(options.model){const bytes=fs.readFileSync(options.model);return {model:validateModel(JSON.parse(bytes)),source:{kind:'json-model',path:options.model,sha256:hash(bytes)}};}
 if(options.proxyKind){
  const entry=PROJECTED_UNIT_SHADOW_MODEL_CANDIDATES.find(m=>m.kind===options.proxyKind);
  if(!entry)throw Error('Unknown proxy kind: '+options.proxyKind);
  const candidate=options.proxyCandidate?entry.candidates.find(c=>c.id===options.proxyCandidate):entry.candidates[0];
  if(!candidate)throw Error('Unknown proxy candidate: '+options.proxyCandidate);
  const colors=[[145,150,155],[180,150,105],[105,115,125],[175,175,165]];
  const model={schemaVersion:1,name:candidate.id,description:'Existing coarse in-game shadow proxy; geometry/camera reference only, not detailed character art',units:'world-pixels',anchor:[0,0,0],pixelsPerUnit:8,primitives:candidate.parts.map((part,i)=>({shape:'box',id:part.id,center:[...part.center],size:[...part.size],yaw:part.yaw,pitch:part.pitch,color:colors[i%colors.length]}))};
  return {model:validateModel(model),source:{kind:'existing-shadow-proxy',unit:entry.kind,candidate:candidate.id}};
 }
 return {model:guidePreset(options.preset),source:{kind:'preset',preset:options.preset}};
}
function promptFor(heading,camera){
 return `Reference 1 is the AUTHORITATIVE 3D POSE AND CAMERA GUIDE for this sprite candidate.\nUse orthographic camera elevation ${camera.elevationAboveGroundDegrees} degrees ABOVE HORIZONTAL GROUND, equivalent to ${camera.tiltFromVerticalDegrees} degrees from vertical/top-down; zero camera roll and fixed azimuth.\nThe character faces ${heading.toUpperCase()} on the ground plane. Follow the guide's anatomy placement, foreshortening, body/weapon axes, limb depth ordering and equipment contacts. Rotate the character between headings, never the camera.\nReference 2 is CHARACTER DESIGN, MATERIAL AND STYLE ONLY. It must not override the guide's camera or pose, even if it was generated at an older angle.\nReplace the coarse geometry with the specified character design; do not copy the mannequin's low-detail mesh appearance. Preserve anatomical handedness and the requested loadout.\nGenerate designated team materials in shaded magenta on genuinely transparent alpha; preserve natural fixed materials and skin. Do not bake ground, shadows, guides, labels or independent effects into body art.\nThis is a fresh candidate for USER VISUAL REVIEW. Projection math, technical checks and guide rendering are not visual approval. Save the actual augmented prompt, image inputs and raw output with the candidate.\n`;
}
export function buildGuideFiles(options){
 const {model,source}=loadGuideModel(options),pixelsPerUnit=options.pixelsPerUnit??model.pixelsPerUnit??260;
 const camera={projection:'orthographic',elevationAboveGroundDegrees:options.elevationAboveGround,tiltFromVerticalDegrees:90-options.elevationAboveGround,azimuthDegrees:0,rollDegrees:0};
 const modelBytes=json(model),files=new Map([['model.json',modelBytes]]),views=[];
 for(const heading of options.headings){
  const rendered=renderGuide(model,{heading,elevationAboveGround:camera.elevationAboveGroundDegrees,pixelsPerUnit,size:options.size,padding:options.padding});
  const pngName=`guide-${heading}.png`,png=PNG.sync.write(rendered.png);files.set(pngName,png);files.set(`guide-${heading}.prompt.txt`,Buffer.from(promptFor(heading,camera)));
  views.push({heading,headingIndex:HEADINGS.indexOf(heading),facingRadians:headingRadians(heading),image:pngName,sha256:hash(png),bounds:rendered.bounds,coveredPixels:rendered.pixels,triangleCount:rendered.triangleCount,projectedForward:rendered.projectedForward,projectedForwardAngleDegrees:rendered.projectedForwardAngleDegrees});
 }
 const generatorFiles=['./render-unit-pose-guide.mjs','./unit-pose-guide/geometry.mjs','./unit-pose-guide/models.mjs'];
 const generatorSha256=hash(Buffer.concat(generatorFiles.map(file=>fs.readFileSync(new URL(file,import.meta.url)))));
 const manifest={schemaVersion:1,purpose:'Geometric references for image generation; not final sprites or visual approval',generator:'scripts/art/render-unit-pose-guide.mjs',generatorSha256,modelSource:source,modelFile:'model.json',modelSha256:hash(modelBytes),camera,canvas:{width:options.size,height:options.size,padding:options.padding,origin:[options.size/2,options.size*470/1024]},pixelsPerUnit,anchor:model.anchor??[0,0,0],coordinateConvention:'+x unit-forward, +y anatomical right, +z up; heading rotates model about z; camera remains fixed',headingOrder:[...HEADINGS],firstFacingRadians:Math.PI/2,headingStepRadians:Math.PI/8,scalePolicy:'Same pixels-per-unit for every view; no per-heading bounding-box fit',views};
 files.set('manifest.json',json(manifest));
 return {files,manifest};
}
export function run(args){
 const options=parseArgs(args);
 if(options.help){console.log(`Render geometric pose/camera guides; never final sprite art.\n\nnode scripts/art/render-unit-pose-guide.mjs [options]\n\n--preset NAME                  Built-in posed mannequin (default mg-prone)\n--model FILE.json              Reuse/edit an exported primitive or triangle model\n--proxy-kind KIND              Reuse existing coarse unit-shadow geometry\n--proxy-candidate ID           Choose an existing proxy variant\n--heading ne|all|south,ne       Same 16-heading contract as experimental infantry\n--elevation-above-ground DEG   Default ${DEFAULT_ELEVATION_ABOVE_GROUND}, derived from game camera (not tilt)\n--pixels-per-unit N            One uniform family scale; default from model\n--size N                      Square PNG size, 64..2048 (default 1024)\n--padding N                   Fail if geometry enters this margin (default 16)\n--out DIR                     Output PNGs, editable model, prompts and manifest\n--check                       Verify exact existing outputs without writing\n\nPresets: ${GUIDE_PRESETS.join(", ")}\nGuide is primary pose/camera reference; existing sprite is secondary style reference.\nOnly user visual approval can authorize sprite acceptance, expansion or live use.`);return;}
 const {files,manifest}=buildGuideFiles(options);
 if(!options.check)fs.mkdirSync(options.out,{recursive:true});
 for(const [name,bytes]of files){const file=path.join(options.out,name);if(options.check){if(!fs.existsSync(file)||!fs.readFileSync(file).equals(bytes))throw Error('Missing or stale guide output: '+file);}else fs.writeFileSync(file,bytes);}
 console.log(JSON.stringify({output:path.resolve(options.out),views:manifest.views.length,camera:manifest.camera,pixelsPerUnit:manifest.pixelsPerUnit,deterministic:options.check}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){try{run(process.argv.slice(2));}catch(error){console.error('pose-guide: '+error.message);process.exitCode=1;}}
