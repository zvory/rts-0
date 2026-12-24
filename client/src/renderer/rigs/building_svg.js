// Building SVG rigs for structures without a 3D model.
//
// Authored at world-pixel scale (tileSize=32), centered at origin.
// Footprints: 4×4 = 128×128 px, 3×3 = 96×96 px, 2×2 = 64×64 px, 3×2 = 96×64 px.
//
// No animation attributes — buildings are static.
// data-rts-tint="team" applies the player color at runtime.
// Unit geometry is borrowed and scaled where it reinforces the building's role.

// ---------------------------------------------------------------------------
// Resource Depot — 4×4 (128×128)
// Grand command seat. Trapezoidal hall widening toward the base, flanking
// wings, central tower spire, and gold command medallions (borrowed from the
// Command Car badge motif).
// ---------------------------------------------------------------------------

export const RESOURCE_DEPOT_BUILDING_SVG = `<svg viewBox="-64 -64 128 128" data-rts-rig-kind="resource_depot" data-rts-rig-version="1" data-rts-origin="center">
  <g transform="scale(1.3333333333333333)">
  <rect id="part.base" x="-48" y="-48" width="96" height="96" fill="#2b2a23" stroke="#1a1712" stroke-width="2" />
  <polygon id="part.hall" points="-30,-40 30,-40 38,38 -38,38" fill="#6d89b8" fill-opacity="0.88" data-rts-tint="team" />
  <rect id="part.wing.left" x="-48" y="-22" width="20" height="52" fill="#6d89b8" fill-opacity="0.78" data-rts-tint="team-light-soft" />
  <rect id="part.wing.right" x="28" y="-22" width="20" height="52" fill="#6d89b8" fill-opacity="0.78" data-rts-tint="team-light-soft" />
  <rect id="part.tower" x="-9" y="-48" width="18" height="26" fill="#7b96c4" fill-opacity="0.95" data-rts-tint="team-light-strong" />
  <rect id="part.tower.cap" x="-7" y="-48" width="14" height="8" fill="#1a1712" fill-opacity="0.72" />
  <rect id="part.stripe" x="-30" y="-3" width="60" height="5" fill="#1a1712" fill-opacity="0.3" />
  <rect id="part.entrance" x="-10" y="30" width="20" height="12" fill="#1a1712" fill-opacity="0.62" />
  <line id="part.flag" x1="0" y1="-48" x2="0" y2="-38" stroke="#d8d0b0" stroke-width="2" opacity="0.85" />
  <circle id="anchor.origin" cx="0" cy="0" r="1" fill="#000000" />
  <circle id="anchor.selection" cx="0" cy="0" r="1" fill="#000000" />
  <circle id="anchor.hp" cx="0" cy="-48" r="1" fill="#000000" />
  </g>
</svg>`;

// ---------------------------------------------------------------------------
// Zamok — 3×3 (96×96)
// Fortress. Four corner towers, thick outer walls, dark courtyard, south gate.
// ---------------------------------------------------------------------------

export const ZAMOK_BUILDING_SVG = `<svg viewBox="-48 -48 96 96" data-rts-rig-kind="zamok" data-rts-rig-version="1" data-rts-origin="center">
  <rect id="part.base" x="-48" y="-48" width="96" height="96" fill="#2b2a23" stroke="#1a1712" stroke-width="2" />
  <rect id="part.wall.top" x="-34" y="-46" width="68" height="14" fill="#6d89b8" fill-opacity="0.86" data-rts-tint="team" />
  <rect id="part.wall.bottom" x="-34" y="32" width="68" height="14" fill="#6d89b8" fill-opacity="0.86" data-rts-tint="team" />
  <rect id="part.wall.left" x="-46" y="-34" width="14" height="68" fill="#6d89b8" fill-opacity="0.86" data-rts-tint="team" />
  <rect id="part.wall.right" x="32" y="-34" width="14" height="68" fill="#6d89b8" fill-opacity="0.86" data-rts-tint="team" />
  <circle id="part.tower.tl" cx="-34" cy="-34" r="13" fill="#7b96c4" fill-opacity="0.9" data-rts-tint="team-light" />
  <circle id="part.tower.tr" cx="34" cy="-34" r="13" fill="#7b96c4" fill-opacity="0.9" data-rts-tint="team-light" />
  <circle id="part.tower.bl" cx="-34" cy="34" r="13" fill="#7b96c4" fill-opacity="0.9" data-rts-tint="team-light" />
  <circle id="part.tower.br" cx="34" cy="34" r="13" fill="#7b96c4" fill-opacity="0.9" data-rts-tint="team-light" />
  <rect id="part.yard" x="-24" y="-24" width="48" height="48" fill="#1a1712" fill-opacity="0.38" />
  <circle id="part.cap.tl" cx="-34" cy="-34" r="5" fill="#1a1712" fill-opacity="0.62" />
  <circle id="part.cap.tr" cx="34" cy="-34" r="5" fill="#1a1712" fill-opacity="0.62" />
  <circle id="part.cap.bl" cx="-34" cy="34" r="5" fill="#1a1712" fill-opacity="0.62" />
  <circle id="part.cap.br" cx="34" cy="34" r="5" fill="#1a1712" fill-opacity="0.62" />
  <rect id="part.gate" x="-8" y="32" width="16" height="16" fill="#1a1712" fill-opacity="0.58" />
  <circle id="anchor.origin" cx="0" cy="0" r="1" fill="#000000" />
  <circle id="anchor.selection" cx="0" cy="0" r="1" fill="#000000" />
  <circle id="anchor.hp" cx="0" cy="-48" r="1" fill="#000000" />
</svg>`;

// ---------------------------------------------------------------------------
// Supply Depot — 2×2 (64×64)
// Two parallel storage bays with loading-door cutouts.
// ---------------------------------------------------------------------------

