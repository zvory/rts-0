"""Compose review artifacts without modifying or individually resizing the raw sprites."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import json, hashlib, struct
base=Path(__file__).resolve().parent.parent
raw=Image.open(base/'sources/eight-view-candidate.png').convert('RGBA')
try: font=ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc',23)
except OSError: font=ImageFont.load_default()
headings=['NE','SE','SW','NW']; states=['standing','running'];cells=[]
for row,state in enumerate(states):
 for col,heading in enumerate(headings):
  box=(round(col*raw.width/4),round(row*raw.height/2),round((col+1)*raw.width/4),round((row+1)*raw.height/2))
  cell=raw.crop(box);alpha=cell.getchannel('A');raw_bounds=alpha.getbbox();bounds=alpha.point(lambda a:255 if a>=8 else 0).getbbox()
  assert bounds, (state,heading,'empty cell')
  assert bounds[0]>3 and bounds[1]>3 and bounds[2]<cell.width-3 and bounds[3]<cell.height-3,(state,heading,bounds)
  target=base/f'sources/{state}-{heading.lower()}-candidate.png';cell.save(target)
  cells.append({'state':state,'heading':heading.lower(),'cropPixels':box,'alphaBoundsInCell':raw_bounds,'significantAlphaBoundsInCell':bounds,'boundsDetectionThreshold':8,'file':str(target.relative_to(base))})
assert raw.getchannel('A').getextrema()==(0,255),'Expected genuine transparency'
review=Image.new('RGBA',(1600,900),(41,46,54,255));draw=ImageDraw.Draw(review)
draw.text((28,12),'SWORD DISCIPLE CANDIDATE  |  Standing guard above / one running frame below',font=font,fill='white')
for i,h in enumerate(headings):draw.text((180+i*384,52),h,font=font,fill='#e0e7ed')
review.alpha_composite(raw.resize((1536,768),Image.Resampling.LANCZOS),(32,90));review.convert('RGB').save(base/'review/eight-view-review.png')
small=Image.new('RGBA',(580,340),(225,225,215,255));small.alpha_composite(raw.resize((444,222),Image.Resampling.LANCZOS),(68,48));ImageDraw.Draw(small).text((15,300),'25% raw source size; not calibrated in-game',font=font,fill='#252a30');small.convert('RGB').save(base/'review/small-scale-review.png')
guide=json.loads((base/'references/guide-manifest.json').read_text());assert len(guide['cells'])==8
b=(base/'references/sword-attached-mannequin.glb').read_bytes();length=struct.unpack_from('<I',b,12)[0];glb=json.loads(b[20:20+length]);sword=next(i for i,n in enumerate(glb['nodes'])if n.get('name')=='RightHand_ChineseDao');hand=next(n for n in glb['nodes']if n.get('name')=='hand_r');assert sword in hand.get('children',[]);assert len(glb['skins'][0]['joints'])==66;assert len(glb.get('animations',[]))==2
record={'status':'candidate-not-user-approved','rawSize':raw.size,'cells':cells,'checks':{'eightNonemptyCells':True,'transparentBackground':True,'significantCoverageHasPadding':True,'boundsDetectionThresholdOnly':8,'rawAlphaUnmodified':True,'eightGuidePoses':True,'swordParentIsAnatomicalRightHand':True,'exportedSkinJointCount':66,'exportedAnimationCount':2},'limits':['Source cells have not been calibrated against the body landmarks or bound to the game renderer.','Standing is the stationary sword-guard clip, not a relaxed idle.','Raw generation contains faint alpha speckle in gutters; no cleanup or thresholding was applied to the source or its soft edges.','No visual approval or runtime integration is implied.']};(base/'review/checks.json').write_text(json.dumps(record,indent=2))
files=['sources/eight-view-candidate.png','references/pose-guide-eight.png','references/style-reference-sheet.png','references/sword-attached-mannequin.glb','prompts/eight-view-candidate.txt'];(base/'provenance.json').write_text(json.dumps({'status':'candidate-not-user-approved','generator':'image_gen.imagegen built-in tool','modelIdentifier':'not exposed by tool','transparent_background':True,'exactPrompt':'prompts/eight-view-candidate.txt','referencedImagePaths':['references/pose-guide-eight.png','references/style-reference-sheet.png'],'referenceRoles':['Primary authoritative pose/camera/heading guide','Secondary existing sword disciple, bow disciple, rifleman and tank style references'],'rawToolOutput':'/Users/az/.codex/generated_images/01a2467e-1b8c-7dc2-806b-4930e1328356/exec-9dc08348-2c6d-49e7-98a6-62d451f1ded6.png','licenseOfMannequinAndClips':'CC0 1.0 per references/kinemiq/README.txt','sourceOfMannequinAndClips':'https://huggingface.co/datasets/Kinemiq/free-game-animations','sourceOfMotion':'Quaternius Universal Animation Library, retargeted/cleaned/exported by KinemIQ','daoGeometry':'Authored for this candidate by authoring/build-guides.mjs; dimensions and grip in authoring/sword-attachment.json','files':{f:hashlib.sha256((base/f).read_bytes()).hexdigest()for f in files}},indent=2))
print('PASS: eight transparent candidate cells with padded significant coverage; eight guides; 66-joint model with right-hand sword and two animation clips')
