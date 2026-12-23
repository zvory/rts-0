import subprocess as s,hashlib,wave,json,re,array
from pathlib import Path as P
def sha(f):return hashlib.sha256(P(f).read_bytes()).hexdigest()
def ff(*args):return s.check_output(['ffmpeg','-loglevel','error','-y',*args])
def measure(f):
 r=s.run(['ffmpeg','-hide_banner','-i',f,'-af','ebur128=peak=true','-f','null','-'],capture_output=True,text=True).stderr.split('Summary:')[-1]
 return [float(re.search(p,r)[1]) for p in (r'I:\s+(-?[\d.]+) LUFS',r'Peak:\s+(-?[\d.]+) dBFS')]
m={}
def record(f,src):
 m[f]=dict(sources=src,sha256=sha(f),invocation='python3 review.py',script_sha256=sha('review.py'))
for unit in ['worker','rocket-truck']:
 pcm=b'';src=[]
 for i in range(1,4):
  f=f'{unit}-{i}.mp3';w=f.replace('.mp3','.wav')
  m[f]=json.loads(P(f+'.json').read_text());assert sha(f)==m[f]['sha256']
  a=array.array('h',ff('-i',f,'-f','s16le','-ac','1','-ar','44100','-'))
  active=[j for j in range(0,len(a),441) if max(map(abs,a[j:j+441]))>180]
  start=max(0,active[0]-2646);end=min(len(a),active[-1]+5733)
  lo,hi={"worker-1.mp3":(1.47,2.36),"worker-2.mp3":(0.05,1.19),"worker-3.mp3":(0.04,1.15),"rocket-truck-1.mp3":(0,1.22)}.get(f,(0,10))
  start,end=start+round(lo*44100),min(end,start+round(hi*44100))
  target=-16.55 if unit=="worker" else -17.55
  gain=0
  for attempt in range(5):
   ff('-i',f,'-af',f'atrim=start_sample={start}:end_sample={end},volume={gain}dB,alimiter=limit=0.84:level=false:latency=true','-ar','44100','-ac','1',w)
   l,p=measure(w)
   if abs(l-target)<0.2:break
   gain+=target-l
  print(w,l,p,round(len(pcm)/88200,2),round((end-start)/44100,2))
  record(w,[f]);m[w].update(lufs=l,dbtp=p,gain_db=gain)
  src.append(w)
  with wave.open(w) as r:pcm+=r.readframes(r.getnframes())+bytes(30870)
 dest=unit+'.wav'
 with wave.open(dest,'wb') as out:
  out.setparams((1,2,44100,0,'NONE',''));out.writeframes(pcm)
 record(dest,src)
P('generation.json').write_text(json.dumps(m,indent=2))
