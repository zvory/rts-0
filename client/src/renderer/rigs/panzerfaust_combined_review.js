import {STRIP as CARDINAL} from './panzerfaust_cardinal_animation_metadata.js';
import {STRIP as PREVIOUS_DIAGONAL} from './panzerfaust_rifleman_motion_metadata.js';
import {STRIP as DIAGONAL} from './panzerfaust_diagonal_action_metadata.js';
const pages=(diagonal,family)=>Object.freeze([
 Object.freeze({...CARDINAL,panzerfaustHeadingIndices:[0,4,8,12],panzerfaustFamilyId:family}),
 Object.freeze({...diagonal,panzerfaustFamilyId:family}),
]);
export const PANZERFAUST_PREVIOUS_PAGES=pages(PREVIOUS_DIAGONAL,'panzerfaust-combined-review');
export const PANZERFAUST_COMBINED_PAGES=pages(DIAGONAL,'panzerfaust-cumulative-candidates');
