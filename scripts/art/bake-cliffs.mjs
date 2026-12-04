// Lossless offline cache of the shipped 4x cliff rasterizer. No browser or reduced detail.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { DEFAULT_MAP_SUN } from '../../client/src/config.js';
import { bakeCliffContour } from '../../client/src/renderer/cliff_contour.js';
import { cliffBakeSignature, CLIFF_BAKE_VERSION } from '../../client/src/renderer/cliff_bake_cache.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const output = path.join(root, 'client/assets/cliff-bakes');
const sourceFiles = ['cliff_contour.js','cliff_rock_material.js','cliff_variant.js','unified_gpu_shadows.js','shared.js','vendor/fast_noise_lite/FastNoiseLite.js'];
const sourceHash = createHash('sha256');
for (const file of sourceFiles) {
  let source = fs.readFileSync(path.join(root,'client/src/renderer',file),'utf8');
  // Renderer/cache attachment changes do not alter baked bytes.
  if (file === 'cliff_contour.js') source = source.slice(0,source.indexOf('export function rebuildCliffContourCandidate'))
    + source.slice(source.indexOf('export function bakeCliffContour'));
  sourceHash.update(source);
}
const sourceDigest = sourceHash.digest('hex');
const cliffBakeKey = map => createHash('sha256').update(cliffBakeSignature(map)).digest('hex');
const maps = [];
for (const file of fs.readdirSync(path.join(root, 'server/assets/maps')).sort()) {
  const authored = JSON.parse(fs.readFileSync(path.join(root, 'server/assets/maps',file)));
  const map = { ...authored, tileSize:32, sun:authored.sun || DEFAULT_MAP_SUN, terrain: authored.terrain.flatMap(row => Array.from(row, code => code === '#' ? 1 : 0)) };
  if (map.terrain.includes(1)) maps.push({file, map, key:await cliffBakeKey(map)});
}
const check = process.argv.includes('--check');
const selected = process.argv.find(arg => arg.startsWith('--map='))?.slice(6);
if (!check) fs.mkdirSync(output,{recursive:true});
for (const { file, map, key } of maps) {
  if (selected && selected !== file) continue;
  const dir = path.join(output,key), manifestPath=path.join(dir,'manifest.json');
  if (check) {
    const manifest=JSON.parse(fs.readFileSync(manifestPath));
    if (manifest.sourceDigest !== sourceDigest || manifest.signature !== cliffBakeSignature(map)) throw new Error(`${file}: stale cliff bake; run node scripts/art/bake-cliffs.mjs`);
    for (const record of [{file:'height.deflate'},...manifest.chunks]) {
      const bytes=fs.readFileSync(path.join(dir,record.file));
      if (manifest.sha256[record.file] !== createHash('sha256').update(bytes).digest('hex')) throw new Error(`${file}: corrupt ${record.file}`);
    }
    console.log(`${file}: cache verified`);continue;
  }
  fs.mkdirSync(dir,{recursive:true});
  const started=performance.now(),chunks=[],sha256={};
  const write=(file,bytes)=>{const compressed=deflateSync(bytes,{level:9});fs.writeFileSync(path.join(dir,file),compressed);sha256[file]=createHash('sha256').update(compressed).digest('hex');};
  const bake=bakeCliffContour(map, chunk=>{
    const {rgba,...record}=chunk, file=`chunk-${chunks.length}.deflate`;
    write(file,rgba);chunks.push({...record,file});
    console.log(`${map.name}: chunk ${chunks.length} (${((performance.now()-started)/1000).toFixed(1)}s)`);
  });
  write('height.deflate',new Uint8Array(bake.field.data.buffer));
  const {data,...field}=bake.field;
  fs.writeFileSync(manifestPath,JSON.stringify({signature:cliffBakeSignature(map),sourceDigest,field,chunks,scale:bake.scale,evidence:bake.evidence,sha256}));
  console.log(`${file}: baked in ${((performance.now()-started)/1000).toFixed(1)}s`);
}
const index={version:CLIFF_BAKE_VERSION,maps:Object.fromEntries(maps.map(({key,file,map})=>[key,{file,signature:cliffBakeSignature(map)}]))};
if(check) {
  const actual=JSON.parse(fs.readFileSync(path.join(output,'index.json')));
  if(JSON.stringify(actual)!==JSON.stringify(index))throw new Error('Cliff bake index is stale.');
} else if(!selected || process.argv.includes('--index'))fs.writeFileSync(path.join(output,'index.json'),JSON.stringify(index));
