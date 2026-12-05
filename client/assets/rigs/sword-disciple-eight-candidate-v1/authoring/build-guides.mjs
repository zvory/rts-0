import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import {createRequire} from 'node:module';
const require=createRequire(new URL('../../../../../package.json',import.meta.url)),{PNG}=require('pngjs'),puppeteer=require('puppeteer-core');
const base=path.resolve(path.dirname(new URL(import.meta.url).pathname),'..');
const three=process.env.RTS_THREE_MODULE_ROOT||path.resolve('target/art-tools/node_modules/three');
const html=`<!doctype html><meta charset="utf-8"><style>body{margin:0}canvas{display:block}</style><script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script><script type="module">
import * as T from 'three';import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';
const renderer=new T.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true});renderer.setPixelRatio(1);renderer.setSize(768,768);renderer.setClearColor(0,0);renderer.outputColorSpace=T.SRGBColorSpace;document.body.appendChild(renderer.domElement);
const scene=new T.Scene();scene.add(new T.HemisphereLight(0xffffff,0x5d6475,2.5));const light=new T.DirectionalLight(0xffffff,2.7);light.position.set(-3,7,5);scene.add(light);
const camera=new T.OrthographicCamera(-1.35,1.35,1.35,-1.35,.01,100),e=T.MathUtils.degToRad(55);camera.position.set(0,.85+8*Math.sin(e),8*Math.cos(e));camera.lookAt(0,.85,0);
const loader=new GLTFLoader(),g=await loader.loadAsync('/references/kinemiq/KinemIQ_Mannequin.glb');const model=g.scene;const modelBox=new T.Box3().setFromObject(model),rawHeight=modelBox.max.y-modelBox.min.y,scale=1.8/rawHeight;const turn=new T.Group();scene.add(turn);turn.add(model);model.scale.setScalar(scale);model.position.y=-modelBox.min.y*scale;
model.traverse(o=>{if(o.isMesh){o.material=new T.MeshStandardMaterial({color:0xa8adb8,roughness:.9});o.castShadow=false;}});
const standing=await loader.loadAsync('/references/kinemiq/Idle_with_a_sword.glb'),running=await loader.loadAsync('/references/kinemiq/Run_jog_forwards.glb');const mixer=new T.AnimationMixer(model),actions={standing:mixer.clipAction(standing.animations[0]),running:mixer.clipAction(running.animations[0])};const hand=model.getObjectByName('hand_r');if(!hand)throw Error('Missing right hand');
const v=(name)=>model.getObjectByName(name)?.getWorldPosition(new T.Vector3()).toArray();
window.inspectPose=(state,time)=>{mixer.stopAllAction();actions[state].reset().play();mixer.setTime(time);scene.updateMatrixWorld(true);return {scale,rawHeight,bones:Object.fromEntries(['hand_r','lowerarm_r','index_01_r','index_02_r','index_03_r','middle_01_r','middle_02_r','middle_03_r','pinky_01_r','thumb_01_r','hand_l'].map(n=>[n,v(n)])),handMatrix:[...hand.matrixWorld.elements]};};
window.T=T;window.model=model;window.hand=hand;window.mixer=mixer;window.actions=actions;window.renderer=renderer;window.scene=scene;window.camera=camera;window.turn=turn;window.exporter=new GLTFExporter();window.ready=true;
</script>`;
const server=http.createServer((req,res)=>{const u=new URL(req.url,'http://localhost').pathname;if(u==='/'){res.setHeader('Content-Type','text/html');res.end(html);return;}const f=u.startsWith('/three/')?path.join(three,u.slice(7)):path.join(base,u);if(!fs.existsSync(f)){res.writeHead(404);res.end();return;}res.setHeader('Content-Type',f.endsWith('.js')?'text/javascript':'application/octet-stream');fs.createReadStream(f).pipe(res);});
await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
try{browser=await puppeteer.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--no-sandbox']});const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+server.address().port,{waitUntil:'networkidle0'});await page.waitForFunction(()=>window.ready);const debug=await page.evaluate(()=>({standing:window.inspectPose('standing',0),running:window.inspectPose('running',.15)}));fs.writeFileSync(base+'/authoring/hand-inspection.json',JSON.stringify(debug,null,2));
if(process.argv.includes('--inspect')){console.log(JSON.stringify(debug,null,2));}else{
const attachment=await page.evaluate(()=>{
const {T,hand,model,mixer,actions,scene}=window;window.inspectPose('standing',0);scene.updateMatrixWorld(true);
const point=name=>model.getObjectByName(name).getWorldPosition(new T.Vector3());
const gripWorld=point('middle_01_r').add(point('middle_03_r')).multiplyScalar(.5);
const axisY=point('index_01_r').sub(point('pinky_01_r')).normalize();
const axisX=point('middle_01_r').sub(point('hand_r'));axisX.addScaledVector(axisY,-axisX.dot(axisY)).normalize();const axisZ=new T.Vector3().crossVectors(axisX,axisY).normalize();
const basis=new T.Matrix4().makeBasis(axisX,axisY,axisZ);const worldQ=new T.Quaternion().setFromRotationMatrix(basis),handQ=hand.getWorldQuaternion(new T.Quaternion());
const sword=new T.Group();sword.name='RightHand_ChineseDao';sword.position.copy(hand.worldToLocal(gripWorld.clone()));sword.quaternion.copy(handQ.invert().multiply(worldQ));hand.add(sword);
const steel=new T.MeshStandardMaterial({color:0xb9c4cd,metalness:.65,roughness:.33}),brass=new T.MeshStandardMaterial({color:0xa18b53,metalness:.5,roughness:.45}),leather=new T.MeshStandardMaterial({color:0x392a22,roughness:.95});
const blade=new T.Shape();blade.moveTo(-.024,.10);blade.lineTo(-.026,.45);blade.quadraticCurveTo(-.025,.76,.020,.91);blade.quadraticCurveTo(.087,.83,.070,.73);blade.lineTo(.051,.42);blade.lineTo(.034,.10);blade.closePath();
const bladeGeometry=new T.ExtrudeGeometry(blade,{depth:.008,bevelEnabled:true,bevelSegments:1,steps:1,bevelSize:.003,bevelThickness:.002});bladeGeometry.translate(0,0,-.004);const bladeMesh=new T.Mesh(bladeGeometry,steel);bladeMesh.name='DaoBlade';sword.add(bladeMesh);
const grip=new T.Mesh(new T.CylinderGeometry(.018,.021,.20,10),leather);grip.name='DaoGrip';sword.add(grip);
const guard=new T.Mesh(new T.CylinderGeometry(.047,.047,.010,14),brass);guard.position.y=.106;guard.name='DaoDiscGuard';sword.add(guard);
const pommel=new T.Mesh(new T.SphereGeometry(.025,10,6),brass);pommel.position.y=-.113;sword.add(pommel);
window.sword=sword;return{parentBone:hand.name,gripPositionLocal:sword.position.toArray(),quaternionLocal:sword.quaternion.toArray(),bladeLengthMetres:.81,handleLengthMetres:.20,style:'Chinese single-edged dao, gently curved broad steel blade, plain brass disc guard, brown grip',method:'Fixed rigid hand attachment: palm-center grip, blade axis from little-finger knuckle toward index knuckle; same local transform in both poses'};
});
fs.writeFileSync(base+'/authoring/sword-attachment.json',JSON.stringify(attachment,null,2));
const headings=[['ne',135],['se',45],['sw',-45],['nw',-135]],states=[['standing',0],['running',.15]],cells=[];const sheet=new PNG({width:3072,height:1536});
for(let row=0;row<states.length;row++)for(let col=0;col<headings.length;col++){
const[state,time]=states[row],[heading,yaw]=headings[col];
const result=await page.evaluate(({state,time,yaw})=>{const {T,model,mixer,actions,scene,turn,renderer,camera}=window;turn.rotation.y=0;model.position.set(0,0,0);mixer.stopAllAction();actions[state].reset().play();mixer.setTime(time);scene.updateMatrixWorld(true);const pelvis=model.getObjectByName('pelvis').getWorldPosition(new T.Vector3());model.position.x-=pelvis.x;model.position.z-=pelvis.z;turn.rotation.y=T.MathUtils.degToRad(yaw);scene.updateMatrixWorld(true);renderer.render(scene,camera);return{png:renderer.domElement.toDataURL('image/png').split(',')[1],rootOffset:model.position.toArray(),pelvisWorld:model.getObjectByName('pelvis').getWorldPosition(new T.Vector3()).toArray(),gripWorld:window.sword.getWorldPosition(new T.Vector3()).toArray()};},{state,time,yaw});
const file='references/guide-'+state+'-'+heading+'.png',buffer=Buffer.from(result.png,'base64');fs.writeFileSync(base+'/'+file,buffer);const im=PNG.sync.read(buffer);let bounds={left:im.width,top:im.height,right:0,bottom:0},coverage=0;for(let y=0;y<im.height;y++)for(let x=0;x<im.width;x++)if(im.data[(y*im.width+x)*4+3]){bounds.left=Math.min(bounds.left,x);bounds.right=Math.max(bounds.right,x);bounds.top=Math.min(bounds.top,y);bounds.bottom=Math.max(bounds.bottom,y);coverage++;}if(!coverage||bounds.left<12||bounds.top<12||bounds.right>=756||bounds.bottom>=756)throw Error('Guide empty/clipped '+state+' '+heading+' '+JSON.stringify(bounds));PNG.bitblt(im,sheet,0,0,768,768,col*768,row*768);cells.push({state,heading,time,yawDegrees:yaw,file,rootOffset:result.rootOffset,pelvisWorld:result.pelvisWorld,gripWorld:result.gripWorld,bounds,sha256:crypto.createHash('sha256').update(buffer).digest('hex')});
}
fs.writeFileSync(base+'/references/pose-guide-eight.png',PNG.sync.write(sheet));
const export64=await page.evaluate(async()=>{window.turn.rotation.y=0;window.model.position.set(0,0,0);window.mixer.stopAllAction();window.actions.standing.reset().play();window.mixer.setTime(0);const data=await window.exporter.parseAsync(window.model,{binary:true,animations:[...Object.values(window.actions).map(a=>a.getClip())]});return await new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.readAsDataURL(new Blob([data]));});});fs.writeFileSync(base+'/references/sword-attached-mannequin.glb',Buffer.from(export64,'base64'));
const manifest={status:'candidates-not-user-approved',camera:{projection:'orthographic',elevationAboveGroundDegrees:55,tiltFromVerticalDegrees:35,positionTargetMetres:[0,.85,0],verticalSpanMetres:2.7},modelHeightMetres:1.8,cellSize:768,columns:4,rows:2,headingOrder:headings.map(x=>x[0]),stateOrder:states.map(x=>x[0]),sameRunPhaseAcrossHeadings:true,rootMotion:'Horizontal pelvis translation removed per pose; vertical animation and limb poses preserved',sword:attachment,cells};fs.writeFileSync(base+'/references/guide-manifest.json',JSON.stringify(manifest,null,2));console.log('Rendered 8 guides and exported sword-attached animated GLB');
}if(errors.length)throw Error(errors.join('\n'));
}finally{if(browser)await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
