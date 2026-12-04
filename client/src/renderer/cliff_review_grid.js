// Authoritative ground-cell grid, deliberately not projected onto a displaced visual top.
export function rebuildCliffReviewGrid(renderer,map) {
  renderer._cliffReviewGrid?.destroy();
  const grid=new PIXI.Graphics(),ts=map.tileSize,w=map.width*ts,h=map.height*ts;
  for(let x=0;x<=w;x+=ts) grid.moveTo(x,0).lineTo(x,h);
  for(let y=0;y<=h;y+=ts) grid.moveTo(0,y).lineTo(w,y);
  grid.stroke({color:0xe8eee7,width:.55,alpha:.20});
  const rock=(x,y)=>x>=0&&y>=0&&x<map.width&&y<map.height&&map.terrain[y*map.width+x]===1;
  for(let y=0;y<map.height;y++) for(let x=0;x<map.width;x++) if(rock(x,y)) {
    const xx=x*ts,yy=y*ts;
    if(!rock(x,y-1))grid.moveTo(xx,yy).lineTo(xx+ts,yy);
    if(!rock(x,y+1))grid.moveTo(xx,yy+ts).lineTo(xx+ts,yy+ts);
    if(!rock(x-1,y))grid.moveTo(xx,yy).lineTo(xx,yy+ts);
    if(!rock(x+1,y))grid.moveTo(xx+ts,yy).lineTo(xx+ts,yy+ts);
  }
  grid.stroke({color:0x62cbd2,width:1,alpha:.65});
  renderer.layers.terrain.addChild(grid);renderer._cliffReviewGrid=grid;
}
