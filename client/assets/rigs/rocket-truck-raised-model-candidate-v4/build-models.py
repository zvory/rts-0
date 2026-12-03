import json, math, copy
from pathlib import Path
out=Path(__file__).parent
base=json.loads((out/'base-truck-model.json').read_text())
angle=math.radians(30); co,si=math.cos(angle),math.sin(angle)
origin=[-2.95,0,1.50]
def at(u,y=0,z=0):return [origin[0]+u*co-z*si,y,origin[2]+u*si+z*co]
def box(id,c,s,color=[66,73,73],**kw):return dict(id=id,shape='box',center=c,size=s,color=color,**kw)
def tube(id,a,b,r,color=[66,73,73]):return dict(id=id,shape='tube',start=a,end=b,radius=r,color=color)
def save(name,m):(out/name).write_text(json.dumps(m,indent=2)+'\n')
truck=copy.deepcopy(base)
truck['name']='Rocket Truck candidate v4 — 30 degree launcher elevation'
truck['primitives']=[p for p in truck['primitives'] if not p['id'].startswith(('launcher-rail','rail-lip','rack-crossmember','rack-rear-brace','rack-front-brace'))]
p=truck['primitives']
for i in range(6):
 y=(i-2.5)*.335
 p.append(box(f'launcher-rail-{i}',at(1.9,y),[3.8,.075,.13],pitch=angle))
 for side in [-1,1]:p.append(box(f'rail-lip-{i}-{side}',at(1.9,y+side*.045,.09),[3.8,.025,.055],[102,111,108],pitch=angle))
for u in [.15,1.9,3.65]:p.append(box(f'rack-crossmember-{u}',at(u,0,-.12),[.1,1.96,.1],pitch=angle))
for side in [-1,1]:
 y=side*.65
 rear=at(.2,y,-.15);front=at(3.35,y,-.15)
 p.extend([tube(f'rack-rear-upright-{side}',[rear[0],y,1.21],rear,.065),tube(f'rack-front-upright-{side}',[front[0],y,1.21],front,.065),tube(f'rack-diagonal-brace-{side}',[-2.5,y,1.21],front,.055)])
save('truck-empty.json',truck)
# Deliberately primitive visual prop: one cylinder and a 12-sided conical tip.
# +x points toward the tip; attachment origin is the cylinder centre.
rocket={'schemaVersion':1,'name':'Primitive magenta rocket prop — cylinder with cone tip','units':'metres','anchor':[0,0,0],'pixelsPerUnit':450,'primitives':[]}
r=.09;tail=-.41;nosebase=.41;tip=.67
rocket['primitives'].append(tube('magenta-cylinder',[tail,0,0],[nosebase,0,0],r,[205,30,185]))
vertices=[[nosebase,r*math.cos(i*math.tau/12),r*math.sin(i*math.tau/12)] for i in range(12)]+[[tip,0,0],[nosebase,0,0]]
faces=[[i,(i+1)%12,12] for i in range(12)]+[[13,(i+1)%12,i] for i in range(12)]
rocket['primitives'].append(dict(id='magenta-cone',shape='mesh',vertices=vertices,faces=faces,color=[205,30,185]))
def orient(v):return [v[0]*co-v[2]*si,v[1],v[0]*si+v[2]*co]
def transform(parts,offset):
 parts=copy.deepcopy(parts)
 for q in parts:
  if q['shape']=='tube':
   for key in ['start','end']:q[key]=[a+b for a,b in zip(orient(q[key]),offset)]
  else:q['vertices']=[[a+b for a,b in zip(orient(v),offset)] for v in q['vertices']]
 return parts
save('rocket-horizontal.json',rocket)
rocket_raised=copy.deepcopy(rocket);rocket_raised['name']+=' — launcher-aligned 30 degree pitch';rocket_raised['primitives']=transform(rocket['primitives'],[0,0,0]);save('rocket-raised.json',rocket_raised)
loaded=copy.deepcopy(truck);loaded['name']='Assembly check only — raised rack plus 18 thicker shorter rocket props in three rows';slots=[]
for row,u in enumerate([.63,1.78,2.93]):
 for rail in range(6):
  y=(rail-2.5)*.335;pos=at(u,y,.1175+r);index=len(slots)
  for part in transform(rocket['primitives'],pos):part['id']=f'rocket-{index}-'+part['id'];loaded['primitives'].append(part)
  slots.append({'index':index,'row':row,'rail':rail,'attachmentCentre':pos,'pitchRadians':angle})
save('truck-loaded-context.json',loaded)
save('attachments.json',{'status':'unapproved geometric candidate; not gameplay or sprite integration','launcherElevationDegrees':30,'previousElevationDegrees':math.degrees(.15),'railLengthMetres':3.8,'rearRailCentre':origin,'frontRailCentre':at(3.8),'rocketCylinderLengthMetres':.82,'rocketConeLengthMetres':.26,'rocketDiameterMetres':.18,'rocketRows':3,'rocketsPerRow':6,'railTopContactOffsetMetres':.1175,'rocketAttachment':'cylinder centre; local +x points toward cone tip','slots':slots})
(out/'README.md').write_text('''# Rocket Truck model v4\n\nUser-requested revision: diameter 0.18 m, twice v3; length 1.08 m, shortened from 1.65 m. Three rows of six rockets, 18 total, mounted atop the unchanged 30-degree rails. Empty truck and projectile remain separate. Geometry and sprite appearance are review candidates.\n''')
