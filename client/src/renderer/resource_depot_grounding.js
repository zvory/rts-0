import { RESOURCE_DEPOT_SHADOW_PARTS } from './rigs/resource_depot_shadow_geometry.js';
import { RESOURCE_DEPOT_MODEL_SCALE } from './rigs/resource_depot_visual_scale.js';
import { drawResourceDepotShadow } from './resource_depot_shadow.js';
import { drawResourceDepotDirtYard } from './resource_depot_dirt_yard.js';
import { gfxEllipse, gfxFill, gfxNoFill, gfxStroke } from './native_graphics.js';

// Support contacts share the registered building model and its approved visual scale.
function supportPatches(parts) {
  return parts.flatMap(part => {
    const [x,y] = part.center, [w,h] = part.size;
    if (part.id === 'warehouse') return [-1,1].flatMap(sx => [-1,1].map(sy => ({
      x: x+sx*w*.45, y: y+sy*h*.45, rx: 3.5, ry: 2.6,
    })));
    if (part.id.startsWith('silo-')) return [{x,y,rx:w*.53,ry:h*.53}];
    if (part.id.startsWith('crane-post')) return [{x,y,rx:4.6,ry:3.6}];
    if (part.id.startsWith('pump-housing')) return [{x,y,rx:w*.5,ry:h*.5}];
    if (part.id.startsWith('steel-')) return [-.32,.32].map(t => ({x,y:y+h*t,rx:w*.55,ry:1.4}));
    if (part.id.startsWith('supply-crate') && part.center[2]<12) return [{x,y,rx:w*.48,ry:h*.48}];
    return [];
  });
}
export const DEPOT_SUPPORT_PATCHES = supportPatches(RESOURCE_DEPOT_SHADOW_PARTS).map(patch =>
  Object.fromEntries(Object.entries(patch).map(([key, value]) => [key, value * RESOURCE_DEPOT_MODEL_SCALE])));

export function drawResourceDepotGrounding(renderer, entity, alpha=1) {
  const sun=renderer._map?.sun;
  const cast=renderer._castShadowsEnabled!==false;
  const key=`depot-native-supports-v1|${RESOURCE_DEPOT_MODEL_SCALE}|${entity.x}|${entity.y}|${alpha}|${cast}|${sun?.azimuthDegrees}|${sun?.elevationDegrees}`;
  drawResourceDepotDirtYard(renderer,entity,alpha);
  if(cast)drawResourceDepotShadow(renderer,entity);
  const g=renderer._staticSlot('buildingShadows',entity.id,key);
  g.position.set(0,0);
  if(g.rtsStaticRedraw===false)return;
  gfxStroke(g,0);
  for(const p of DEPOT_SUPPORT_PATCHES) {
    for(const [scale,opacity]of [[1.32,.05],[1.12,.08],[.93,.15]]) {
      gfxFill(g,0x272822,opacity*alpha);
      gfxEllipse(g,entity.x+p.x,entity.y+p.y,p.rx*scale,p.ry*scale);
    }
  }
  gfxNoFill(g);
  g.rtsStaticRenderKey=key;
}
