from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
root=Path(__file__).resolve().parent.parent
atlas=Image.open(root/'review/blue-runtime-atlas.png').convert('RGBA');out=Image.new('RGBA',(1104,660),(41,46,54,255));draw=ImageDraw.Draw(out)
try:font=ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc',23)
except OSError:font=ImageFont.load_default()
draw.text((18,12),'Sword Disciple candidate — new lowered idle / unchanged running',font=font,fill='white')
for i,heading in enumerate(['NE','SE','SW','NW']):draw.text((150+i*256,48),heading,font=font,fill='white')
for row,label in enumerate(['New idle','Existing run']):
 draw.text((18,86+row*282),label,font=font,fill='#b4c2cd')
 for col in range(4):out.alpha_composite(atlas.crop((col*128,row*128,(col+1)*128,(row+1)*128)).resize((256,256),Image.Resampling.NEAREST),(40+col*256,110+row*282))
out.convert('RGB').save(root/'review/contact-sheet.png')
