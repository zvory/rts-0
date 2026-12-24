// Small equipment glyph for SVG icon consumers. The live unit uses the infantry model.
const parts = ["part.bridge", "part.left", "part.right", "part.glassL", "part.glassR"];
const shapes = [
  '<rect id="part.bridge" x="-7" y="-5" width="14" height="7" fill="#303134" />',
  '<ellipse id="part.left" cx="-7" cy="1" rx="7" ry="9" fill="#15161b" />',
  '<ellipse id="part.right" cx="7" cy="1" rx="7" ry="9" fill="#15161b" />',
  '<circle id="part.glassL" cx="-7" cy="3" r="5" fill="#397183" />',
  '<circle id="part.glassR" cx="7" cy="3" r="5" fill="#397183" />',
];
export const OBSERVER_PARTS = Object.freeze({shadow: ["part.shadow"], unit: parts});
export const OBSERVER_SVG = '<svg viewBox="-22 -22 44 44" data-rts-rig-kind="binoculars" data-rts-rig-version="1" data-rts-origin="center" id="binoculars.authored">\n  <ellipse id="part.shadow" cx="0" cy="4" rx="10" ry="6" fill="#000000" opacity="0.3" />\n  ' + shapes.join("\n  ") + `
  <circle id="anchor.origin" cx="0" cy="0" r="1" fill="#ffffff" />
  <circle id="anchor.selection" cx="0" cy="0" r="1" fill="#ffffff" />
  <circle id="anchor.hp" cx="0" cy="-17" r="1" fill="#ffffff" />
  <rect id="bounds.selection" x="-13" y="-13" width="26" height="26" fill="none" />
  <rect id="bounds.hp" x="-11" y="-18" width="22" height="6" fill="none" />
</svg>`;
