#!/usr/bin/env python3
"""Build the gm_mallparking texture set from ORIGINAL Source-engine VTF files.

`import/mallparking/gltf/untitled.gltf` references 225 Source materials whose
texture files were missing from the Sketchfab export.  `sources.json` maps every
material to an original VTF (the map's own textures from the gm_mallparking
texture pack, or the stock HL2 / CS:S / CS:GO material from the Garry's Mod
content repository) or to a procedural fallback for the few props that have no
public original.

Outputs:
  public/models/mallparking/textures/<name>.jpg|png   (textures)
  public/models/mallparking/textures/manifest.json    (material -> props + file)
  public/models/mallparking/textures/contact_sheet.jpg
  public/models/mallparking/textures/README.md
  import/mallparking/textures/manifest.json|README.md|contact_sheet.jpg (copy)

Run:  python3 tools/mallparking-textures/build_textures.py
"""
import json
import math
import os
import random
import re
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, HERE)
from vtf2png import read_vtf  # noqa: E402

GLTF = os.path.join(ROOT, 'import', 'mallparking', 'gltf', 'untitled.gltf')
SOURCES = os.path.join(HERE, 'sources.json')
VTF_ROOT = os.path.join(ROOT, 'import', 'mallparking', 'textures', 'vtf')
OUT = os.path.join(ROOT, 'public', 'models', 'mallparking', 'textures')
MIRROR = os.path.join(ROOT, 'import', 'mallparking', 'textures')
S = 512


# --------------------------------------------------------------------------- helpers
def font(size):
    for p in ('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
              '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
              '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'):
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                pass
    return ImageFont.load_default()


def clone_rect(im, x, y, w, h):
    """Tile-copy a patch so procedural textures stay seamless."""
    reg = im.crop((x, y, x + w, y + h))
    for dy in (-S, 0, S):
        for dx in (-S, 0, S):
            im.paste(reg, (x + dx, y + dy))


def pnoise(cells, seed, size=S):
    rnd = random.Random(seed)
    small = Image.new('L', (cells, cells))
    small.putdata([rnd.randrange(256) for _ in range(cells * cells)])
    big = Image.new('L', (cells * 3, cells * 3))
    for dy in range(3):
        for dx in range(3):
            big.paste(small, (dx * cells, dy * cells))
    big = big.resize((size * 3, size * 3), Image.Resampling.BICUBIC)
    return big.crop((size, size, size * 2, size * 2))


def fbm(seed, size=S, layers=((3, 0.45), (9, 0.3), (26, 0.25))):
    acc = Image.new('L', (size, size), 128)
    for i, (cells, w) in enumerate(layers):
        acc = Image.blend(acc, pnoise(cells, seed + i * 101, size), w)
    return acc


def modulate(img, noise, strength=0.3):
    lut = [max(0, min(255, int(255 * (1 - strength + strength * 2 * i / 255.0)))) for i in range(256)]
    return ImageChops.multiply(img, noise.point(lut).convert('RGB'))


def grain(img, sigma=9, alpha=0.22, seed=1):
    rnd = random.Random(seed)
    w, h = img.size
    n = Image.effect_noise((w, h), sigma).convert('RGB')
    delta = ImageChops.subtract(n, Image.new('RGB', (w, h), (128, 128, 128)))
    return Image.blend(img, ImageChops.add(img, delta), alpha)


def brushed(size, base, seed=3, horizontal=True, strength=14):
    w, h = size
    img = Image.new('RGB', (w, h), base)
    rnd = random.Random(seed)
    d = ImageDraw.Draw(img)
    for _ in range(1400):
        v = rnd.randint(-strength, strength)
        c = tuple(max(0, min(255, base[i] + v)) for i in range(3))
        if horizontal:
            y = rnd.randrange(h)
            x = rnd.randrange(w)
            l = rnd.randint(20, 160)
            d.line((x, y, x + l, y), fill=c, width=1)
        else:
            x = rnd.randrange(w)
            y = rnd.randrange(h)
            l = rnd.randint(20, 160)
            d.line((x, y, x, y + l), fill=c, width=1)
    return img


def rivet(d, x, y, r=4, col=(120, 124, 128), dark=(35, 38, 40)):
    d.ellipse((x - r - 1, y - r - 1, x + r + 1, y + r + 1), fill=dark)
    d.ellipse((x - r, y - r, x + r, y + r), fill=col)
    d.ellipse((x - r + 1, y - r + 1, x + r - 2, y + r - 2), fill=tuple(min(255, c + 34) for c in col))


