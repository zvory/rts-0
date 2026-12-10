from pathlib import Path

import numpy as np
from PIL import Image

review = Path(__file__).parent
frame = 640
origin_x, origin_y = 320, 448
rescale = 1254 / 1536
anchor_x, anchor_y = 768 * rescale, 897 * rescale
scale = .32 / rescale

def smooth(lo, hi, value):
    fraction = np.clip((value-lo)/(hi-lo), 0, 1)
    return fraction*fraction*(3-2*fraction)

def atlas_layers(path):
    source = np.array(Image.open(path).convert('RGBA'), dtype=float)
    r, g, b, alpha = source.transpose((2,0,1))
    a = np.where(alpha<16,0,alpha/255)
    mask = smooth(.025,.09,np.maximum(0,np.minimum(r,b)-g)/255)
    mask *= smooth(.18,.28,(b-g)/np.maximum(2.55,r-g))
    paint = a*mask
    fixed = np.divide(a-paint,1-paint,out=np.zeros_like(a),where=paint<1)
    light = np.maximum.reduce([r,g,b])
    for layer in [np.stack([r-(r-g)*mask,g,b-(b-g)*mask,255*fixed],axis=2),
                  np.stack([light,light,light,255*paint],axis=2)]:
        image = Image.fromarray(np.uint8(np.rint(layer)))
        yield image.transform((frame,frame),Image.Transform.AFFINE,
            (1/scale,0,anchor_x-origin_x/scale,0,1/scale,anchor_y-origin_y/scale),
            Image.Resampling.BICUBIC)

output = Image.new('RGBA', (frame * 2, frame * 2))
for row, name in enumerate(('prepared', 'tower')):
    for column, layer in enumerate(atlas_layers(review / f'{name}-raw.png')):
        output.paste(layer, (frame * column, frame * row))
output.save(review / 'atlas.png')
