# Íconos de Whazaa Webinars: python3 icons/make_icons.py
from PIL import Image, ImageDraw
import os
here = os.path.dirname(os.path.abspath(__file__))
for size in (16, 48, 128):
    s = size * 4
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, s - 1, s - 1], radius=s // 4, fill=(7, 94, 84, 255))
    # hoja de calendario
    m = s * 0.18
    d.rounded_rectangle([m, s*0.24, s - m, s - m], radius=s // 14, fill=(255, 255, 255, 255))
    d.rectangle([m, s*0.24, s - m, s*0.40], fill=(37, 211, 102, 255))
    for x in (0.34, 0.66):
        d.rounded_rectangle([s*x - s*0.035, s*0.14, s*x + s*0.035, s*0.32], radius=s//40, fill=(255, 255, 255, 255))
    # rayo
    w = s
    pts = [(0.56*w, 0.44*w), (0.36*w, 0.68*w), (0.49*w, 0.68*w), (0.45*w, 0.86*w), (0.65*w, 0.61*w), (0.52*w, 0.61*w)]
    d.polygon(pts, fill=(7, 94, 84, 255))
    img.resize((size, size), Image.LANCZOS).save(os.path.join(here, f"icon{size}.png"))
print("ok")