def hazard(d, x, y, w, h, col=(214, 176, 28), dark=(24, 24, 24), step=26):
    d.rectangle((x, y, x + w, y + h), fill=col)
    for k in range(-h, w + h, step):
        d.polygon([(x + k, y + h), (x + k + step // 2, y + h), (x + k + step // 2 + h, y), (x + k + h, y)], fill=dark)
    d.rectangle((x, y, x + w, y + h), outline=dark, width=2)


def write_text(img, text, x, y, size, fill, anchor='la'):
    d = ImageDraw.Draw(img)
    d.text((x, y), text, font=font(size), fill=fill, anchor=anchor)


# --------------------------------------------------------------------------- procedural presets
def proc_texture(preset):
    """Return a 512x512 RGB image for a prop that has no public original."""
    rnd = random.Random(hash(preset) & 0xffff)
    if preset == 'default_gray':
        img = Image.new('RGB', (S, S), (128, 128, 128))
        return modulate(grain(img, 8, 0.25), fbm(11), 0.25)
    if preset == 'combine_panel':
        img = brushed((S, S), (44, 50, 58), seed=21, strength=8)
        d = ImageDraw.Draw(img)
        for x in (0, 170, 342, S - 4):
            d.rectangle((x, 0, x + 4, S), fill=(20, 24, 28))
            for y in range(26, S, 74):
                rivet(d, x + 12, y, 4, (92, 100, 108))
        d.rectangle((28, 300, 150, 330), fill=(18, 20, 22))
        for i in range(5):
            d.rectangle((36 + i * 22, 308, 48 + i * 22, 322), fill=(255, 150, 40) if i < 3 else (90, 60, 30))
        d.rectangle((28, 60, 150, 84), fill=(190, 180, 150))
        write_text(img, 'C-17', 34, 63, 20, (30, 30, 30))
        return modulate(grain(img, 7, 0.2, 4), fbm(22), 0.22)
    if preset == 'detail_props':
        img = Image.new('RGB', (S, S), (86, 88, 90))
        d = ImageDraw.Draw(img)
        cols = [(132, 96, 58), (150, 152, 156), (70, 92, 120), (120, 48, 40), (190, 180, 150), (60, 120, 80), (210, 170, 60)]
        for i in range(46):
            x = (i % 8) * 64 + 8
            y = (i // 8) * 86 + 10
            c = cols[i % len(cols)]
            w = rnd.randint(26, 52)
            h = rnd.randint(24, 74)
            d.rectangle((x, y, x + w, y + h), fill=c, outline=tuple(v // 2 for v in c))
            d.rectangle((x + 4, y + 4, x + w - 4, y + 12), fill=tuple(min(255, v + 40) for v in c))
        return modulate(grain(img, 8, 0.2, 5), fbm(31), 0.25)
    if preset == 'pushbroom':
        img = Image.new('RGB', (S, S), (120, 86, 48))
        d = ImageDraw.Draw(img)
        d.rectangle((0, 0, S, 150), fill=(158, 120, 70))
        for i in range(0, S, 12):
            d.line((i, 0, i + 30, 150), fill=(112, 82, 46), width=3)
        d.rectangle((0, 150, S, 205), fill=(70, 74, 78))
        for x in range(20, S, 90):
            rivet(d, x, 178, 6, (140, 144, 148))
        for i in range(0, S, 7):
            c = rnd.choice([(150, 116, 60), (120, 90, 44), (176, 140, 76), (96, 72, 36)])
            d.line((i, 205, i + rnd.randint(-6, 6), S), fill=c, width=4)
        d.rectangle((0, 205, S, 230), fill=(52, 40, 24))
        return grain(img, 8, 0.25, 6)
    if preset == 'generator':
        img = brushed((S, S), (196, 156, 40), seed=41, strength=8)
        d = ImageDraw.Draw(img)
        d.rectangle((0, 0, S, 20), fill=(40, 38, 30))
        d.rectangle((0, 330, S, 512), fill=(52, 54, 56))
        for y in range(346, 500, 14):
            d.rectangle((26, y, 300, y + 7), fill=(16, 18, 20))
            d.rectangle((320, y, 486, y + 7), fill=(16, 18, 20))
        hazard(d, 0, 276, S, 46, step=30)
        d.rectangle((360, 40, 482, 150), fill=(24, 26, 28), outline=(70, 72, 74), width=4)
        d.ellipse((372, 52, 470, 140), fill=(210, 40, 30), outline=(90, 16, 12), width=5)
        d.ellipse((404, 78, 438, 112), fill=(250, 90, 70))
        d.rectangle((40, 54, 300, 92), fill=(30, 30, 28))
        write_text(img, 'AUX POWER', 52, 60, 26, (230, 210, 80))
        for x in (40, 470):
            for y in (60, 250, 420):
                rivet(d, x, y, 5, (120, 110, 70))
        oil = fbm(42)
        return modulate(grain(img, 7, 0.25, 7), oil, 0.3)
    if preset == 'combine_button':
        img = brushed((S, S), (46, 52, 60), seed=51, strength=7)
        d = ImageDraw.Draw(img)
        d.rectangle((8, 8, S - 8, S - 8), outline=(20, 22, 26), width=6)
        for (cx, cy) in ((40, 40), (S - 40, 40), (40, S - 40), (S - 40, S - 40)):
            rivet(d, cx, cy, 6, (98, 104, 112))
        d.ellipse((120, 120, 392, 392), fill=(24, 26, 30), outline=(90, 96, 104), width=10)
        d.ellipse((150, 150, 362, 362), fill=(168, 36, 30), outline=(70, 14, 12), width=6)
        d.ellipse((182, 176, 300, 262), fill=(224, 78, 64))
        d.rectangle((150, 428, 362, 462), fill=(200, 194, 164))
        write_text(img, 'ACTIVATE', 256, 445, 22, (26, 26, 26), 'mm')
        for i in range(4):
            d.ellipse((196 + i * 36, 64, 212 + i * 36, 80), fill=(70, 200, 255) if i < 2 else (50, 80, 96))
        return modulate(grain(img, 7, 0.2, 8), fbm(52), 0.2)
    if preset == 'freight_elevator':
        img = brushed((S, S), (124, 130, 136), seed=61, strength=16, horizontal=False)
        d = ImageDraw.Draw(img)
        for x in (0, 170, 342, S - 6):
            d.rectangle((x, 0, x + 6, S), fill=(58, 62, 66))
            for y in range(30, S, 56):
                rivet(d, x + 24, y, 5, (150, 156, 162))
        d.rectangle((60, 150, 452, 300), fill=(58, 64, 70), outline=(36, 40, 44), width=6)
        write_text(img, 'FREIGHT', 256, 200, 54, (224, 214, 150), 'mm')
        write_text(img, 'ELEVATOR', 256, 252, 34, (224, 214, 150), 'mm')
        hazard(d, 0, 456, S, 56, step=32)
        return modulate(grain(img, 6, 0.22, 9), fbm(62), 0.28)
    if preset == 'lab_objects':
        img = brushed((S, S), (96, 104, 110), seed=71, strength=10)
        d = ImageDraw.Draw(img)
        d.rectangle((0, 0, S, 14), fill=(30, 34, 38))
        d.rectangle((0, S - 14, S, S), fill=(30, 34, 38))
        for i in range(4):
            x = 22 + i * 122
            d.rectangle((x, 40, x + 102, 170), fill=(28, 34, 40), outline=(150, 156, 162), width=4)
            d.rectangle((x + 10, 54, x + 92, 150), fill=(30, 80, 70) if i % 2 else (28, 54, 96))
            for k in range(5):
                d.line((x + 14, 68 + k * 16, x + 88 - (k * 9) % 30, 68 + k * 16), fill=(120, 210, 190) if i % 2 else (120, 180, 240), width=3)
            d.rectangle((x, 190, x + 102, 222), fill=(60, 66, 72))
            for k in range(3):
                d.ellipse((x + 10 + k * 30, 282, x + 30 + k * 30, 302), fill=[(210, 60, 46), (70, 170, 90), (230, 190, 60)][k])
            d.ellipse((x + 20, 330, x + 82, 392), fill=(40, 44, 48), outline=(170, 176, 182), width=4)
            d.line((x + 51, 340, x + 51 + rnd.randint(-14, 14), 360), fill=(230, 230, 230), width=3)
        return modulate(grain(img, 7, 0.2, 10), fbm(72), 0.24)
    if preset in ('security_screens', 'security_screens2'):
        img = Image.new('RGB', (S, S), (26, 30, 34))
        d = ImageDraw.Draw(img)
        cols, rows = (4, 3) if preset == 'security_screens' else (2, 2)
        cw, ch = S // cols, S // rows
        for r in range(rows):
            for c in range(cols):
                x0 = c * cw + 10
                y0 = r * ch + 10
                x1 = (c + 1) * cw - 10
                y1 = (r + 1) * ch - 14
                d.rectangle((x0 - 4, y0 - 4, x1 + 4, y1 + 4), fill=(12, 14, 16), outline=(70, 76, 82), width=3)
                d.rectangle((x0, y0, x1, y1), fill=(22, 58, 92) if (r + c) % 2 else (20, 70, 76))
                w, h = x1 - x0, y1 - y0
                for k in range(6):
                    yy = y0 + int(h * (0.18 + k * 0.13))
                    d.line((x0 + 4, yy, x0 + 4 + int(w * rnd.uniform(0.3, 0.85)), yy), fill=(130, 190, 240), width=2)
                d.rectangle((x0 + w - 46, y0 + 8, x0 + w - 8, y0 + 26), fill=(180, 40, 40))
                d.rectangle((x0 + 60, y0 + 40, x0 + 60 + int(w * 0.45), y0 + 44), fill=(200, 220, 240))
                d.ellipse((x0 + 10, y0 + 12, x0 + 24, y0 + 26), fill=(240, 60, 50))
        return grain(img, 5, 0.2, 11)
    if preset == 'security_sheet':
        img = brushed((S, S), (70, 76, 82), seed=81, strength=9)
        d = ImageDraw.Draw(img)
        for x in (0, 256):
            d.rectangle((x, 0, x + 4, S), fill=(34, 38, 42))
            for y in range(26, S, 72):
                rivet(d, x + 16, y, 4, (124, 130, 136))
        d.rectangle((40, 380, 210, 470), fill=(28, 32, 36))
        for k in range(6):
            d.rectangle((52, 392 + k * 12, 198, 398 + k * 12), fill=(10, 12, 14))
        d.rectangle((300, 40, 470, 76), fill=(190, 186, 160))
        write_text(img, 'SECURITY', 312, 46, 24, (30, 30, 30))
        return modulate(grain(img, 7, 0.22, 12), fbm(82), 0.26)
    if preset == 'server_wires':
        img = Image.new('RGB', (S, S), (18, 19, 21))
        d = ImageDraw.Draw(img)
        cols = [(44, 46, 50), (30, 32, 36), (70, 40, 36), (34, 48, 70), (58, 60, 64), (26, 26, 28), (90, 74, 36)]
        for i in range(34):
            x = rnd.randrange(S)
            y = rnd.randrange(S)
            pts = [(x, y)]
            for _ in range(4):
                x += rnd.randint(-70, 70)
                y += rnd.randint(40, 100)
                pts.append((x, y))
            d.line(pts, fill=rnd.choice(cols), width=rnd.randint(5, 11), joint='curve')
        for _ in range(10):
            rivet(d, rnd.randrange(S), rnd.randrange(S), 3, (70, 72, 76))
        return grain(img, 6, 0.2, 13)
    if preset == 'servers_disp':
        img = brushed((S, S), (30, 34, 38), seed=91, strength=7)
        d = ImageDraw.Draw(img)
        for r in range(8):
            y = r * 64
            d.rectangle((0, y, S, y + 60), fill=(22 + (r % 2) * 6, 25 + (r % 2) * 6, 29 + (r % 2) * 6), outline=(8, 10, 12), width=3)
            d.rectangle((16, y + 12, 190, y + 46), fill=(12, 14, 16), outline=(60, 66, 72), width=2)
            for k in range(8):
                d.rectangle((24 + k * 20, y + 20, 36 + k * 20, y + 26), fill=(40, 46, 52))
            for k in range(10):
                c = [(80, 230, 110), (250, 190, 60), (70, 180, 255), (240, 70, 60)][rnd.randrange(4)]
                d.ellipse((220 + k * 26, y + 22, 234 + k * 26, y + 36), fill=c if rnd.random() < 0.6 else (30, 36, 42))
        return grain(img, 5, 0.18, 14)
    if preset == 'servers_sheet':
        img = brushed((S, S), (58, 62, 68), seed=101, strength=12)
        d = ImageDraw.Draw(img)
        for x in (0, 170, 342, S - 4):
            d.rectangle((x, 0, x + 4, S), fill=(24, 27, 30))
        for r in range(6):
            y = 30 + r * 78
            d.rectangle((26, y, 142, y + 50), fill=(18, 20, 22), outline=(96, 102, 108), width=3)
            for k in range(4):
                d.rectangle((36, y + 8 + k * 10, 132, y + 12 + k * 10), fill=(8, 9, 10))
            d.rectangle((366, y, 484, y + 50), fill=(30, 34, 38), outline=(96, 102, 108), width=3)
            d.ellipse((376, y + 8, 390, y + 22), fill=(80, 220, 110))
            rivet(d, 470, y + 34, 4, (130, 136, 142))
        return modulate(grain(img, 7, 0.2, 15), fbm(102), 0.25)
    if preset == 'lobby_fixtures':
        img = brushed((S, S), (132, 136, 140), seed=111, strength=14)
        d = ImageDraw.Draw(img)
        d.rectangle((0, 0, S, 12), fill=(48, 52, 56))
        d.rectangle((0, S - 12, S, S), fill=(48, 52, 56))
        for r in range(5):
            y = 40 + r * 46
            d.rectangle((28, y, S - 28, y + 26), fill=(30, 34, 38), outline=(90, 96, 102), width=3)
            for k in range(12):
                d.rectangle((40 + k * 38, y + 6, 62 + k * 38, y + 20), fill=(14, 16, 18))
        d.rectangle((170, 300, 342, 360), fill=(36, 56, 80), outline=(190, 194, 198), width=4)
        write_text(img, 'LOBBY', 256, 330, 34, (230, 224, 190), 'mm')
        return modulate(grain(img, 6, 0.2, 16), fbm(112), 0.24)
    if preset in ('van_body', 'box_truck'):
        # Painted vehicle body panels (the old paint-swatch overlay was applied to vans / box trucks).
        van = preset == 'van_body'
        base = (198, 202, 204) if van else (208, 204, 192)
        img = brushed((S, S), base, seed=141 if van else 173, strength=7)
        d = ImageDraw.Draw(img)
        if van:
            d.rectangle((0, 0, S - 1, S - 1), outline=(132, 138, 142), width=6)
            d.line((0, 170, S, 170), fill=(150, 154, 158), width=4)
            d.line((0, 340, S, 340), fill=(150, 154, 158), width=4)
            d.rectangle((0, S - 92, S, S), fill=(86, 92, 98))
            for x in (90, 256, 422):
                rivet(d, x, 168, 4, (156, 160, 164))
                rivet(d, x, 338, 4, (156, 160, 164))
            # window band + door handle hints
            d.rectangle((36, 36, 224, 128), fill=(38, 52, 64), outline=(24, 30, 36), width=5)
            d.rectangle((286, 36, 474, 128), fill=(38, 52, 64), outline=(24, 30, 36), width=5)
            d.line((256, 24, 256, S - 96), fill=(118, 124, 128), width=5)
        else:
            for x in range(0, S, 128):
                d.line((x, 0, x, S), fill=(150, 148, 140), width=4)
            d.rectangle((0, S - 86, S, S), fill=(74, 78, 82))
            d.rectangle((0, 196, S, 236), fill=(168, 64, 42))
            for x in range(18, S, 64):
                rivet(d, x, 22, 3, (170, 168, 160))
                rivet(d, x, S - 104, 3, (170, 168, 160))
        # road grime + rust streaks
        rnd = random.Random(512 if van else 731)
        for _ in range(26):
            x = rnd.randrange(14, S - 14); y = rnd.randrange(220, S - 16)
            d.line((x, y, x + rnd.randint(-3, 3), y + rnd.randint(10, 42)), fill=(104, 82, 58), width=rnd.randint(1, 3))
        return modulate(grain(img, 5, 0.2, 15), fbm(131 if van else 137), 0.22)
    raise ValueError('unknown preset ' + preset)


# --------------------------------------------------------------------------- material properties
ALPHA_USE = re.compile(
    r'glass|window|decal|graffiti|powershield|billboard|sign|banner|poster|sticker|overlay|paintswatch|'
    r'vending|chiller|warehousedoor|storefront_template|ceilingtileframe|fence|grate|gate|rail|truss|'
    r'chain|mesh|alpha|cagebulb|storefrontlight|metalpanel010|metalpanel011|metalpanel014|plasticcrate|'
    r'prison_objects005|security_screens', re.I)
NO_ALPHA = {'materials/parking_lot/puddlefloor', 'materials/parking_lot/ceilingtilea_light',
            'materials/models/props_interiors/sinkkitchen01a', 'materials/metal/metalwall031a'}
HIDDEN = {'materials/tools/toolsnodraw', 'materials/tools/toolsinvisible'}
HERO = re.compile(r'parking_lot/(concretefloor_parking|concrete_pillar_parking|concretefloor_warehouse|'
                  r'puddlefloor|ceilingtilea_light|billboard|storebillboard|salebanner|storefront_1|store_logo)|'
                  r'storefront_template|billboard|salebanner|storefront', re.I)


def props_for(key):
    k = key.lower()
    if key in HIDDEN:
        return dict(file=None, hidden=True, roughness=1.0, metalness=0.0, opacity=0.0,
                    emissive=None, emissiveIntensity=0.0)
    p = dict(roughness=0.88, metalness=0.0, opacity=1.0, emissive=None, emissiveIntensity=0.0)
    if re.search(r'glass|window', k) and 'storefront_template' not in k:
        p.update(roughness=0.08, metalness=0.05, opacity=0.42)
        if 'reflectiveglass' in k:
            p.update(roughness=0.04, metalness=0.25, opacity=0.55)
        if 'glasswindowbreak' in k:
            p.update(opacity=0.85)
    if 'reflectiveglass' in k:
        p.update(roughness=0.04, metalness=0.25, opacity=0.55)
    if 'storefront_template' in k:
        p.update(roughness=0.22, metalness=0.0)
    if 'puddlefloor' in k:
        p.update(roughness=0.2, metalness=0.06)
    if re.search(r'concrete|plaster|sheetrock|brick|cement|stone|rock|stucco', k):
        p.update(roughness=0.9, metalness=0.0)
    if 'parking_lot/concrete' in k:
        p.update(roughness=0.87, metalness=0.0)
    if re.search(r'metal|steel|iron|pipe|duct|vent|locker|grate|gate|rail|truss|hull|door', k):
        p.update(roughness=0.56, metalness=0.36)
    if re.search(r'metalhull|metalpipe|citadel_metal', k):
        p.update(roughness=0.5, metalness=0.45)
    if re.search(r'wood|timber|plank|pallet|crate', k):
        p.update(roughness=0.84, metalness=0.0)
    if re.search(r'tile/', k):
        p.update(roughness=0.5, metalness=0.04)
    if 'ceilingtilea' in k and 'light' not in k and 'frame' not in k:
        p.update(roughness=0.7, metalness=0.0)
    if 'ceilingtileframe' in k:
        p.update(roughness=0.4, metalness=0.1)
    if re.search(r'dirt|nature', k):
        p.update(roughness=0.95, metalness=0.0)
    if re.search(r'models/', k) and not re.search(r'metal|glass|door|rail|grate', k):
        p.update(roughness=0.76, metalness=0.1)
    if re.search(r'graffiti|overlay|paintswatch|decal|sticker|custommat/link', k):
        p.update(roughness=0.9, metalness=0.0)
    if re.search(r'paintswatch', k):
        p.update(roughness=0.48, metalness=0.22)
    # self-illuminated surfaces (from the original VMTs)
    if 'ceilingtilea_light' in k:
        p.update(roughness=0.45, emissive='#fff2cf', emissiveIntensity=1.25)
    if 'lights/storefrontlight' in k:
        p.update(roughness=0.4, emissive='#ffffff', emissiveIntensity=1.5)
    if 'vending' in k:
        p.update(roughness=0.5, emissive='#cfe2ff', emissiveIntensity=0.35)
    if 'powershield' in k:
        p.update(roughness=0.3, metalness=0.2, emissive='#3aa8ff', emissiveIntensity=0.7)
    if 'cagebulb' in k or 'prison_lamp' in k:
        p.update(roughness=0.6, emissive='#ffe6b0', emissiveIntensity=1.2)
    if 'plasticexitsign' in k:
        p.update(roughness=0.5, emissive='#35d07a', emissiveIntensity=0.65)
    if re.search(r'parking_lot/billboard|storebillboard|salebanner|storefront_1|store_logo|billboard6|billboard7|billboard8|billboard9|billboard10', k):
        p.update(roughness=0.55, emissive='#ffffff', emissiveIntensity=0.16)
    if 'billboardoff' in k:
        p.update(roughness=0.55, emissive=None, emissiveIntensity=0.0)
    if 'servers_disp' in k or 'security_screens' in k:
        p.update(roughness=0.45, metalness=0.15, emissive='#5fb8ff', emissiveIntensity=0.32)
    if 'combine_button' in k:
        p.update(roughness=0.5, metalness=0.25, emissive='#ff4020', emissiveIntensity=0.25)
    return p


BLEND_RE = re.compile(r'glass|window|decal|storefront|sign|banner|billboard|powershield', re.I)
ALPHA_TEST_RE = re.compile(r'fence|grate|rail|truss|gate|chain|mesh|alpha', re.I)


def safe_name(key):
    r = key.replace('materials/', '')
    if r == '?.vmt':
        return 'default_gray'
    r = r.replace('~4_v0Aqtg/', 'x_window_').replace('~NOyTYmKw/', 'x_cabinet_')
    r = re.sub(r'[^a-zA-Z0-9]+', '_', r).strip('_').lower()
    return r


def avg_color(im):
    small = im.convert('RGBA').resize((24, 24), Image.Resampling.BILINEAR)
    px = list(small.getdata())
    acc = [0, 0, 0]
    n = 0
    for r, g, b, a in px:
        if a < 110:
            continue
        acc[0] += r; acc[1] += g; acc[2] += b; n += 1
    if not n:
        return '#808080'
    return '#%02x%02x%02x' % tuple(min(255, int(round(c / n))) for c in acc)


# --------------------------------------------------------------------------- main
def main():
    sources = json.load(open(SOURCES))
    gltf = json.load(open(GLTF))
    names = sorted(set(m.get('name', '') for m in gltf['materials']))
    os.makedirs(OUT, exist_ok=True)
    manifest = {}
    counts = {'original_map': 0, 'original_source': 0, 'substitute': 0, 'procedural': 0}
    used_files = set()
    for key in names:
        s = sources[key]
        p = props_for(key)
        if 'proc' in s:
            im = proc_texture(s['proc'])
            alpha = False
            counts['procedural'] += 1
            avg = avg_color(im)
        else:
            path = os.path.join(VTF_ROOT, s['vtf'])
            rgba = read_vtf(path)
            w, h = rgba.size
            has_alpha = False
            if not key in NO_ALPHA and ALPHA_USE.search(key):
                a = rgba.getchannel('A')
                hist = a.histogram()
                frac = sum(hist[:200]) / (w * h)
                if frac > 0.004:
                    has_alpha = True
            im = rgba if has_alpha else rgba.convert('RGB')
            # size: keep hero surfaces up to 1024, everything else 512
            limit = 1024 if HERO.search(key) else 512
            if max(w, h) > limit:
                sc = limit / float(max(w, h))
                nw, nh = max(1, int(round(w * sc))), max(1, int(round(h * sc)))
                im = im.resize((nw, nh), Image.Resampling.LANCZOS)
            alpha = has_alpha
            avg = avg_color(im)
            if s.get('via'):
                counts['substitute'] += 1
            elif s.get('from') == 'gm_mallparking':
                counts['original_map'] += 1
            else:
                counts['original_source'] += 1
        base = safe_name(key)
        fname = base + ('.png' if alpha else '.jpg')
        out = os.path.join(OUT, fname)
        if alpha:
            im.save(out, 'PNG', compress_level=7)
        else:
            im.convert('RGB').save(out, 'JPEG', quality=86, optimize=True)
        used_files.add(fname)
        ent = {
            'file': fname,
            'color': avg,
            'roughness': round(p['roughness'], 2),
            'metalness': round(p['metalness'], 2),
            'opacity': round(p['opacity'], 2),
            'emissive': p['emissive'],
            'emissiveIntensity': round(p['emissiveIntensity'], 2),
        }
        if p.get('hidden'):
            ent['hidden'] = True
        # PNG alpha textures: force BLEND when the converter regex would not catch the key
        if alpha and ent['opacity'] >= 1.0 and not BLEND_RE.search(key) and not ALPHA_TEST_RE.search(key):
            ent['opacity'] = 0.99
        manifest[key] = ent
        if s.get('proc'):
            manifest[key]['procedural'] = True
        if s.get('via'):
            manifest[key]['via'] = s['via']
        elif s.get('vtf'):
            manifest[key]['source'] = s['vtf']
    # drop orphan files from older runs
    for f in os.listdir(OUT):
        if f in ('manifest.json', 'README.md', 'contact_sheet.jpg'):
            continue
        if f.lower().endswith(('.jpg', '.jpeg', '.png')) and f not in used_files:
            os.remove(os.path.join(OUT, f))
    json.dump(manifest, open(os.path.join(OUT, 'manifest.json'), 'w'), indent=1, sort_keys=True)
    # contact sheet
    files = sorted(used_files)
    cell, cols = 128, 15
    rows = (len(files) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * cell, rows * (cell + 14)), (18, 18, 18))
    d = ImageDraw.Draw(sheet)
    for i, f in enumerate(files):
        im = Image.open(os.path.join(OUT, f)).convert('RGB')
        im.thumbnail((cell - 4, cell - 4))
        x = (i % cols) * cell + 2
        y = (i // cols) * (cell + 14) + 2
        sheet.paste(im, (x, y))
        d.text((x, y + cell - 10), f.rsplit('.', 1)[0][:20], fill=(220, 220, 220))
    sheet.save(os.path.join(OUT, 'contact_sheet.jpg'), quality=82)
    total = sum(os.path.getsize(os.path.join(OUT, f)) for f in used_files)
    readme = f"""# gm_mallparking textures (original Source-engine set)

Built by `tools/mallparking-textures/build_textures.py` from `sources.json` (225 gltf material names).

- **{counts['original_map']}** original textures from the gm_mallparking texture pack (parking_lot, plaster, tile, decals, graffiti, props, billboards, signs...).
- **{counts['original_source']}** original stock Source textures (Half-Life 2 / CS:S / CS:GO) from the Garry's Mod content repository `IamMykytko/GarrysMod-Additional-Content` (concrete, metal doors/walls, wood, glass, tile, crates, storefront templates...).
- **{counts['substitute']}** materials that had no exact original file use the closest original texture (recorded in `manifest.json` as `via`).
- **{counts['procedural']}** prop materials with no public original use a generated texture (marked `procedural: true` in the manifest).

`manifest.json` maps every gltf material name to:

| field | meaning |
| --- | --- |
| `file` | texture filename in this folder, or `null` for hidden materials |
| `color` | average colour of the texture as `#rrggbb` (fallback / informational; textures are already coloured) |
| `roughness`, `metalness` | PBR factors (0..1); concrete/asphalt are matte, metal is only moderately metallic |
| `opacity` | 1 = opaque; < 1 = alpha blend (glass, decals, fences, cut-out signs) |
| `emissive` | `#rrggbb` or `null`; `emissiveIntensity` 0..1 |
| `hidden` | `true` for `toolsnodraw` / `toolsinvisible` (skip or hide those faces) |
| `source` / `via` | the original VTF file used (relative to `import/mallparking/textures/vtf/`) |

## How the GLB converter uses it

1. `manifest[key]` (key = full gltf material name, e.g. `materials/parking_lot/concretefloor_parking`).
2. `hidden` -> drop/hide the primitive.
3. Otherwise `file` is the baseColor texture (sRGB), material colour white, `roughness`/`metalness` from the manifest.
4. `.png` textures carry alpha. Fence/grate/rail/truss/gate/chain/mesh keys are alpha-tested (MASK 0.35); glass, storefront, decals, signs and any material with `opacity < 1` blend (BLEND). Glass uses `opacity` 0.42 (0.55 for reflective glass, 0.85 for broken glass).
5. `emissive` + `emissiveIntensity`: light tiles, fluorescent fixtures, lamps, exit signs, vending machines, billboards, security/server screens.

All {len(files)} textures total **{total / 1e6:.1f} MB** (JPG quality 86, PNG for alpha). Hero surfaces (parking floors, pillar, ceiling light, billboards, storefronts) keep up to 1024 px; the rest are 512 px. The VTF sources are kept in `import/mallparking/textures/vtf/` so the build is reproducible offline.
"""
    open(os.path.join(OUT, 'README.md'), 'w').write(readme)
    os.makedirs(MIRROR, exist_ok=True)
    json.dump(manifest, open(os.path.join(MIRROR, 'manifest.json'), 'w'), indent=1, sort_keys=True)
    open(os.path.join(MIRROR, 'README.md'), 'w').write('> **NEW MANIFEST READY** - mp-assets: rebuild `public/models/mallparking.glb` with `node tools/mallparking/convert.mjs` to embed this original-texture set.\n\n' + readme)
    Image.open(os.path.join(OUT, 'contact_sheet.jpg')).save(os.path.join(MIRROR, 'contact_sheet.jpg'))
    print('materials', len(manifest), counts, 'files', len(files), 'total MB', round(total / 1e6, 2))
    alphas = sum(1 for v in manifest.values() if v['file'] and v['file'].endswith('.png'))
    print('png alpha', alphas, 'jpg', len(files) - alphas)


if __name__ == '__main__':
    main()
