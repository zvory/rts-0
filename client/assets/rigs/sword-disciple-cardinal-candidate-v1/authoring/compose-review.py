from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
import json,hashlib
root=Path(__file__).resolve().parent.parent;atlas=Image.open(root/'review/blue-runtime-atlas.png').convert('RGBA')
try:font=ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc',22)
except OSError:font=ImageFont.load_default()
out=Image.new('RGBA',(1104,660),(41,46,54,255));draw=ImageDraw.Draw(out);draw.text((18,12),'New cardinal candidates — lowered idle / single running pose',font=font,fill='white')
for i,h in enumerate(['N','E','S','W']):draw.text((150+i*256,48),h,font=font,fill='white')
for row,label in enumerate(['Idle','Run pose']):
 draw.text((18,86+row*282),label,font=font,fill='#b4c2cd')
 for i in range(4):out.alpha_composite(atlas.crop((i*256,row*128,i*256+128,row*128+128)).resize((256,256),Image.Resampling.NEAREST),(40+i*256,110+row*282))
out.convert('RGB').save(root/'review/cardinal-contact-sheet.png')
record={'status':'new-cardinal-candidates-await-user-review','generator':'image_gen.imagegen built-in','modelIdentifier':'not exposed by tool','transparent_background':True,'exactPrompt':'prompts/cardinal-eight.txt','references':['references/cardinal-eight-guide.png','../sword-disciple-lowered-idle-candidate-v2/sources/lowered-idle-four.png','../sword-disciple-eight-candidate-v1/sources/eight-view-candidate.png','../sword-disciple-eight-candidate-v1/references/style-reference-sheet.png'],'rawToolOutput':'/Users/az/.codex/generated_images/01a2467e-1b8c-7dc2-806b-4930e1328356/exec-ee9a926b-0ad9-4c59-ad4a-800bbee283e9.png','newSourceOrder':'N E S W / idle above run below','combinedRuntimeOrder':'N NE E SE S SW W NW / idle above run below','camera':{'elevationAboveGround':55,'fromVertical':35},'singleRunPhaseSeconds':.15,'reviewOnlyFrameHoldMs':500,'newCardinalScale':.225,'approvedDiagonalsRetainedExactly':True,'sourceAndRuntimeHashes':{p:hashlib.sha256((root/p).read_bytes()).hexdigest()for p in ['sources/cardinal-eight.png','references/cardinal-eight-guide.png','generated/fixed.png','generated/paint.png','generated/neutral.png','prompts/cardinal-eight.txt']}}
(root/'provenance.json').write_text(json.dumps(record,indent=2)+'\n')
