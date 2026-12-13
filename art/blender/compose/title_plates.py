"""Composite the cover title from Blender's two passes, as a printer would lay it down:
a hard cyan shadow plate, a bone keyline, the colour plate slipped a few pixels off register,
then the black ink on top. Usage: python title_plates.py <fill.png> <ink.png> <out-stem> [bg-hex]"""
import sys
from PIL import Image, ImageFilter, ImageChops

fill_p, ink_p, stem = sys.argv[1:4]
bg = sys.argv[4] if len(sys.argv) > 4 else None
fill = Image.open(fill_p).convert("RGBA")
ink = Image.open(ink_p).convert("RGBA")
W, H = fill.size
k = W / 2800  # sizes below are for the 2800px master

def shift(im, dx, dy):
    out = Image.new("RGBA", im.size, (0, 0, 0, 0)); out.paste(im, (round(dx * k), round(dy * k))); return out

def solid(mask, hexc):
    rgb = tuple(int(hexc[i:i + 2], 16) for i in (1, 3, 5))
    layer = Image.new("RGBA", mask.size, rgb + (0,)); layer.putalpha(mask); return layer

fill_off = shift(fill, 5, 4)                       # the colour plate, off register
shape = ImageChops.lighter(fill_off.getchannel("A"), ink.getchannel("A"))
shape = shape.point(lambda a: 255 if a > 40 else 0)
key = shape.filter(ImageFilter.MaxFilter(int(17 * k) | 1)).filter(ImageFilter.MaxFilter(int(9 * k) | 1))
key = key.filter(ImageFilter.GaussianBlur(0.6 * k)).point(lambda a: 255 if a > 127 else 0)  # round the corners a hair
shadow = shift(solid(key, "#38c3e6"), 16, 18)     # a hard plate shadow, never a blur
out = Image.new("RGBA", (W, H), (0, 0, 0, 0))
out = Image.alpha_composite(out, shadow)
out = Image.alpha_composite(out, solid(key, "#0b0a0c"))   # dark keyline: separates letters from the shadow
inner = shape.filter(ImageFilter.MaxFilter(int(9 * k) | 1))
out = Image.alpha_composite(out, solid(inner, "#f3efe4"))  # bone keyline
out = Image.alpha_composite(out, fill_off)
out = Image.alpha_composite(out, ink)
bbox = out.getbbox(); pad = int(24 * k)
box = (max(0, bbox[0] - pad), max(0, bbox[1] - pad), min(W, bbox[2] + pad), min(H, bbox[3] + pad))
out = out.crop(box)
out.save(stem + ".png")
# the same picture as three plates for the page to lay down in order, all cropped alike
base = Image.new("RGBA", (W, H), (0, 0, 0, 0))
for layer in (shadow, solid(key, "#0b0a0c"), solid(inner, "#f3efe4")):
    base = Image.alpha_composite(base, layer)
for name, im in (("base", base), ("fill", fill_off), ("ink", ink)):
    im.crop(box).save(f"{stem}-{name}.png")
# boil frames: the same ink reseeded in Blender (render_boil), cropped to the same box
import glob, os
for i, f in enumerate(sorted(glob.glob(ink_p[:-4] + "-boil*.png")), 1):
    Image.open(f).convert("RGBA").crop(box).save(f"{stem}-ink{i + 1}.png")
if bg:
    rgb = tuple(int(bg[i:i + 2], 16) for i in (1, 3, 5))
    flat = Image.new("RGBA", out.size, rgb + (255,)); flat = Image.alpha_composite(flat, out)
    flat.convert("RGB").save(stem + "-on-bg.png")
print(out.size)
