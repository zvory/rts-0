import {AT_GROUNDING_CANDIDATES} from './anti_tank_grounding_candidates.js';

// Exact NE/SW grounding selected by the user in the playable Lab on 2026-11-30.
// Preserve the original strip and other comparison variants for reproducible review.
export const STRIP=AT_GROUNDING_CANDIDATES.find(candidate=>candidate.id==='at-grounding-sloped-trails').strip;
