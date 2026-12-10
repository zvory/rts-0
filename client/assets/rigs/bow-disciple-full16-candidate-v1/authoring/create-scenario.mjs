import fs from'node:fs';import path from'node:path';import{fileURLToPath}from'node:url';const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../../../..'),dir=root+'/server/assets/lab-scenarios',s=JSON.parse(fs.readFileSync(dir+'/panzerfaust-sixteen-candidates.json')),p=JSON.parse(s.checkpointPayload),template=p.entities.entities.find(e=>e.kind==='Rifleman'),worker=p.entities.entities.find(e=>e.kind==='Worker');
// The inherited geometry is immutable for this reviewed fixture. This binding was
// checked by the engine's canonical Map::materialized_hash during checkpoint restore.
// If its source changes, rebuild/re-export the scenario instead of guessing a hash.
if (s.map.materializedHash !== 'f6ac58893c1d5acd') throw Error('Practice source map changed; refresh the engine-validated lighting binding');
s.map.data.sun = JSON.parse(fs.readFileSync(root+'/server/assets/maps/classic.json')).sun;
const sun=s.map.data.sun;
if(sun?.azimuthDegrees!==315||sun?.elevationDegrees!==35||sun?.warmth!==25)throw Error('Classic sunlight changed; refresh the engine-validated lighting binding');
s.map.materializedHash = '5cc13195ec5f759a';
s.map.contentHash = 'bow-review-sun-' + s.map.materializedHash;
p.mapBinding.materializedMapHash = s.map.materializedHash;
p.mapBinding.contentHash = s.map.contentHash;
const check = process.argv.includes('--check');
function output(file, value) {
 const text = JSON.stringify(value,null,2)+'\n';
 if(check){if(fs.readFileSync(file,'utf8')!==text)throw Error('Stale practice output: '+file);}
 else fs.writeFileSync(file,text);
}
const entities=[];function add(kind,owner,x,y,facing=0){const e=structuredClone(kind==='Worker'?worker:template);e.id=entities.length+1;e.kind=kind;e.owner=owner;e.pos_x=Math.round(x*4096);e.pos_y=Math.round(y*4096);e.hp=e.max_hp=kind==='Worker'?40:45;e.movement.facing=facing;e.movement.order='Idle';e.movement.path=[];e.movement.queued_orders=[];e.combat.target_id=null;e.combat.weapon_facing=e.combat.desired_weapon_facing=facing;e.combat.weapon_cooldowns={};e.combat.autocast_enabled=owner===1;e.combat.panzerfaust=null;e.invulnerable=true;entities.push(e);}
for(let d=0;d<16;d++)add('BowNovice',1,1560+(d%8)*90,1640+Math.floor(d/8)*120,-Math.PI/2+d*Math.PI/8);
add('Warrior',1,1850,1900);add('Warrior',1,1940,1900);
for(const x of [1700,1900,2100])add('Worker',2,x,1450);
for(const [x,y]of [[1450,1700],[1450,1900],[2330,1700],[2330,1900]])add('Worker',2,x,y);
for(const [owner,x]of [[1,1300],[2,2500]]){const e=structuredClone(p.entities.entities.find(e=>e.kind==='ResourceDepot'));e.id=entities.length+1;e.owner=owner;e.pos_x=x*4096;e.pos_y=2200*4096;e.production.queue=[];entities.push(e);}
p.resourceMemory={nodes:{}};p.buildingMemory={entries:[],cleared:[]};p.antiTankGunMemory={entries:[]};p.startingLoadouts[0].factionId='cultivators';p.startingLoadouts[0].loadoutId='cultivators.standard';p.entities={nextId:entities.length+1,entities};p.pendingCommands=[];p.commandLog=[];p.commandLogMetadata.firstTick=null;p.commandLogMetadata.lastTick=null;p.activeConstructionSites=[];p.tick=2337;p.groundDecals.currentTick=2337;p.groundDecals.tankTrails=[[],[]];p.players.forEach(v=>{v.factionId=v.id===1?'cultivators':'kriegsia';v.supplyUsed=v.id===1?36:7;v.supplyCap=300;v.autoBuild.paused=true;});p.labGodModePlayers=[1,2];s.checkpointPayload=JSON.stringify(p);s.name='Bow sixteen-direction candidate practice';s.metadata={exportedTick:2337,lab:{godModePlayers:[1,2],vision:{mode:'all'}},sourceEntityIdMap:[]};output(dir+'/bow-full16-candidate.json',s);const manifest=JSON.parse(fs.readFileSync(dir+'/manifest.json'));const row={id:'bow-full16-candidate',title:'Bow sixteen-direction candidate practice',description:'Approved painted idle, four running phases, draw and release in all sixteen headings with model-derived shadows under Classic sunlight. Owned Bow Novices, Sword Disciple scale references and invulnerable practice targets.',map:s.map.name,playerCount:2,filename:'bow-full16-candidate.json'};const index=manifest.scenarios.findIndex(x=>x.id===row.id);if(index<0)manifest.scenarios.push(row);else manifest.scenarios[index]=row;output(dir+'/manifest.json',manifest);console.log((check?'Checked':'Wrote')+' populated sunlit practice: '+entities.length+' units');
