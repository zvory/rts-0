import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {generatedForestDoodads,forestOwnedDoodadIds} from '../../client/src/map_authoring/forests.js';

const sha = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const rows=JSON.parse(fs.readFileSync(new URL('../fixtures/forest-map-bakes.json',import.meta.url)));
for(const row of rows){
  const map=JSON.parse(fs.readFileSync(new URL(`../../server/assets/maps/${row.map}`,import.meta.url)));
  const {doodads,...gameplay}=map;
  assert.equal(sha(gameplay),row.gameplayHash,`${row.map}: forest rebake preserves every gameplay field`);
  const owned=forestOwnedDoodadIds(doodads,map);
  const manual=doodads.filter(d=>!owned.has(d.id));
  assert.equal(sha(manual),row.manualHash,`${row.map}: independent doodads survive without stale legacy trees`);
  const expected=generatedForestDoodads(map.forestSpans,map,{max:4096-manual.length});
  assert.equal(expected.length,row.trees);
  assert.deepEqual(doodads.filter(d=>owned.has(d.id)),expected,`${row.map}: saved forest matches current canopy geometry`);
  assert.equal(new Set(doodads.map(d=>d.id)).size,doodads.length,`${row.map}: no duplicated legacy/generated ids`);
}
console.log('✅ forest map bakes: seven maps match current canopies with gameplay and manual doodads preserved');