export const DEPOT_BUILDING_SVG = `<svg viewBox="-32 -32 64 64" data-rts-rig-kind="depot" data-rts-rig-version="1" data-rts-origin="center">
  <rect id="part.base" x="-32" y="-32" width="64" height="64" fill="#2b2a23" stroke="#1a1712" stroke-width="2" />
  <rect id="part.bay.a" x="-28" y="-22" width="56" height="18" fill="#6d89b8" fill-opacity="0.85" data-rts-tint="team" />
  <rect id="part.bay.b" x="-28" y="4" width="56" height="18" fill="#6d89b8" fill-opacity="0.85" data-rts-tint="team" />
  <rect id="part.door.tl" x="-28" y="-22" width="10" height="18" fill="#1a1712" fill-opacity="0.55" />
  <rect id="part.door.tr" x="18" y="-22" width="10" height="18" fill="#1a1712" fill-opacity="0.55" />
  <rect id="part.door.bl" x="-28" y="4" width="10" height="18" fill="#1a1712" fill-opacity="0.55" />
  <rect id="part.door.br" x="18" y="4" width="10" height="18" fill="#1a1712" fill-opacity="0.55" />
  <rect id="part.divider" x="-28" y="-4" width="56" height="8" fill="#1a1712" fill-opacity="0.28" />
  <circle id="anchor.origin" cx="0" cy="0" r="1" fill="#000000" />
  <circle id="anchor.selection" cx="0" cy="0" r="1" fill="#000000" />
  <circle id="anchor.hp" cx="0" cy="-32" r="1" fill="#000000" />
</svg>`;

// Placeholder steel coils and wooden stakes; one tile, no team paint after completion.
export const BARBED_WIRE_BUILDING_SVG = `<svg viewBox="-16 -16 32 32" data-rts-rig-kind="barbed_wire" data-rts-rig-version="1" data-rts-origin="center">
  <rect id="part.post.left" x="-14" y="-12" width="3" height="24" fill="#64523c" stroke="#302b25" stroke-width="1" />
  <rect id="part.post.right" x="11" y="-12" width="3" height="24" fill="#64523c" stroke="#302b25" stroke-width="1" />
  <ellipse id="part.coil.left" cx="-8" cy="0" rx="7" ry="11" fill="none" stroke="#a8afb1" stroke-width="1.5" />
  <ellipse id="part.coil.middle" cx="0" cy="0" rx="7" ry="11" fill="none" stroke="#879395" stroke-width="1.5" />
  <ellipse id="part.coil.right" cx="8" cy="0" rx="7" ry="11" fill="none" stroke="#b3b9b8" stroke-width="1.5" />
  <path id="part.strands" d="M -16 -5 L 16 5 M -16 5 L 16 -5 M -9 -9 L -5 -3 M -9 -3 L -5 -9 M 5 3 L 9 9 M 5 9 L 9 3" fill="none" stroke="#d2d3c9" stroke-width="1.2" />
  <circle id="anchor.origin" cx="0" cy="0" r="1" fill="#000000" />
  <circle id="anchor.selection" cx="0" cy="0" r="1" fill="#000000" />
  <circle id="anchor.hp" cx="0" cy="-16" r="1" fill="#000000" />
</svg>`;

// Three Dao Pavilion prototype — 3×2, jade roof and three scripture scrolls.
export const THREE_DAO_PAVILION_BUILDING_SVG = `<svg viewBox="-48 -32 96 64" data-rts-rig-kind="three_dao_pavilion" data-rts-rig-version="1" data-rts-origin="center">
  <rect id="part.foundation" x="-47" y="-31" width="94" height="62" fill="#817a68" stroke="#292b27" stroke-width="2" />
  <rect id="part.hall" x="-36" y="-18" width="72" height="43" fill="#e5dcc1" stroke="#534338" stroke-width="2" />
  <polygon id="part.roof" points="-46,-10 -34,-21 -25,-30 25,-30 34,-21 46,-10" fill="#6d89b8" data-rts-tint="team" stroke="#293c39" stroke-width="2" />
  <line id="part.ridge" x1="-25" y1="-28" x2="25" y2="-28" stroke="#d9c592" stroke-width="3" />
  <rect id="part.pillar.left" x="-35" y="-9" width="5" height="34" fill="#754a3b" />
  <rect id="part.pillar.right" x="30" y="-9" width="5" height="34" fill="#754a3b" />
  <rect id="part.scroll.wind" x="-25" y="-3" width="12" height="20" fill="#e9dfb5" stroke="#7c6446" stroke-width="2" />
  <polyline id="part.glyph.wind" points="-23,10 -19,2 -15,10" fill="none" stroke="#3f7977" stroke-width="2" />
  <rect id="part.scroll.barriers" x="-6" y="-3" width="12" height="20" fill="#e9dfb5" stroke="#7c6446" stroke-width="2" />
  <rect id="part.glyph.barriers" x="-3" y="2" width="6" height="8" fill="none" stroke="#6d598e" stroke-width="2" />
  <rect id="part.scroll.heaviness" x="13" y="-3" width="12" height="20" fill="#e9dfb5" stroke="#7c6446" stroke-width="2" />
  <polygon id="part.glyph.heaviness" points="15,10 19,2 23,10" fill="#9c603b" />
  <rect id="part.steps" x="-16" y="24" width="32" height="6" fill="#b3a88e" stroke="#534338" stroke-width="1" />
  <circle id="anchor.origin" cx="0" cy="0" r="1" fill="#000000" />
  <circle id="anchor.selection" cx="0" cy="0" r="1" fill="#000000" />
  <circle id="anchor.hp" cx="0" cy="-32" r="1" fill="#000000" />
</svg>`;
