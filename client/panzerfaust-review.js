// Local candidate-review controls. This module is inert outside the named Lab.
if(location.pathname==='/lab'&&new URLSearchParams(location.search).get('visualProfile')==='panzerfaust-cumulative'){
 const root='/assets/rigs/',fresh=root+'panzerfaust-diagonal-actions-v1/sources/';
 const sheets=[['New · Idle / unsling / aim',fresh+'idle.png'],['New · Launcher fire',fresh+'launcher.png'],['New · Spent running',fresh+'spent-run.png'],['New · Spent rifle fire',fresh+'spent-shoot.png'],['Previous · Diagonal running',root+'panzerfaust-rifleman-motion-v1/candidate-run.png'],['Previous · Diagonal rifle fire',root+'panzerfaust-rifleman-motion-v1/candidate-shoot.png'],['Previous · Cardinal key poses',root+'panzerfaust-cardinal-keyposes-v1/sources/cardinal-keyposes.png'],...['run','rifle','launcher','spent-run','spent-rifle'].map(s=>['Previous · Cardinal '+s,root+'panzerfaust-cardinal-animations-v1/sources/'+s+'.png'])];
 const style=document.createElement('style');style.textContent=`#panzer-review-open{position:fixed;left:16px;top:72px;z-index:9999;background:#1d2732;color:#fff;border:1px solid #a4b5c6;border-radius:6px;padding:10px 14px;font:14px system-ui;cursor:pointer}#panzer-review{background:#1a2028;color:#e8eef4;border:1px solid #687686;border-radius:10px;width:min(1050px,92vw);height:90vh;padding:16px;z-index:10000}#panzer-review::backdrop{background:#000b}#panzer-review header{display:flex;gap:12px;align-items:center;flex-wrap:wrap}#panzer-review h2{margin:0;font:600 20px system-ui}#panzer-review select,#panzer-review button,#panzer-review a{font:14px system-ui;padding:8px;background:#253241;color:#fff;border:1px solid #8193a7;border-radius:4px}#panzer-review p{font:14px system-ui}#panzer-review figure{margin:0;height:calc(100% - 116px);overflow:auto;background:#30393c}#panzer-review img{display:block;width:min(100%,1254px);height:auto;margin:auto}`;
 document.head.append(style);
 const open=document.createElement('button');open.id='panzer-review-open';open.textContent='Panzerfaust sheets · 64 new';
 const dialog=document.createElement('dialog');dialog.id='panzer-review';
 const header=document.createElement('header'),title=document.createElement('h2');title.textContent='Cumulative Panzerfaust review';
 const select=document.createElement('select');select.setAttribute('aria-label','Sprite sheet');
 for(const [label,url]of sheets){const option=document.createElement('option');option.value=url;option.textContent=label;select.append(option);}
 const close=document.createElement('button');close.textContent='Back to Lab';close.onclick=()=>dialog.close();
 const previous=document.createElement('a');previous.textContent='Previous Lab';previous.href='/lab?scenario=panzerfaust-rifleman-motion&visualProfile=panzerfaust-rifleman-motion';
 const note=document.createElement('p');note.textContent='Four new sheets × 16 frames. New rows: NE, SE, SW, NW. New art remains candidate artwork; use the Lab to review movement and firing.';
 const figure=document.createElement('figure'),img=document.createElement('img');img.alt='Selected Panzerfaust sprite sheet';img.src=sheets[0][1];figure.append(img);
 select.onchange=()=>{img.src=select.value;figure.scrollTop=0;};
 header.append(title,select,close,previous);dialog.append(header,note,figure);open.onclick=()=>dialog.showModal();document.body.append(open,dialog);
}
