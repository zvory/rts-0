from pathlib import Path as P
import json,hashlib,subprocess as s,wave,array,math
def sha(p):return hashlib.sha256(P(p).read_bytes()).hexdigest()
m={}
def save(name,pcm,src):
 with wave.open(name,'wb') as w:
  w.setparams((1,2,44100,0,'NONE','NONE'));w.writeframes(pcm)
 m[name]=dict(sha256=sha(name),sources=src,processing='python3 review.py',script_sha256=sha('review.py'))
allpcm=b''
for unit in ['rifleman','panzerfaust','machine-gunner','tank','anti-tank','mortar','scout-car','command-car']:
 pcm=b'';src=[]
 for i in range(1,4):
  f=f'{unit}-{i}.mp3'
  m[f]=json.loads(P(f+'.json').read_text());assert sha(f)==m[f]['sha256']
  x=s.check_output(['ffmpeg','-loglevel','error','-i',f,'-ar','44100','-ac','1','-f','s16le','-'])
  if unit in ('panzerfaust','scout-car'):
   effect='asetrate=46305,aresample=44100,atempo=1.055' if unit=='panzerfaust' else 'asetrate=45900,aresample=44100,atempo=1.20'
   x=s.check_output(['ffmpeg','-loglevel','error','-f','s16le','-ar','44100','-ac','1','-i','-','-af',effect,'-f','s16le','-'],input=x+bytes(8820))
  samples=array.array('h',x)
  active=[i for i in range(0,len(samples),441) if max(map(abs,samples[i:i+441]))>320]
  start=max(0,active[0]-2205);end=min(len(samples),active[-1]+4851)
  y=samples[start:end]; gain=27000/max(map(abs,y))
  print(round((len(allpcm)+len(pcm))/88200,2),f,round(len(y)/44100,2),round(gain,2))
  clip=array.array("h",(round(a*gain) for a in y)).tobytes()
  save(f.replace(".mp3",".wav"),clip,[f])
  pcm+=clip+bytes(2*13230)
  src.append(f)
 save(unit+'.wav',pcm,src);allpcm+=pcm+bytes(2*17640)
save('roll-call.wav',allpcm,list(k for k in m if k.endswith('.wav') and not k[-5].isdigit()))
P('generation.json').write_text(json.dumps(m,indent=2))
