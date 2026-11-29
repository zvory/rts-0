import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { PNG } from 'pngjs';
import { extractCell } from './infantry-static-review-pixels.mjs';
import { POINT_NAMES,projectedBodyPoints } from './machine-gunner-body-points.mjs';
const root='client/assets/rigs/machine-gunner-c-ne-sw-v1',read=p=>JSON.parse(fs.readFileSync(root+'/'+p)),model=read('references/bind-model.json');
const action=process.argv[2]??'idle',heading=process.argv[3]??'ne',indices=process.argv.slice(4).map(Number),frames=read('references/poses/'+action+'.json').frames;
const source=PNG.sync.read(fs.readFileSync(root+'/sources/'+action+'-'+heading+'.png')),guide=PNG.sync.read(fs.readFileSync(root+'/references/'+action+'-'+heading+'-guide.png')),cols=frames.length===4?2:4;
const browser=await puppeteer.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--no-sandbox']});
try{const page=await browser.newPage();await page.setViewport({width:1024,height:544,deviceScaleFactor:1});
for(const i of indices.length?indices:[0]){
 const data=png=>{const s=extractCell(png,{columns:cols,rows:2,column:i%cols,row:Math.floor(i/cols)}),o=new PNG({width:s.w,height:s.h});o.data.set(s.rgba);return 'data:image/png;base64,'+PNG.sync.write(o).toString('base64');};
 const pts=projectedBodyPoints(model,frames[i],heading),grid=Array.from({length:9},(_,i)=>i*64).map(v=>`<path d="M${v},0V512M0,${v}H512" stroke="#ffffff25"/><text x="${v+2}" y="510" fill="white" font-size="11">${v}</text><text x="2" y="${v+12}" fill="white" font-size="11">${v}</text>`).join('');
 const annotated=read('references/anatomical-source-points.json').records.find(r=>r.action===action&&r.heading===heading&&r.pose===i);const sourceMarkers=annotated?Object.entries(annotated.points).map(([n,p])=>`<circle cx="${p.xy[0]}" cy="${p.xy[1]}" r="3" fill="#00ff66"/><text x="${p.xy[0]+4}" y="${p.xy[1]-3}" fill="white" font-size="13">${POINT_NAMES.indexOf(n)}</text>`).join(''):'';
 const markers=POINT_NAMES.map((n,i)=>{const[x,y]=pts[n];return `<circle cx="${x}" cy="${y}" r="3" fill="#00ff66"/><text x="${x+4}" y="${y-3}" fill="white" font-size="13">${i}</text>`;}).join('');
 await page.setContent(`<body style="margin:0;background:#243038;color:white;font:14px sans-serif"><div style="height:32px">${action} ${heading} ${i} — ${POINT_NAMES.map((n,i)=>i+':'+n).join(' ')}</div><svg width="1024" height="512"><image href="${data(source)}" width="512" height="512"/>${grid}${sourceMarkers}<g transform="translate(512)"><image href="${data(guide)}" width="512" height="512"/>${grid}${markers}</g></svg></body>`);await page.screenshot({path:'/tmp/mg-body-'+action+'-'+heading+'-'+i+'.png'});console.log('/tmp/mg-body-'+action+'-'+heading+'-'+i+'.png');
}
}finally{await browser.close();}
