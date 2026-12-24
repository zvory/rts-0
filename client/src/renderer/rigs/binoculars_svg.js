// Local review rig. The torso faces +X. Lenses slide forward and up with both hands.
const parts = [];
const shapes = [];
function part(id, shape, animation = "") {
  const height = id.startsWith("boot") ? -5 : id.startsWith("sock") ? -2 :
    id.startsWith("knee") ? 1 : id.startsWith("shorts") ? 5 :
    id === "belt" ? 8 : id === "face" ? 19 : id === "hair" || id === "fringe" ? 22 :
    id.startsWith("sleeve") ? 15 : 12;
  animation += ";observerLift:transform.y:0:" + (-height);
  parts.push("part." + id);
  shapes.push('<' + shape + ' id="part.' + id + '" data-rts-animation="facing:transform.rotation:1:0' + animation + '" />');
}
function ellipse(id, x, y, rx, ry, fill, animation = "", extra = "") {
  part(id, 'ellipse cx="'+x+'" cy="'+y+'" rx="'+rx+'" ry="'+ry+'" fill="'+fill+'" '+extra, animation);
}
const outline = 'stroke="#2c241b" stroke-width="1.2"';
const lift = ";observerLift:transform.localX:3;observerLift:transform.y:-8";
for (const side of [-1,1]) {
  const step = ";observerStride:transform.localX:" + side * 5;
  const y = side * 3.7;
  ellipse("boot"+side, 0,y,4.6,2.4,"#32271e",step);
  ellipse("sock"+side,-1,y,3.1,2.4,"#99885c",step);
  ellipse("knee"+side,-2,y,3.7,2.6,"#d8955e",";observerStride:transform.localX:"+side*3.5);
  ellipse("shorts"+side,-3,y,4.4,3.1,"#887344",";observerStride:transform.localX:"+side*2);
}
ellipse("shirt",0,0,6.5,7.4,"#c8ac71","",outline);
part("belt",'line x1="-4" y1="-5" x2="-4" y2="5" stroke="#58432b" stroke-width="2"');
for (const side of [-1,1]) {
  ellipse("sleeve"+side,0,7*side,4,3,"#6d89b8","",outline+' data-rts-tint="team"');
  part("strap"+side,'line x1="-2" y1="'+side*3+'" x2="8" y2="'+side*5+'" stroke="#392715" stroke-width="1.5"');
  ellipse("arm"+side,4,7*side,4.5,1.9,"#e1a675",";observerLift:transform.y:-4",outline);
}
ellipse("face",1,0,5.8,5,"#f2bb83",";observerLift:transform.y:-1",outline);
ellipse("hair",-1,0,5.1,5.3,"#d9a143",";observerLift:transform.y:-1",outline);
part("fringe",'polygon points="-4,-2 -1,-4 3,-4 5,-1 2,-2 4,1 0,0 -3,2" fill="#ffe394"',";observerLift:transform.y:-1");
part("bridge",'line x1="8" y1="-4" x2="8" y2="4" stroke="#1b2021" stroke-width="4"',lift);
for (const side of [-1,1]) {
  const y = side * 3.9;
  ellipse("hand"+side,8,side*7,2.3,1.9,"#efb880",lift,outline);
  ellipse("barrel"+side,9,y,5.6,3.2,"#30373b",lift,outline);
  ellipse("rim"+side,13,y,2.8,3.6,"#12191f",lift);
  ellipse("glass"+side,14,y,1.5,2.6,"#4f94a7",lift);
  ellipse("glint"+side,14,y-1,0.8,1,"#ccf4ff",lift);
}
export const OBSERVER_PARTS = Object.freeze({shadow: ["part.shadow"], unit: parts});
export const OBSERVER_SVG = '<svg viewBox="-22 -22 44 44" data-rts-rig-kind="binoculars" data-rts-rig-version="1" data-rts-origin="center" id="binoculars.authored">\n  <ellipse id="part.shadow" cx="0" cy="4" rx="10" ry="6" fill="#000000" opacity="0.3" />\n  ' + shapes.join("\n  ") + `
  <circle id="anchor.origin" cx="0" cy="0" r="1" fill="#ffffff" />
  <circle id="anchor.selection" cx="0" cy="0" r="1" fill="#ffffff" />
  <circle id="anchor.hp" cx="0" cy="-34" r="1" fill="#ffffff" />
  <rect id="bounds.selection" x="-17" y="-17" width="34" height="34" fill="none" />
  <rect id="bounds.hp" x="-12" y="-36" width="24" height="6" fill="none" />
</svg>`;
