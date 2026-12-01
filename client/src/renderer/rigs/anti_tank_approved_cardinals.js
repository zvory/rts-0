import {STRIP as SOURCE_STRIP} from './anti_tank_cardinal_candidate_metadata.js';
import {scaleAntiTankStrip} from './anti_tank_visual_scale.js';

// User accepted N/E/S/W appearance, then requested 25 percent smaller sprites.
export const STRIP = scaleAntiTankStrip(SOURCE_STRIP);
