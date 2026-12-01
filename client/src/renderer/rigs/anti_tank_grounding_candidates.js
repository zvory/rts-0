import {STRIP} from './anti_tank_layered_candidate_metadata.js';
import {GROUNDING_GEOMETRY} from './anti_tank_grounding_geometry.js';
import {scaleAntiTankStrip} from './anti_tank_visual_scale.js';

const isTrail=part=>part.id==='left-beam'||part.id==='right-beam';
const clone=part=>({...part,center:[...part.center],size:[...part.size]});
const lowered=(part,factor)=>({...clone(part),center:[part.center[0],part.center[1],part.center[2]*factor],size:[part.size[0],part.size[1],part.size[2]*factor]});
const variants=[
 ['low-all','1 · Lower all casters','All projected shadow heights reduced to 35 percent; artwork unchanged.',(parts)=>parts.map(p=>lowered(p,.35)),false],
 ['flat-trails','2 · Ground-level trails','Only trail casters become thin ground-level slabs; upper gun shadows retain their original height.',parts=>parts.map(p=>isTrail(p)?{...clone(p),center:[p.center[0],p.center[1],.02*14],size:[p.size[0],p.size[1],.04*14]}:clone(p)),false],
 ['sloped-trails','3 · Sloped trails and spades','Trail proxies slope from their real hinge down to grounded end spades.',(parts,geometry)=>[...parts.filter(p=>!isTrail(p)).map(clone),...geometry.slopedTrails.map(clone),...geometry.spades.map(clone)],true],
 ['foot-contacts','4 · Raster-aligned foot contacts','Retain upper gun/wheel shadows, omit trail cast shadows and align small contact pads to visible spade interiors.',parts=>parts.filter(p=>!isTrail(p)).map(clone),'raster'],
 ['contact-only','5 · Contact shadows only','Small wheel and raster-aligned foot contacts only; no directional cast shadow from this gun.',()=>[],'raster'],
];

export const AT_GROUNDING_CANDIDATES=Object.freeze(variants.map(([id,label,description,volumes,feet])=>({
 id:'at-grounding-'+id,label,description,
 strip:scaleAntiTankStrip({...STRIP,groundingCandidate:id,
  shadowVolumesByFrame:STRIP.shadowVolumesByFrame.map((parts,frame)=>volumes(parts,GROUNDING_GEOMETRY[frame])),
  ...(feet?{groundContactPointsByFrame:GROUNDING_GEOMETRY.map(g=>[...STRIP.groundContactPoints,...(feet==='raster'?g.rasterFeet:g.feet)])}:{}),
 }),
})));
