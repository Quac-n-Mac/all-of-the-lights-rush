#!/usr/bin/env python3
"""Procedural texture set for the imported gm_mallparking map.

The Sketchfab gltf (import/mallparking/gltf/untitled.gltf) has 225 materials whose
image files are missing.  This script classifies every material by its Source-engine
path, paints a seamless 512x512 texture for each family (PIL only, no numpy), and
writes public/models/mallparking/textures/manifest.json.

Manifest entry: material name -> { file, color, roughness, metalness, opacity,
emissive, emissiveIntensity }.  `file` is relative to this folder and is already
coloured; `color` is the average colour (fallback / informational).
"""
import json
import math
import os
import random

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
GLTF = os.path.join(ROOT, 'import', 'mallparking', 'gltf', 'untitled.gltf')
OUT = os.path.join(ROOT, 'public', 'models', 'mallparking', 'textures')
os.makedirs(OUT, exist_ok=True)
S = 512


# --------------------------------------------------------------------------- helpers
def hexrgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def rgbhex(c):
    return '#%02x%02x%02x' % tuple(max(0, min(255, int(round(v)))) for v in c[:3])


def base_img(color):
    return Image.new('RGB', (S, S), color)


def pnoise(cells, seed):
    """Seamless smooth value noise: low-res random grid tiled 3x3, bicubic, centre crop."""
    rnd = random.Random(seed)
    small = Image.new('L', (cells, cells))
    small.putdata([rnd.randrange(256) for _ in range(cells * cells)])
    big = Image.new('L', (cells * 3, cells * 3))
    for dy in range(3):
        for dx in range(3):
            big.paste(small, (dx * cells, dy * cells))
    big = big.resize((S * 3, S * 3), Image.Resampling.BICUBIC)
    return big.crop((S, S, S * 2, S * 2))


def fbm(seed, layers=((3, 0.5), (10, 0.3), (30, 0.2))):
    acc = Image.new('L', (S, S), 128)
    for i, (cells, w) in enumerate(layers):
        acc = Image.blend(acc, pnoise(cells, seed + i * 101), w)
    return acc


def modulate(img, noise, strength=0.3):
    lut = [max(0, min(255, int(255 * (1 - strength + strength * 2 * i / 255.0)))) for i in range(256)]
    return ImageChops.multiply(img, noise.point(lut).convert('RGB'))


def grain(img, sigma=10, alpha=0.25):
    n = Image.effect_noise(img.size, sigma).convert('RGB')
    delta = ImageChops.subtract(n, Image.new('RGB', img.size, (128, 128, 128)))
    return Image.blend(img, ImageChops.add(img, delta), alpha)


def wline(d, x1, y1, x2, y2, fill, width=1):
    for dx in (-S, 0, S):
        for dy in (-S, 0, S):
            d.line((x1 + dx, y1 + dy, x2 + dx, y2 + dy), fill=fill, width=width)


def wrect(d, x1, y1, x2, y2, fill=None, outline=None, width=1):
    for dx in (-S, 0, S):
        for dy in (-S, 0, S):
            d.rectangle((x1 + dx, y1 + dy, x2 + dx, y2 + dy), fill=fill, outline=outline, width=width)


def font(size):
    return ImageFont.load_default(size)


def text_center(d, box, text, size, fill, stroke=0, stroke_fill=None):
    f = font(size)
    x1, y1, x2, y2 = box
    bb = d.textbbox((0, 0), text, font=f, stroke_width=stroke)
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    x = x1 + (x2 - x1 - tw) / 2 - bb[0]
    y = y1 + (y2 - y1 - th) / 2 - bb[1]
    d.text((x, y), text, font=f, fill=fill, stroke_width=stroke, stroke_fill=stroke_fill)


def avg_hex(img):
    small = img.convert('RGB').resize((1, 1), Image.Resampling.BOX)
    return rgbhex(small.getpixel((0, 0)))


# --------------------------------------------------------------------------- architecture
def gen_concrete(seed, base='#9b9a94', seams=True, stains=0.4, joints=False, cracks=False, wet=False):
    b = hexrgb(base)
    img = base_img(b)
    img = modulate(img, fbm(seed, ((3, 0.5), (10, 0.3), (30, 0.2))), 0.20)
    img = modulate(img, pnoise(96, seed + 7), 0.06)
    img = grain(img, 12, 0.22)
    d = ImageDraw.Draw(img, 'RGBA')
    dark = tuple(int(c * 0.62) for c in b) + (150,)
    light = tuple(min(255, int(c * 1.18)) for c in b) + (110,)
    if seams:
        for x in range(0, S, 128):
            wline(d, x, 0, x, S, dark, 3)
            wline(d, x + 3, 0, x + 3, S, light, 1)
        for y in range(0, S, 256):
            wline(d, 0, y, S, y, dark, 2)
    if joints:
        for x in range(0, S, 256):
            wline(d, x, 0, x, S, dark, 4)
            wline(d, x + 4, 0, x + 4, S, light, 1)
        for y in range(0, S, 256):
            wline(d, 0, y, S, y, dark, 4)
            wline(d, 0, y + 4, S, y + 4, light, 1)
    rnd = random.Random(seed + 31)
    for _ in range(int(14 * stains)):
        x = rnd.randrange(S); y = rnd.randrange(S); w = rnd.randrange(10, 50); h = rnd.randrange(30, 160)
        c = (rnd.randrange(30, 70), rnd.randrange(30, 65), rnd.randrange(25, 55), rnd.randrange(14, 40))
        wrect(d, x, y, x + w, y + h, fill=c)
    for _ in range(60):
        x = rnd.randrange(S); y = rnd.randrange(S); r = rnd.randrange(1, 4)
        d.ellipse((x - r, y - r, x + r, y + r), fill=(40, 40, 38, rnd.randrange(40, 110)))
    if cracks:
        for _ in range(4):
            x = rnd.randrange(S); y = rnd.randrange(S)
            pts = [(x, y)]
            for _ in range(8):
                x += rnd.randrange(-28, 29); y += rnd.randrange(10, 40)
                pts.append((x, y))
            for i in range(len(pts) - 1):
                wline(d, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], (35, 35, 34, 150), 2)
    if wet:
        for _ in range(5):
            x = rnd.randrange(S); y = rnd.randrange(S); rx = rnd.randrange(40, 110); ry = rnd.randrange(25, 70)
            d.ellipse((x - rx, y - ry, x + rx, y + ry), fill=(20, 24, 28, 60))
    return img


def gen_asphalt(seed, base='#3c3c3e', lines=False):
    b = hexrgb(base)
    img = base_img(b)
    img = modulate(img, fbm(seed, ((4, 0.5), (14, 0.3), (48, 0.2))), 0.25)
    img = grain(img, 42, 0.55)
    d = ImageDraw.Draw(img, 'RGBA')
    rnd = random.Random(seed + 5)
    for _ in range(8):
        x = rnd.randrange(S); y = rnd.randrange(S); rx = rnd.randrange(30, 90); ry = rnd.randrange(20, 60)
        d.ellipse((x - rx, y - ry, x + rx, y + ry), fill=(18, 18, 20, 45))
    if lines:
        for x in range(0, S, 128):
            wline(d, x, 0, x, S, (210, 205, 190, 120), 6)
        wline(d, 0, 0, S, 0, (210, 205, 190, 110), 6)
        wline(d, 0, S // 2, S, S // 2, (210, 205, 190, 110), 6)
    return img


def gen_painted(seed, base='#b9b4a4'):
    b = hexrgb(base)
    img = base_img(b)
    img = modulate(img, fbm(seed, ((4, 0.5), (12, 0.3), (36, 0.2))), 0.14)
    img = grain(img, 10, 0.18)
    d = ImageDraw.Draw(img, 'RGBA')
    rnd = random.Random(seed + 9)
    for _ in range(26):
        x = rnd.randrange(S); y = rnd.randrange(S); ln = rnd.randrange(20, 90); a = rnd.uniform(-0.4, 0.4)
        wline(d, x, y, x + ln, y + ln * a, (60, 58, 54, rnd.randrange(20, 60)), rnd.randrange(1, 3))
    for _ in range(18):
        x = rnd.randrange(S); y = rnd.randrange(S); r = rnd.randrange(2, 7)
        d.ellipse((x - r, y - r, x + r, y + r), fill=(120, 118, 112, 200))
    return img


def gen_pillar(seed):
    img = gen_concrete(seed, '#9a9892', seams=False, stains=0.5)
    d = ImageDraw.Draw(img, 'RGBA')
    # worn yellow paint band across the middle
    d.rectangle((0, 200, S, 312), fill=(214, 168, 40, 235))
    d.rectangle((0, 200, S, 208), fill=(60, 56, 40, 160))
    d.rectangle((0, 304, S, 312), fill=(60, 56, 40, 160))
    rnd = random.Random(seed + 4)
    for _ in range(40):
        x = rnd.randrange(S); y = rnd.randrange(200, 312); r = rnd.randrange(2, 9)
        d.ellipse((x - r, y - r, x + r, y + r), fill=(150, 148, 140, rnd.randrange(80, 180)))
    return img


def gen_metal_panel(seed, base='#7d858a', seams=128, rust=0.2, rivets=True):
    b = hexrgb(base)
    img = base_img(b)
    img = modulate(img, fbm(seed, ((4, 0.5), (12, 0.3), (40, 0.2))), 0.14)
    img = grain(img, 8, 0.16)
    d = ImageDraw.Draw(img, 'RGBA')
    rnd = random.Random(seed + 3)
    darkc = tuple(int(c * 0.55) for c in b) + (190,)
    lightc = tuple(min(255, int(c * 1.25)) for c in b) + (150,)
    for x in range(0, S, seams):
        wline(d, x, 0, x, S, darkc, 3)
        wline(d, x + 3, 0, x + 3, S, lightc, 1)
    for y in range(0, S, seams * 2):
        wline(d, 0, y, S, y, darkc, 2)
    if rivets:
        for x in range(0, S, seams):
            for y in range(16, S, 64):
                for ox in (-10, 10):
                    d.ellipse((x + ox - 3, y - 3, x + ox + 3, y + 3), fill=lightc)
                    d.ellipse((x + ox - 2, y - 2, x + ox + 2, y + 2), fill=darkc)
    for _ in range(30):
        x = rnd.randrange(S); y = rnd.randrange(S); ln = rnd.randrange(15, 70); a = rnd.uniform(-0.5, 0.5)
        wline(d, x, y, x + ln, y + ln * a, (235, 238, 240, rnd.randrange(25, 70)), 1)
    for _ in range(int(10 * rust)):
        x = rnd.randrange(S); y = rnd.randrange(S); w = rnd.randrange(4, 14); h = rnd.randrange(30, 110)
        wrect(d, x, y, x + w, y + h, fill=(120, 70, 35, rnd.randrange(25, 65)))
    return img


def gen_metal_door(seed, base='#6f7f86'):
    b = hexrgb(base)
    img = base_img(b)
    img = modulate(img, fbm(seed, ((4, 0.5), (14, 0.3), (40, 0.2))), 0.14)
    img = grain(img, 8, 0.15)
    d = ImageDraw.Draw(img, 'RGBA')
    darkc = tuple(int(c * 0.55) for c in b) + (200,)
    lightc = tuple(min(255, int(c * 1.22)) for c in b) + (160,)
    for (x1, y1, x2, y2) in [(64, 48, 448, 224), (64, 256, 448, 432)]:
        d.rectangle((x1, y1, x2, y2), outline=darkc, width=5)
        d.rectangle((x1 + 5, y1 + 5, x2 - 5, y2 - 5), outline=lightc, width=2)
    d.rectangle((0, 448, S, S), fill=(90, 92, 94, 220))
    d.line((0, 448, S, 448), fill=darkc, width=3)
    rnd = random.Random(seed + 4)
    for _ in range(22):
        x = rnd.randrange(S); y = rnd.randrange(S); ln = rnd.randrange(15, 60); a = rnd.uniform(-0.4, 0.4)
        wline(d, x, y, x + ln, y + ln * a, (230, 232, 235, rnd.randrange(20, 60)), 1)
    return img


def gen_galv(seed, base='#a9aeb1', ribs='h', step=32, rust=0.12):
    b = hexrgb(base)
    img = base_img(b)
    img = modulate(img, fbm(seed, ((4, 0.5), (14, 0.3), (48, 0.2))), 0.12)
    img = grain(img, 8, 0.14)
    d = ImageDraw.Draw(img, 'RGBA')
    darkc = tuple(int(c * 0.62) for c in b) + (170,)
    lightc = tuple(min(255, int(c * 1.2)) for c in b) + (150,)
    if ribs == 'h':
        for y in range(0, S, step):
            wline(d, 0, y, S, y, darkc, 3)
            wline(d, 0, y + 3, S, y + 3, lightc, 1)
    elif ribs == 'v':
        for x in range(0, S, step):
            wline(d, x, 0, x, S, darkc, 3)
            wline(d, x + 3, 0, x + 3, S, lightc, 1)
    rnd = random.Random(seed + 6)
    for _ in range(int(8 * rust)):
        x = rnd.randrange(S); y = rnd.randrange(S); w = rnd.randrange(4, 12); h = rnd.randrange(20, 80)
        wrect(d, x, y, x + w, y + h, fill=(120, 72, 38, rnd.randrange(20, 55)))
    return img


def gen_diamond(seed, base='#8b9094'):
    b = hexrgb(base)
    img = base_img(b)
    img = modulate(img, fbm(seed, ((4, 0.5), (16, 0.3), (48, 0.2))), 0.12)
    d = ImageDraw.Draw(img, 'RGBA')
    lightc = tuple(min(255, int(c * 1.35)) for c in b) + (200,)
    darkc = tuple(int(c * 0.5) for c in b) + (180,)
    for gy in range(0, S, 32):
        for gx in range(0, S, 64):
            ox = 32 if (gy // 32) % 2 else 0
            x = (gx + ox) % S; y = gy
            for (dx, dy) in ((0, 0), (0, S), (S, 0), (-S, 0), (0, -S)):
                d.line((x + dx - 8, y + dy, x + dx + 8, y + dy), fill=lightc, width=4)
                d.line((x + dx, y + dy - 8, x + dx, y + dy + 8), fill=darkc, width=3)
    return img


def gen_grate(seed, base='#5a5e62'):
    b = hexrgb(base)
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    lightc = tuple(min(255, int(c * 1.3)) for c in b) + (255,)
    darkc = tuple(int(c * 0.7) for c in b) + (255,)
    for x in range(0, S, 32):
        d.rectangle((x, 0, x + 9, S), fill=b + (255,))
        d.line((x, 0, x, S), fill=lightc, width=2)
        d.line((x + 9, 0, x + 9, S), fill=darkc, width=2)
    for y in range(0, S, 64):
        d.rectangle((0, y, S, y + 7), fill=b + (255,))
        d.line((0, y, S, y), fill=lightc, width=2)
    return img


def gen_rail(seed, base='#8a8f93'):
    b = hexrgb(base)
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    lightc = tuple(min(255, int(c * 1.3)) for c in b) + (255,)
    for x in range(0, S, 128):
        d.rectangle((x, 0, x + 14, S), fill=b + (255,))
        d.line((x, 0, x, S), fill=lightc, width=2)
    for y in (24, S - 40):
        d.rectangle((0, y, S, y + 16), fill=b + (255,))
        d.line((0, y, S, y), fill=lightc, width=2)
    return img


def gen_fence(seed, base='#8f9498'):
    b = hexrgb(base)
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    step = 32
    for i in range(-S, S * 2, step):
        wline(d, i, 0, i + S, S, b + (255,), 3)
        wline(d, i, 0, i - S, S, b + (255,), 3)
    for x in range(0, S, 256):
        d.rectangle((x, 0, x + 10, S), fill=(110, 114, 118, 255))
    return img


def gen_truss(seed, base='#7d8286'):
    b = hexrgb(base)
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    for y in (0, S - 18):
        d.rectangle((0, y, S, y + 18), fill=b + (255,))
    for x in (0, S - 18):
        d.rectangle((x, 0, x + 18, S), fill=b + (255,))
    for i in range(0, S, 128):
        wline(d, i, 0, i + 128, S, b + (255,), 12)
        wline(d, i + 128, 0, i, S, b + (255,), 12)
    return img


def gen_glass(seed, base='#a9c6d2', alpha=0.35, broken=False):
    b = hexrgb(base)
    img = Image.new('RGBA', (S, S), b + (int(255 * alpha),))
    d = ImageDraw.Draw(img, 'RGBA')
    rnd = random.Random(seed)
    for _ in range(18):
        x = rnd.randrange(S); y = rnd.randrange(S); ln = rnd.randrange(60, 200)
        d.line((x, y, x + ln, y - ln * 0.4), fill=(255, 255, 255, rnd.randrange(10, 35)), width=rnd.randrange(2, 8))
    if broken:
        for _ in range(6):
            x = rnd.randrange(S); y = rnd.randrange(S)
            for _ in range(4):
                nx = x + rnd.randrange(-90, 90); ny = y + rnd.randrange(-90, 90)
                d.line((x, y, nx, ny), fill=(240, 248, 255, 190), width=2)
                x, y = nx, ny
    return img


def gen_storefront(seed):
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rectangle((0, 0, S, S), fill=(150, 175, 185, 120))
    frame = (52, 56, 60, 255)
    for x in (0, S // 2 - 8, S - 16):
        d.rectangle((x, 0, x + 16, S), fill=frame)
    for y in (0, S // 2 - 8, S - 16):
        d.rectangle((0, y, S, y + 16), fill=frame)
    d.rectangle((0, 0, S, 56), fill=(40, 44, 48, 255))
    d.rectangle((16, 12, S - 16, 44), fill=(190, 160, 80, 255))
    rnd = random.Random(seed)
    for _ in range(10):
        x = rnd.randrange(S); y = rnd.randrange(S); ln = rnd.randrange(40, 140)
        d.line((x, y, x + ln, y - ln * 0.5), fill=(255, 255, 255, 30), width=4)
    return img


def gen_wood(seed, base='#7a5a3a', kind='wall'):
    b = hexrgb(base)
    img = base_img(b)
    img = modulate(img, fbm(seed, ((3, 0.5), (10, 0.3), (40, 0.2))), 0.18)
    d = ImageDraw.Draw(img, 'RGBA')
    rnd = random.Random(seed + 2)
    darkc = tuple(int(c * 0.55) for c in b) + (200,)
    lightc = tuple(min(255, int(c * 1.22)) for c in b) + (120,)
    if kind == 'wall':
        for x in range(0, S, 64):
            wline(d, x, 0, x, S, darkc, 3)
            wline(d, x + 3, 0, x + 3, S, lightc, 1)
        for _ in range(90):
            x = rnd.randrange(S); y = rnd.randrange(S); ln = rnd.randrange(20, 90)
            wline(d, x, y, x, y + ln, (60, 40, 22, rnd.randrange(25, 70)), 1)
    elif kind == 'floor':
        for y in range(0, S, 64):
            wline(d, 0, y, S, y, darkc, 3)
            wline(d, 0, y + 3, S, y + 3, lightc, 1)
        for row, y in enumerate(range(0, S, 64)):
            off = 128 if row % 2 else 0
            for x in range(off, S, 256):
                wline(d, x, y, x, y + 64, darkc, 2)
        for _ in range(70):
            x = rnd.randrange(S); y = rnd.randrange(S); ln = rnd.randrange(20, 90)
            wline(d, x, y, x + ln, y, (60, 40, 22, rnd.randrange(25, 70)), 1)
    elif kind == 'door':
        for (x1, y1, x2, y2) in [(56, 40, 456, 232), (56, 264, 456, 472)]:
            d.rectangle((x1, y1, x2, y2), outline=darkc, width=6)
            d.rectangle((x1 + 8, y1 + 8, x2 - 8, y2 - 8), outline=lightc, width=2)
        for _ in range(50):
            x = rnd.randrange(S); y = rnd.randrange(S); ln = rnd.randrange(20, 80)
            wline(d, x, y, x, y + ln, (60, 40, 22, rnd.randrange(25, 60)), 1)
    elif kind == 'shelf':
        for y in range(0, S, 128):
            wline(d, 0, y, S, y, darkc, 3)
        for _ in range(60):
            x = rnd.randrange(S); y = rnd.randrange(S); ln = rnd.randrange(30, 120)
            wline(d, x, y, x + ln, y, (90, 62, 34, rnd.randrange(25, 60)), 1)
    elif kind == 'crate':
        for y in range(0, S, 64):
            wline(d, 0, y, S, y, darkc, 3)
        frame = tuple(int(c * 0.82) for c in b) + (255,)
        for x in (0, S - 28):
            d.rectangle((x, 0, x + 28, S), fill=frame)
        d.rectangle((0, 0, S, 28), fill=frame)
        d.rectangle((0, S - 28, S, S), fill=frame)
        wline(d, 28, S - 28, S - 28, 28, darkc, 14)
        wline(d, 28, S - 28, S - 28, 28, lightc, 4)
        for (x, y) in [(14, 14), (S - 14, 14), (14, S - 14), (S - 14, S - 14)]:
            d.ellipse((x - 5, y - 5, x + 5, y + 5), fill=(40, 40, 40, 255))
    return img


def gen_tile(seed, base='#d6d2c6', kind='wall'):
    b = hexrgb(base)
    img = base_img(b)
    d = ImageDraw.Draw(img, 'RGBA')
    rnd = random.Random(seed)
    if kind == 'wall':
        ts = 64
        for ty in range(0, S, ts):
            for tx in range(0, S, ts):
                v = rnd.randrange(-12, 13)
                c = tuple(max(0, min(255, ch + v)) for ch in b)
                d.rectangle((tx, ty, tx + ts - 1, ty + ts - 1), fill=c + (255,))
        for x in range(0, S, ts):
            wline(d, x, 0, x, S, (120, 116, 108, 220), 3)
        for y in range(0, S, ts):
            wline(d, 0, y, S, y, (120, 116, 108, 220), 3)
    else:
        ts = 128
        c2 = tuple(max(0, int(ch * 0.72)) for ch in b)
        for ty in range(0, S, ts):
            for tx in range(0, S, ts):
                c = b if ((tx // ts + ty // ts) % 2 == 0) else c2
                v = rnd.randrange(-8, 9)
                c = tuple(max(0, min(255, ch + v)) for ch in c)
                d.rectangle((tx, ty, tx + ts - 1, ty + ts - 1), fill=c + (255,))
        for x in range(0, S, ts):
            wline(d, x, 0, x, S, (70, 68, 64, 220), 3)
        for y in range(0, S, ts):
            wline(d, 0, y, S, y, (70, 68, 64, 220), 3)
    img = modulate(img, fbm(seed + 3, ((4, 0.5), (16, 0.3), (48, 0.2))), 0.10)
    img = grain(img, 8, 0.12)
    return img


def gen_ceiling_tile(seed, base='#d9d6cc', light=False):
    if light:
        img = Image.new('RGB', (S, S), (255, 250, 232))
        d = ImageDraw.Draw(img)
        for x in range(0, S, 128):
            d.line((x, 0, x, S), fill=(200, 196, 184), width=6)
        for y in range(0, S, 128):
            d.line((0, y, S, y), fill=(200, 196, 184), width=6)
        return img
    b = hexrgb(base)
    img = base_img(b)
    d = ImageDraw.Draw(img, 'RGBA')
    rnd = random.Random(seed)
    ts = 128
    for ty in range(0, S, ts):
        for tx in range(0, S, ts):
            v = rnd.randrange(-8, 9)
            c = tuple(max(0, min(255, ch + v)) for ch in b)
            d.rectangle((tx, ty, tx + ts - 1, ty + ts - 1), fill=c + (255,))
            for _ in range(120):
                x = tx + rnd.randrange(6, ts - 6); y = ty + rnd.randrange(6, ts - 6)
                d.point((x, y), fill=(150, 148, 140, 160))
    for x in range(0, S, ts):
        wline(d, x, 0, x, S, (140, 138, 130, 230), 4)
    for y in range(0, S, ts):
        wline(d, 0, y, S, y, (140, 138, 130, 230), 4)
    return img


def gen_plaster(seed, base='#cfc8b8'):
    b = hexrgb(base)
    img = base_img(b)
    img = modulate(img, fbm(seed, ((3, 0.5), (10, 0.3), (30, 0.2))), 0.16)
    img = grain(img, 10, 0.16)
    d = ImageDraw.Draw(img, 'RGBA')
    rnd = random.Random(seed + 8)
    for _ in range(10):
        x = rnd.randrange(S); y = rnd.randrange(S); rx = rnd.randrange(30, 90); ry = rnd.randrange(20, 70)
        d.ellipse((x - rx, y - ry, x + rx, y + ry), fill=(120, 105, 80, rnd.randrange(12, 34)))
    for _ in range(5):
        x = rnd.randrange(S); y = rnd.randrange(S)
        pts = [(x, y)]
        for _ in range(6):
            x += rnd.randrange(-20, 21); y += rnd.randrange(10, 36)
            pts.append((x, y))
        for i in range(len(pts) - 1):
            wline(d, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], (110, 100, 88, 120), 1)
    return img


def gen_brick(seed, base='#8a4a3a'):
    b = hexrgb(base)
    img = Image.new('RGB', (S, S), (150, 142, 130))
    d = ImageDraw.Draw(img, 'RGBA')
    rnd = random.Random(seed)
    bw, bh = 128, 64
    for row in range(S // bh):
        off = (bw // 2) if row % 2 else 0
        for col in range(-1, S // bw + 1):
            x = col * bw + off; y = row * bh
            v = rnd.randrange(-18, 19)
            c = tuple(max(0, min(255, ch + v)) for ch in b)
            d.rectangle((x + 4, y + 4, x + bw - 4, y + bh - 4), fill=c + (255,))
    img = modulate(img, fbm(seed + 2, ((4, 0.5), (14, 0.3), (40, 0.2))), 0.14)
    img = grain(img, 12, 0.2)
    return img


def gen_dirt(seed, base='#6a5a44'):
    b = hexrgb(base)
    img = base_img(b)
    img = modulate(img, fbm(seed, ((3, 0.5), (10, 0.3), (36, 0.2))), 0.28)
    img = grain(img, 30, 0.4)
    d = ImageDraw.Draw(img, 'RGBA')
    rnd = random.Random(seed + 1)
    for _ in range(120):
        x = rnd.randrange(S); y = rnd.randrange(S); r = rnd.randrange(1, 5)
        c = rnd.randrange(70, 150)
        d.ellipse((x - r, y - r, x + r, y + r), fill=(c, c - 10, c - 25, 180))
    return img


def gen_dev_grid(seed):
    img = Image.new('RGB', (S, S), (40, 40, 40))
    d = ImageDraw.Draw(img)
    cols = [(220, 60, 50), (60, 180, 80), (60, 100, 220), (230, 200, 60), (200, 80, 200), (60, 200, 200)]
    ts = 64
    for ty in range(0, S, ts):
        for tx in range(0, S, ts):
            c = cols[((tx // ts) + (ty // ts)) % len(cols)]
            d.rectangle((tx + 2, ty + 2, tx + ts - 3, ty + ts - 3), fill=c)
    for x in range(0, S, ts):
        d.line((x, 0, x, S), fill=(20, 20, 20), width=3)
    for y in range(0, S, ts):
        d.line((0, y, S, y), fill=(20, 20, 20), width=3)
    return img


def gen_decal_stain(seed):
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    rnd = random.Random(seed)
    for _ in range(14):
        x = rnd.randrange(120, S - 120); y = rnd.randrange(120, S - 120)
        rx = rnd.randrange(30, 110); ry = rnd.randrange(30, 110)
        d.ellipse((x - rx, y - ry, x + rx, y + ry), fill=(96, 78, 52, rnd.randrange(30, 80)))
    return img.filter(ImageFilter.GaussianBlur(10))


def gen_decal_wire(seed):
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    rnd = random.Random(seed)
    x, y = 40, 80
    pts = [(x, y)]
    for _ in range(10):
        x += rnd.randrange(30, 60); y += rnd.randrange(-40, 50)
        pts.append((x, y))
    d.line(pts, fill=(24, 24, 26, 230), width=5)
    return img


def gen_graffiti(seed):
    img = Image.new('RGB', (S, S), (110, 110, 106))
    d = ImageDraw.Draw(img, 'RGBA')
    rnd = random.Random(seed)
    cols = [(230, 60, 120), (60, 200, 230), (250, 220, 60), (120, 230, 90), (240, 120, 40)]
    for _ in range(18):
        c = rnd.choice(cols)
        x = rnd.randrange(40, S - 40); y = rnd.randrange(40, S - 40)
        r = rnd.randrange(20, 80)
        d.ellipse((x - r, y - r // 2, x + r, y + r // 2), outline=c + (220,), width=rnd.randrange(6, 16))
    return img


def gen_powershield(seed):
    img = Image.new('RGB', (S, S), (20, 60, 110))
    d = ImageDraw.Draw(img, 'RGBA')
    for i in range(0, S, 32):
        d.line((i, 0, i + S, S), fill=(80, 200, 255, 120), width=3)
        d.line((i, S, i + S, 0), fill=(80, 200, 255, 120), width=3)
    return img.filter(ImageFilter.GaussianBlur(1))


# --------------------------------------------------------------------------- signs / parking lot
def gen_sign_guidance(seed):
    img = Image.new('RGB', (S, S), (26, 58, 112))
    d = ImageDraw.Draw(img)
    d.rectangle((10, 10, S - 10, S - 10), outline=(235, 238, 240), width=8)
    text_center(d, (20, 40, S - 20, 200), 'PARKING', 96, (245, 246, 248))
    text_center(d, (20, 220, S - 20, 320), 'LEVEL P1', 56, (255, 210, 70))
    # arrow
    d.line((120, 400, 380, 400), fill=(245, 246, 248), width=26)
    d.polygon([(380, 350), (460, 400), (380, 450)], fill=(245, 246, 248))
    return img


def gen_sign_warning(seed):
    img = Image.new('RGB', (S, S), (232, 192, 32))
    d = ImageDraw.Draw(img)
    d.rectangle((10, 10, S - 10, S - 10), outline=(20, 20, 20), width=14)
    text_center(d, (20, 50, S - 20, 220), 'DANGER', 104, (20, 20, 20))
    text_center(d, (20, 240, S - 20, 340), 'DO NOT ENTER', 54, (20, 20, 20))
    d.polygon([(256, 360), (330, 480), (182, 480)], outline=(20, 20, 20), fill=(20, 20, 20))
    text_center(d, (200, 390, 312, 470), '!', 70, (232, 192, 32))
    return img


def gen_billboard(seed, variant=0):
    palettes = [
        ((210, 60, 50), (250, 190, 60), 'SALE', '50% OFF'),
        ((30, 90, 170), (90, 200, 240), 'NEW', 'OPENING SOON'),
        ((40, 130, 80), (200, 230, 90), 'FRESH', 'EVERY DAY'),
        ((120, 50, 150), (240, 120, 200), 'MALL', 'LEVEL P1'),
        ((230, 120, 30), (250, 220, 80), 'DEALS', 'THIS WEEK'),
    ]
    c1, c2, t1, t2 = palettes[variant % len(palettes)]
    img = Image.new('RGB', (S, S), c1)
    d = ImageDraw.Draw(img)
    for y in range(S):
        t = y / S
        c = tuple(int(c1[i] * (1 - t) + c2[i] * t) for i in range(3))
        d.line((0, y, S, y), fill=c)
    d.rectangle((14, 14, S - 14, S - 14), outline=(250, 250, 250), width=10)
    text_center(d, (30, 60, S - 30, 260), t1, 120, (255, 255, 255), stroke=6, stroke_fill=(20, 20, 20))
    text_center(d, (30, 290, S - 30, 420), t2, 64, (255, 255, 255), stroke=4, stroke_fill=(20, 20, 20))
    return img


def gen_billboard_off(seed):
    img = Image.new('RGB', (S, S), (38, 40, 44))
    d = ImageDraw.Draw(img)
    d.rectangle((14, 14, S - 14, S - 14), outline=(70, 72, 76), width=10)
    d.rectangle((40, 40, S - 40, S - 40), fill=(28, 30, 34))
    return img


def gen_banner(seed):
    img = Image.new('RGB', (S, S), (170, 30, 34))
    d = ImageDraw.Draw(img)
    d.rectangle((0, 0, S, 40), fill=(120, 20, 24))
    d.rectangle((0, S - 40, S, S), fill=(120, 20, 24))
    text_center(d, (20, 60, S - 20, 250), 'SALE', 150, (255, 220, 70), stroke=6, stroke_fill=(60, 10, 10))
    text_center(d, (20, 280, S - 20, 420), 'UP TO 50% OFF', 56, (255, 245, 235))
    return img


def gen_apology(seed):
    img = Image.new('RGB', (S, S), (238, 236, 230))
    d = ImageDraw.Draw(img)
    d.rectangle((12, 12, S - 12, S - 12), outline=(40, 40, 44), width=8)
    text_center(d, (30, 60, S - 30, 200), 'SORRY', 110, (40, 40, 44))
    text_center(d, (30, 220, S - 30, 300), 'WE APOLOGIZE', 50, (40, 40, 44))
    text_center(d, (30, 310, S - 30, 390), 'FOR THE INCONVENIENCE', 34, (90, 90, 96))
    return img


def gen_sign_store(seed):
    img = Image.new('RGB', (S, S), (24, 74, 52))
    d = ImageDraw.Draw(img)
    d.rectangle((12, 12, S - 12, S - 12), outline=(230, 200, 110), width=8)
    text_center(d, (30, 80, S - 30, 260), 'MARKET', 110, (245, 240, 220))
    text_center(d, (30, 290, S - 30, 400), 'OPEN 24 H', 56, (230, 200, 110))
    return img


def gen_boards(seed):
    img = Image.new('RGB', (S, S), (150, 112, 66))
    img = modulate(img, fbm(seed, ((4, 0.5), (16, 0.3), (48, 0.2))), 0.18)
    d = ImageDraw.Draw(img, 'RGBA')
    rnd = random.Random(seed)
    for _ in range(14):
        x = rnd.randrange(20, S - 140); y = rnd.randrange(20, S - 120)
        w = rnd.randrange(70, 130); h = rnd.randrange(60, 110)
        c = rnd.choice([(240, 236, 220), (250, 230, 140), (200, 226, 240), (240, 200, 200)])
        d.rectangle((x, y, x + w, y + h), fill=c + (255,))
        for k in range(4):
            d.line((x + 8, y + 14 + k * 14, x + w - 8, y + 14 + k * 14), fill=(70, 70, 74, 160), width=2)
    d.rectangle((0, 0, S - 1, S - 1), outline=(90, 62, 34, 255), width=14)
    return img


def gen_chiller(seed):
    img = Image.new('RGB', (S, S), (225, 228, 230))
    d = ImageDraw.Draw(img)
    d.rectangle((0, 0, S, 70), fill=(40, 44, 50))
    text_center(d, (0, 8, S, 64), 'CHILLED DRINKS', 40, (240, 244, 248))
    d.rectangle((24, 86, S - 24, S - 24), fill=(120, 160, 175))
    rnd = random.Random(seed)
    for row in range(4):
        y = 110 + row * 92
        d.line((24, y + 74, S - 24, y + 74), fill=(210, 214, 218), width=6)
        for col in range(7):
            x = 40 + col * 62
            c = rnd.choice([(200, 50, 50), (50, 110, 190), (230, 190, 50), (60, 160, 90), (230, 120, 40)])
            d.rectangle((x, y, x + 40, y + 66), fill=c)
            d.rectangle((x + 8, y + 8, x + 32, y + 26), fill=(240, 240, 240))
    d.rectangle((24, 86, S - 24, S - 24), outline=(60, 64, 68), width=8)
    return img


def gen_escalator(seed, step=False):
    img = Image.new('RGB', (S, S), (96, 100, 104))
    d = ImageDraw.Draw(img)
    for y in range(0, S, 24):
        d.rectangle((0, y, S, y + 12), fill=(120, 124, 128))
        d.line((0, y, S, y), fill=(60, 62, 66), width=3)
        d.line((0, y + 12, S, y + 12), fill=(50, 52, 56), width=3)
    if step:
        d.rectangle((0, 0, S, 20), fill=(220, 180, 40))
        d.rectangle((0, S - 20, S, S), fill=(220, 180, 40))
    img = grain(img, 8, 0.2)
    return img


def gen_extinguisher(seed):
    img = Image.new('RGB', (S, S), (176, 32, 30))
    d = ImageDraw.Draw(img)
    d.rectangle((12, 12, S - 12, S - 12), outline=(240, 236, 230), width=8)
    text_center(d, (20, 40, S - 20, 180), 'FIRE', 100, (245, 242, 236))
    text_center(d, (20, 190, S - 20, 260), 'EXTINGUISHER', 44, (245, 242, 236))
    # extinguisher silhouette
    d.rounded_rectangle((216, 290, 296, 450), 18, fill=(230, 226, 220))
    d.rectangle((236, 262, 276, 296), fill=(230, 226, 220))
    d.line((256, 262, 300, 240), fill=(230, 226, 220), width=12)
    return img


def gen_ac_unit(seed):
    img = Image.new('RGB', (S, S), (150, 154, 156))
    d = ImageDraw.Draw(img)
    d.rectangle((0, 0, S, S), outline=(90, 94, 96), width=10)
    for y in range(40, 360, 26):
        d.rectangle((40, y, S - 40, y + 14), fill=(96, 100, 104))
        d.line((40, y, S - 40, y), fill=(190, 194, 196), width=2)
    d.rectangle((40, 390, S - 40, 470), fill=(110, 114, 116))
    text_center(d, (40, 396, S - 40, 464), 'A/C UNIT', 40, (230, 232, 234))
    return img


def gen_vending(seed, variant=0):
    base = (30, 50, 110) if variant == 0 else (150, 30, 36)
    img = Image.new('RGB', (S, S), base)
    d = ImageDraw.Draw(img)
    d.rectangle((0, 0, S, 80), fill=(240, 240, 244))
    text_center(d, (0, 10, S, 72), 'DRINKS' if variant == 0 else 'SNACKS', 52, base)
    d.rectangle((28, 100, S - 28, 420), fill=(210, 220, 228))
    rnd = random.Random(seed)
    for row in range(4):
        y = 116 + row * 76
        for col in range(6):
            x = 44 + col * 72
            c = rnd.choice([(200, 50, 50), (50, 110, 190), (230, 190, 50), (60, 160, 90), (230, 120, 40), (140, 70, 170)])
            d.rectangle((x, y, x + 52, y + 60), fill=c)
            d.rectangle((x + 10, y + 8, x + 42, y + 24), fill=(245, 245, 245))
    d.rectangle((28, 100, S - 28, 420), outline=(50, 54, 60), width=8)
    d.rectangle((60, 440, S - 60, 490), fill=(30, 32, 36))
    return img


def gen_warehouse_door(seed):
    img = Image.new('RGB', (S, S), (176, 180, 182))
    d = ImageDraw.Draw(img)
    for y in range(0, S, 32):
        d.rectangle((0, y, S, y + 26), fill=(186, 190, 192))
        d.line((0, y + 26, S, y + 26), fill=(110, 114, 118), width=4)
        d.line((0, y + 30, S, y + 30), fill=(220, 224, 226), width=2)
    for x in range(0, S, 128):
        d.line((x, 0, x, S), fill=(140, 144, 148), width=3)
    d.rectangle((0, S - 40, S, S), fill=(90, 94, 98))
    return img


def gen_white_boat(seed):
    img = Image.new('RGB', (S, S), (232, 234, 234))
    img = modulate(img, fbm(seed, ((4, 0.5), (14, 0.3), (40, 0.2))), 0.06)
    d = ImageDraw.Draw(img, 'RGBA')
    d.rectangle((0, 300, S, 340), fill=(40, 90, 150, 230))
    d.rectangle((0, 340, S, 352), fill=(200, 60, 50, 230))
    return img


def gen_exit_sign(seed):
    img = Image.new('RGB', (S, S), (18, 110, 62))
    d = ImageDraw.Draw(img)
    d.rectangle((10, 10, S - 10, S - 10), outline=(240, 244, 240), width=10)
    text_center(d, (20, 120, S - 20, 380), 'EXIT', 150, (245, 250, 245))
    # running-man arrow
    d.polygon([(60, 430), (140, 430), (140, 400), (200, 450), (140, 500), (140, 470), (60, 470)], fill=(245, 250, 245))
    return img


def gen_facade(seed):
    img = Image.new('RGB', (S, S), (150, 140, 126))
    img = modulate(img, fbm(seed, ((4, 0.5), (14, 0.3), (40, 0.2))), 0.16)
    d = ImageDraw.Draw(img, 'RGBA')
    # window grid on a masonry facade
    for row in range(4):
        for col in range(4):
            x = 24 + col * 124; y = 24 + row * 124
            d.rectangle((x, y, x + 88, y + 88), fill=(38, 48, 56, 255))
            d.rectangle((x + 6, y + 6, x + 82, y + 82), fill=(70, 96, 112, 255))
            d.line((x + 44, y, x + 44, y + 88), fill=(30, 34, 38, 255), width=5)
            d.line((x, y + 44, x + 88, y + 44), fill=(30, 34, 38, 255), width=5)
            d.line((x + 10, y + 10, x + 36, y + 36), fill=(180, 210, 225, 90), width=4)
    return img


# --------------------------------------------------------------------------- props
def gen_prop(seed, base, style):
    b = hexrgb(base)
    img = base_img(b)
    d = ImageDraw.Draw(img, 'RGBA')
    rnd = random.Random(seed)
    if style == 'fabric':
        img = modulate(img, fbm(seed, ((4, 0.5), (16, 0.3), (48, 0.2))), 0.16)
        d = ImageDraw.Draw(img, 'RGBA')
        for i in range(0, S, 8):
            d.line((i, 0, i, S), fill=(0, 0, 0, 26), width=2)
            d.line((0, i, S, i), fill=(255, 255, 255, 18), width=2)
    elif style == 'plastic':
        img = modulate(img, fbm(seed, ((4, 0.5), (14, 0.3), (40, 0.2))), 0.10)
        d = ImageDraw.Draw(img, 'RGBA')
        for _ in range(18):
            x = rnd.randrange(S); y = rnd.randrange(S); ln = rnd.randrange(20, 70)
            d.line((x, y, x + ln, y + rnd.randrange(-10, 10)), fill=(255, 255, 255, 40), width=2)
    elif style == 'cardboard':
        img = modulate(img, fbm(seed, ((4, 0.5), (14, 0.3), (40, 0.2))), 0.14)
        d = ImageDraw.Draw(img, 'RGBA')
        for y in range(0, S, 16):
            d.line((0, y, S, y), fill=(90, 62, 34, 40), width=2)
        d.rectangle((0, 230, S, 282), fill=(190, 170, 130, 220))
        d.rectangle((0, 0, S, S), outline=(110, 80, 46, 255), width=10)
    elif style == 'screen':
        img = Image.new('RGB', (S, S), (8, 18, 24))
        d = ImageDraw.Draw(img)
        for _ in range(14):
            x = rnd.randrange(20, S - 160); y = rnd.randrange(20, S - 40)
            w = rnd.randrange(60, 150); h = rnd.randrange(8, 22)
            c = rnd.choice([(60, 200, 220), (80, 230, 140), (230, 200, 70)])
            d.rectangle((x, y, x + w, y + h), fill=c)
        d.rectangle((0, 0, S, S), outline=(30, 40, 46), width=12)
    elif style == 'server':
        img = Image.new('RGB', (S, S), (26, 28, 32))
        d = ImageDraw.Draw(img)
        for row in range(8):
            y = 16 + row * 62
            d.rectangle((16, y, S - 16, y + 50), fill=(38, 42, 48))
            d.rectangle((16, y, S - 16, y + 50), outline=(16, 18, 22), width=4)
            for col in range(10):
                c = rnd.choice([(60, 230, 120), (60, 160, 240), (240, 190, 60), (240, 70, 60)])
                d.rectangle((30 + col * 44, y + 18, 44 + col * 44, y + 32), fill=c)
    elif style == 'porcelain':
        img = modulate(img, fbm(seed, ((4, 0.5), (14, 0.3), (40, 0.2))), 0.05)
        d = ImageDraw.Draw(img, 'RGBA')
        d.rectangle((0, 0, S, S), outline=(190, 194, 198, 120), width=8)
    elif style == 'stainless':
        img = modulate(img, fbm(seed, ((4, 0.5), (14, 0.3), (48, 0.2))), 0.10)
        d = ImageDraw.Draw(img, 'RGBA')
        for y in range(0, S, 4):
            d.line((0, y, S, y), fill=(255, 255, 255, rnd.randrange(8, 26)), width=1)
    elif style == 'rust':
        img = modulate(img, fbm(seed, ((3, 0.5), (10, 0.3), (36, 0.2))), 0.35)
        img = grain(img, 24, 0.35)
        d = ImageDraw.Draw(img, 'RGBA')
        for _ in range(30):
            x = rnd.randrange(S); y = rnd.randrange(S); r = rnd.randrange(6, 30)
            d.ellipse((x - r, y - r, x + r, y + r), fill=(150, 80, 30, rnd.randrange(20, 60)))
    elif style == 'dumpster':
        img = modulate(img, fbm(seed, ((4, 0.5), (14, 0.3), (40, 0.2))), 0.16)
        d = ImageDraw.Draw(img, 'RGBA')
        for x in range(0, S, 128):
            wline(d, x, 0, x, S, (20, 40, 28, 160), 8)
            wline(d, x + 8, 0, x + 8, S, (110, 150, 120, 80), 2)
        for _ in range(20):
            x = rnd.randrange(S); y = rnd.randrange(S); ln = rnd.randrange(20, 80)
            d.line((x, y, x + ln, y + rnd.randrange(-10, 10)), fill=(200, 205, 200, 40), width=2)
    elif style == 'brass':
        img = modulate(img, fbm(seed, ((4, 0.5), (14, 0.3), (48, 0.2))), 0.10)
        d = ImageDraw.Draw(img, 'RGBA')
        for y in range(0, S, 6):
            d.line((0, y, S, y), fill=(255, 240, 190, rnd.randrange(10, 30)), width=1)
    elif style == 'black':
        img = Image.new('RGB', (S, S), (14, 14, 16))
        img = grain(img, 6, 0.2)
    elif style == 'cabinet':
        img = modulate(img, fbm(seed, ((4, 0.5), (14, 0.3), (40, 0.2))), 0.10)
        d = ImageDraw.Draw(img, 'RGBA')
        for y in range(0, S, 128):
            wline(d, 0, y, S, y, (70, 68, 62, 200), 5)
            wline(d, 0, y + 5, S, y + 5, (240, 236, 224, 90), 2)
            d.rectangle((S // 2 - 40, y + 54, S // 2 + 40, y + 70), fill=(70, 70, 72, 230))
    elif style == 'powerbox':
        img = modulate(img, fbm(seed, ((4, 0.5), (14, 0.3), (40, 0.2))), 0.10)
        d = ImageDraw.Draw(img, 'RGBA')
        d.rectangle((24, 24, S - 24, S - 24), outline=(60, 62, 66, 220), width=8)
        d.polygon([(256, 150), (350, 320), (162, 320)], fill=(230, 190, 40, 255), outline=(20, 20, 20, 255))
        text_center(d, (180, 230, 332, 320), '!', 80, (20, 20, 20))
        d.rectangle((120, 370, 392, 430), fill=(40, 42, 46, 230))
    elif style == 'button':
        img = modulate(img, fbm(seed, ((4, 0.5), (14, 0.3), (40, 0.2))), 0.10)
        d = ImageDraw.Draw(img, 'RGBA')
        d.rectangle((40, 40, S - 40, S - 40), outline=(40, 42, 46, 230), width=8)
        d.ellipse((176, 176, 336, 336), fill=(190, 40, 36, 255), outline=(60, 16, 14, 255), width=10)
        d.ellipse((206, 196, 266, 236), fill=(240, 130, 120, 180))
    elif style == 'computer':
        img = modulate(img, fbm(seed, ((4, 0.5), (14, 0.3), (40, 0.2))), 0.08)
        d = ImageDraw.Draw(img, 'RGBA')
        for y in range(60, 200, 16):
            d.line((60, y, 300, y), fill=(90, 86, 76, 180), width=4)
        d.rectangle((340, 60, 452, 120), fill=(70, 68, 62, 230))
        d.rectangle((340, 140, 452, 200), fill=(70, 68, 62, 230))
        d.ellipse((400, 380, 430, 410), fill=(60, 220, 120, 255))
    elif style == 'lab':
        img = modulate(img, fbm(seed, ((4, 0.5), (14, 0.3), (40, 0.2))), 0.07)
        d = ImageDraw.Draw(img, 'RGBA')
        for y in range(0, S, 128):
            wline(d, 0, y, S, y, (120, 124, 128, 180), 4)
        d.rectangle((40, 40, S - 40, S - 40), outline=(130, 134, 138, 180), width=6)
    elif style == 'garbage':
        img = modulate(img, fbm(seed, ((3, 0.5), (10, 0.3), (30, 0.2))), 0.35)
        d = ImageDraw.Draw(img, 'RGBA')
        for _ in range(24):
            x = rnd.randrange(S); y = rnd.randrange(S); r = rnd.randrange(20, 70)
            c = rnd.choice([(20, 22, 24), (30, 46, 34), (44, 44, 48)])
            d.ellipse((x - r, y - r, x + r, y + r), fill=c + (rnd.randrange(60, 140),))
    elif style == 'table':
        img = modulate(img, fbm(seed, ((4, 0.5), (14, 0.3), (40, 0.2))), 0.10)
        d = ImageDraw.Draw(img, 'RGBA')
        for _ in range(30):
            x = rnd.randrange(S); y = rnd.randrange(S); ln = rnd.randrange(20, 90)
            d.line((x, y, x + ln, y + rnd.randrange(-8, 8)), fill=(220, 224, 226, 40), width=1)
    elif style == 'generator':
        img = modulate(img, fbm(seed, ((4, 0.5), (14, 0.3), (40, 0.2))), 0.12)
        d = ImageDraw.Draw(img, 'RGBA')
        d.rectangle((0, 0, S, 90), fill=(60, 62, 66, 230))
        for y in range(130, 380, 28):
            d.rectangle((50, y, 300, y + 16), fill=(40, 42, 46, 230))
        d.rectangle((330, 130, 462, 380), fill=(60, 62, 66, 230))
        d.rectangle((350, 150, 442, 220), fill=(230, 190, 40, 230))
        text_center(d, (350, 152, 442, 218), '!', 60, (20, 20, 20))
    elif style == 'gasmeter':
        img = modulate(img, fbm(seed, ((4, 0.5), (14, 0.3), (40, 0.2))), 0.10)
        d = ImageDraw.Draw(img, 'RGBA')
        for (cx, cy) in [(160, 160), (352, 160), (160, 352), (352, 352)]:
            d.ellipse((cx - 70, cy - 70, cx + 70, cy + 70), fill=(210, 214, 216, 255), outline=(60, 62, 66, 255), width=8)
            d.line((cx, cy, cx + 40, cy - 40), fill=(190, 40, 36, 255), width=6)
    elif style == 'elevator':
        img = modulate(img, fbm(seed, ((4, 0.5), (14, 0.3), (48, 0.2))), 0.08)
        d = ImageDraw.Draw(img, 'RGBA')
        for y in range(0, S, 4):
            d.line((0, y, S, y), fill=(255, 255, 255, rnd.randrange(8, 22)), width=1)
        wline(d, S // 2, 0, S // 2, S, (50, 52, 56, 230), 8)
        d.rectangle((0, 0, S, S), outline=(70, 74, 78, 230), width=12)
    elif style == 'broom':
        img = modulate(img, fbm(seed, ((4, 0.5), (14, 0.3), (40, 0.2))), 0.14)
        d = ImageDraw.Draw(img, 'RGBA')
        for x in range(0, S, 10):
            d.line((x, 0, x + rnd.randrange(-6, 7), S), fill=(120, 90, 40, 140), width=3)
        d.rectangle((0, 0, S, 70), fill=(110, 80, 44, 255))
    elif style == 'lockers':
        img = modulate(img, fbm(seed, ((4, 0.5), (14, 0.3), (40, 0.2))), 0.10)
        d = ImageDraw.Draw(img, 'RGBA')
        for x in range(0, S, 128):
            wline(d, x, 0, x, S, (30, 36, 44, 220), 6)
            wline(d, x + 6, 0, x + 6, S, (190, 200, 210, 70), 2)
            for y in range(40, 120, 16):
                d.rectangle((x + 34, y, x + 94, y + 6), fill=(24, 28, 34, 230))
            d.rectangle((x + 100, 220, x + 112, 280), fill=(200, 204, 208, 230))
    elif style == 'metalbox':
        img = modulate(img, fbm(seed, ((4, 0.5), (14, 0.3), (40, 0.2))), 0.12)
        d = ImageDraw.Draw(img, 'RGBA')
        d.rectangle((20, 20, S - 20, S - 20), outline=(50, 54, 58, 220), width=8)
        d.rectangle((60, 60, S - 60, 200), outline=(200, 204, 208, 90), width=4)
    elif style == 'fan':
        img = modulate(img, fbm(seed, ((4, 0.5), (14, 0.3), (40, 0.2))), 0.10)
        d = ImageDraw.Draw(img, 'RGBA')
        for r in range(40, 230, 34):
            d.ellipse((256 - r, 256 - r, 256 + r, 256 + r), outline=(40, 42, 46, 230), width=8)
        for a in range(0, 360, 45):
            x = 256 + int(math.cos(math.radians(a)) * 220); y = 256 + int(math.sin(math.radians(a)) * 220)
            d.line((256, 256, x, y), fill=(40, 42, 46, 230), width=8)
        d.ellipse((216, 216, 296, 296), fill=(70, 74, 78, 255))
    elif style == 'vent':
        img = modulate(img, fbm(seed, ((4, 0.5), (14, 0.3), (40, 0.2))), 0.10)
        d = ImageDraw.Draw(img, 'RGBA')
        d.rectangle((0, 0, S, S), outline=(60, 64, 68, 230), width=12)
        for y in range(40, S - 40, 36):
            d.rectangle((40, y, S - 40, y + 18), fill=(50, 54, 58, 230))
            d.line((40, y + 18, S - 40, y + 18), fill=(200, 204, 208, 120), width=2)
    elif style == 'duct':
        img = modulate(img, fbm(seed, ((4, 0.5), (14, 0.3), (48, 0.2))), 0.10)
        d = ImageDraw.Draw(img, 'RGBA')
        for y in range(0, S, 64):
            wline(d, 0, y, S, y, (70, 74, 78, 200), 5)
            wline(d, 0, y + 5, S, y + 5, (230, 234, 236, 100), 2)
        for x in range(0, S, 256):
            wline(d, x, 0, x, S, (90, 94, 98, 160), 3)
    elif style == 'light':
        img = Image.new('RGB', (S, S), (255, 236, 180))
        d = ImageDraw.Draw(img)
        d.rectangle((0, 0, S, S), outline=(180, 170, 140), width=14)
        d.rectangle((40, 40, S - 40, S - 40), fill=(255, 248, 220))
    return img


# --------------------------------------------------------------------------- classification
def classify(name):
    n = name.lower()
    # hidden / special
    if 'toolsnodraw' in n or 'toolsinvisible' in n:
        return ('hidden', None, {}, dict(hidden=True, opacity=0.0, roughness=1.0, metalness=0.0))
    if n.endswith('?.vmt'):
        return ('default_gray', gen_concrete, dict(seed=901, base='#8a8a86', seams=False), dict(roughness=0.9))
    if 'powershields' in n:
        return ('powershield', gen_powershield, dict(seed=902), dict(roughness=0.3, metalness=0.2, emissive='#3aa8ff', emissiveIntensity=0.7))
    if 'graffiti' in n:
        return ('graffiti', gen_graffiti, dict(seed=903), dict(roughness=0.85))
    if 'paintswatch_04' in n:
        return ('paint_orange', gen_painted, dict(seed=904, base='#d98a3a'), dict(roughness=0.8))
    if 'paintswatch_03' in n:
        return ('paint_blue', gen_painted, dict(seed=905, base='#3a6ea8'), dict(roughness=0.8))
    if 'plaster_stain' in n:
        return ('decal_stain', gen_decal_stain, dict(seed=906), dict(roughness=0.9, opacity=0.85))
    if 'decalwire' in n:
        return ('decal_wire', gen_decal_wire, dict(seed=907), dict(roughness=0.8, opacity=0.9))
    if 'dev_measurecolorscale' in n:
        return ('dev_grid', gen_dev_grid, dict(seed=908), dict(roughness=0.8))
    if 'halflife/black' in n:
        return ('black', gen_prop, dict(seed=909, base='#0e0e10', style='black'), dict(roughness=0.9))
    if 'storefrontlight' in n:
        return ('light_emissive', gen_prop, dict(seed=910, base='#fff0c8', style='light'), dict(roughness=0.4, emissive='#fff0c8', emissiveIntensity=1.0))
    if 'ceilingtilea_light' in n:
        return ('ceiling_light', gen_ceiling_tile, dict(seed=911, light=True), dict(roughness=0.5, emissive='#fff6dc', emissiveIntensity=0.85))
    if 'ceilingtilea' in n or 'vertigo_ceilingtileframe' in n:
        return ('ceiling_tile', gen_ceiling_tile, dict(seed=912), dict(roughness=0.9))
    if 'ceiling_insulation' in n:
        return ('ceiling_insulation', gen_plaster, dict(seed=913, base='#b8b2a2'), dict(roughness=0.95))
    if 'concreteceiling' in n:
        return ('concrete_ceiling', gen_concrete, dict(seed=914, base='#8e8d88', seams=False, stains=0.5), dict(roughness=0.92))
    if 'concrete_pillar_parking' in n:
        return ('concrete_pillar', gen_pillar, dict(seed=915), dict(roughness=0.88))
    if 'puddlefloor' in n:
        return ('puddle_floor', gen_concrete, dict(seed=916, base='#5a5c5e', seams=False, stains=0.8, joints=True, cracks=True, wet=True), dict(roughness=0.28, metalness=0.05))
    if 'concretefloor_parking' in n:
        return ('parking_floor', gen_asphalt, dict(seed=917, base='#4a4a4c', lines=True), dict(roughness=0.82))
    if 'concretefloor_warehouse' in n:
        return ('warehouse_floor', gen_concrete, dict(seed=918, base='#7c7c78', seams=False, stains=0.6, joints=True, cracks=True), dict(roughness=0.86))
    if 'concretefloor' in n or 'concrete_floor' in n:
        return ('concrete_floor', gen_concrete, dict(seed=919, base='#7f7f7b', seams=False, stains=0.5, joints=True, cracks=True), dict(roughness=0.86))
    if 'concretestair' in n:
        return ('concrete_stairs', gen_concrete, dict(seed=920, base='#8a8a86', seams=False, stains=0.4), dict(roughness=0.88))
    if 'concretewall064a_painted' in n:
        return ('painted_concrete', gen_painted, dict(seed=921, base='#b9b4a4'), dict(roughness=0.86))
    if 'concretewall' in n or n.endswith('materials/concrete'):
        # subtle tone variants per suffix so neighbouring walls are not identical
        variants = {
            '041': ('#9a9994', 922), '064': ('#a3a29c', 923), '061': ('#93928d', 924),
            '065': ('#8f8e89', 925), '020': ('#a8a6a0', 926), '002': ('#96958f', 927),
            '008': ('#9f9e98', 928), '010': ('#8b8a85', 929), '022': ('#a5a39d', 930),
            '023': ('#8d8c87', 931), '032': ('#989792', 932),
        }
        for k, (col, sd) in variants.items():
            if k in n:
                return (f'concrete_wall_{k}', gen_concrete, dict(seed=sd, base=col, seams=True, stains=0.45), dict(roughness=0.9))
        return ('concrete_wall', gen_concrete, dict(seed=933, base='#9a9994', seams=True, stains=0.45), dict(roughness=0.9))
    if 'plasterwall' in n or 'sheetrock' in n or 'urban_plasterwall' in n:
        base = '#cfc8b8'
        if '037e' in n: base = '#c8c2b2'
        elif '037f' in n: base = '#d2ccbc'
        elif '021a' in n: base = '#c4beae'
        elif 'urban_plasterwall_01' in n: base = '#b8b2a4'
        elif 'urban_plasterwall_00' in n: base = '#c0baac'
        elif 'sheetrock' in n: base = '#d6d2c6'
        return ('plaster_' + base[1:], gen_plaster, dict(seed=940 + int(base[1:3], 16), base=base), dict(roughness=0.92))
    if 'brickwall' in n:
        return ('brick', gen_brick, dict(seed=950), dict(roughness=0.9))
    if 'dirtfloor' in n:
        return ('dirt', gen_dirt, dict(seed=951), dict(roughness=0.96))
    if 'tilewall' in n:
        return ('tile_wall', gen_tile, dict(seed=952, base='#d6d2c6', kind='wall'), dict(roughness=0.55))
    if 'tilefloor' in n:
        return ('tile_floor', gen_tile, dict(seed=953, base='#b8b4a8', kind='floor'), dict(roughness=0.5))
    # glass / storefront
    if 'glasswindowbreak' in n:
        return ('glass_broken', gen_glass, dict(seed=954, base='#a9c6d2', alpha=0.38, broken=True), dict(roughness=0.12, metalness=0.1, opacity=0.45))
    if 'reflectiveglass' in n:
        return ('glass_reflective', gen_glass, dict(seed=955, base='#5a7a8a', alpha=0.85), dict(roughness=0.08, metalness=0.45, opacity=0.88))
    if 'glasswindow' in n or 'trainstation_window' in n:
        return ('glass_window', gen_glass, dict(seed=956, base='#a9c6d2', alpha=0.35), dict(roughness=0.12, metalness=0.1, opacity=0.38))
    if 'storefront_template' in n:
        return ('storefront', gen_storefront, dict(seed=957), dict(roughness=0.2, metalness=0.15, opacity=0.62))
    # metal
    if 'metalgrate' in n:
        return ('metal_grate', gen_grate, dict(seed=958), dict(roughness=0.5, metalness=0.6, opacity=0.95))
    if 'metalrail' in n:
        return ('metal_rail', gen_rail, dict(seed=959), dict(roughness=0.45, metalness=0.65, opacity=0.95))
    if 'metalgate' in n:
        return ('metal_gate', gen_fence, dict(seed=960, base='#7d8286'), dict(roughness=0.5, metalness=0.6, opacity=0.95))
    if 'metaltruss' in n:
        return ('metal_truss', gen_truss, dict(seed=961), dict(roughness=0.5, metalness=0.6, opacity=0.95))
    if 'metalfloor' in n:
        return ('metal_floor', gen_diamond, dict(seed=962), dict(roughness=0.42, metalness=0.7))
    if 'metallockers' in n:
        return ('metal_lockers', gen_prop, dict(seed=963, base='#5f7488', style='lockers'), dict(roughness=0.5, metalness=0.45))
    if 'metalbox' in n:
        return ('metal_box', gen_prop, dict(seed=964, base='#6f7a80', style='metalbox'), dict(roughness=0.55, metalness=0.4))
    if 'metalpipe' in n or 'pipeset_metal' in n or 'pipemetal' in n or 'interiorpipe' in n:
        return ('metal_pipe', gen_galv, dict(seed=965, base='#a4a9ac', ribs='v', step=64, rust=0.1), dict(roughness=0.42, metalness=0.65))
    if 'metalduct' in n:
        return ('metal_duct', gen_prop, dict(seed=966, base='#a8adb0', style='duct'), dict(roughness=0.45, metalness=0.6))
    if 'metalvent' in n:
        return ('metal_vent', gen_prop, dict(seed=967, base='#9a9fa2', style='vent'), dict(roughness=0.5, metalness=0.55))
    if 'metalfan' in n:
        return ('metal_fan', gen_prop, dict(seed=968, base='#8f9497', style='fan'), dict(roughness=0.5, metalness=0.55))
    if 'metalceiling' in n:
        return ('metal_ceiling', gen_galv, dict(seed=969, base='#8f9497', ribs='h', step=32, rust=0.08), dict(roughness=0.55, metalness=0.45))
    if 'metaldoor' in n:
        cols = {'013': '#6f7f86', '008': '#7a6a5a', '053': '#5f6f5a', '010': '#6a7a8a', '017': '#7f7a70', '004': '#6f7f86', '029': '#5f6a72', '063': '#7a6f5f', '011': '#6a7a8a', '032': '#7a6a5a', '009': '#5f6f5a'}
        for k, col in cols.items():
            if k in n:
                return (f'metal_door_{k}', gen_metal_door, dict(seed=970 + int(k), base=col), dict(roughness=0.5, metalness=0.4))
        return ('metal_door', gen_metal_door, dict(seed=981, base='#6f7f86'), dict(roughness=0.5, metalness=0.4))
    if 'metalwall' in n or 'metalhull' in n or 'citadel_metalwall' in n:
        cols = {'032': '#7d858a', '060': '#6f7a80', '069': '#8a9094', '054': '#7a8288', '031': '#6f7a80', '015': '#8a9094'}
        for k, col in cols.items():
            if k in n:
                return (f'metal_wall_{k}', gen_metal_panel, dict(seed=982 + int(k), base=col, seams=128, rust=0.18), dict(roughness=0.55, metalness=0.45))
        return ('metal_wall', gen_metal_panel, dict(seed=988, base='#7d858a', seams=128, rust=0.18), dict(roughness=0.55, metalness=0.45))
    if 'metalpanel' in n:
        cols = {'016': '#7d858a', '013': '#8a9094', '014': '#6f7a80', '015': '#7a8288', '003': '#8a9094', '018': '#6f7a80', '017': '#7d858a', '010': '#8a9094', '011': '#7a8288'}
        for k, col in cols.items():
            if k in n:
                return (f'metal_panel_{k}', gen_metal_panel, dict(seed=990 + int(k), base=col, seams=128, rust=0.15), dict(roughness=0.55, metalness=0.45))
        return ('metal_panel', gen_metal_panel, dict(seed=999, base='#7d858a', seams=128, rust=0.15), dict(roughness=0.55, metalness=0.45))
    # wood
    if 'wooddoor' in n:
        return ('wood_door', gen_wood, dict(seed=1000, base='#6a4a30', kind='door'), dict(roughness=0.7))
    if 'woodwall' in n:
        return ('wood_wall', gen_wood, dict(seed=1001, base='#7a5a3a', kind='wall'), dict(roughness=0.78))
    if 'woodfloor' in n:
        return ('wood_floor', gen_wood, dict(seed=1002, base='#8a6a44', kind='floor'), dict(roughness=0.65))
    if 'woodshelf' in n:
        return ('wood_shelf', gen_wood, dict(seed=1003, base='#a08050', kind='shelf'), dict(roughness=0.75))
    if 'woodcrate' in n or 'wood_pallet' in n:
        return ('wood_crate', gen_wood, dict(seed=1004, base='#9a7a4a', kind='crate'), dict(roughness=0.8))
    # parking lot signs / fixtures
    if 'warehousedoor' in n:
        return ('warehouse_door', gen_warehouse_door, dict(seed=1005), dict(roughness=0.55, metalness=0.35))
    if 'extingusher' in n:
        return ('extinguisher', gen_extinguisher, dict(seed=1006), dict(roughness=0.5, metalness=0.2))
    if 'ac_indoor' in n:
        return ('ac_unit', gen_ac_unit, dict(seed=1007), dict(roughness=0.6, metalness=0.3))
    if 'vending2' in n:
        return ('vending2', gen_vending, dict(seed=1008, variant=1), dict(roughness=0.4, metalness=0.2, emissive='#ffe9b0', emissiveIntensity=0.25))
    if 'vending' in n:
        return ('vending', gen_vending, dict(seed=1009, variant=0), dict(roughness=0.4, metalness=0.2, emissive='#cfe8ff', emissiveIntensity=0.25))
    if 'escallatorplate' in n:
        return ('escalator_plate', gen_escalator, dict(seed=1010, step=False), dict(roughness=0.45, metalness=0.6))
    if 'escallatorstep' in n:
        return ('escalator_step', gen_escalator, dict(seed=1011, step=True), dict(roughness=0.45, metalness=0.6))
    if 'storeguidance' in n:
        return ('sign_guidance', gen_sign_guidance, dict(seed=1012), dict(roughness=0.6))
    if 'avoiddeathsign' in n:
        return ('sign_warning', gen_sign_warning, dict(seed=1013), dict(roughness=0.6))
    if 'interiorboards' in n:
        return ('boards', gen_boards, dict(seed=1014), dict(roughness=0.85))
    if 'billboardoff' in n:
        return ('billboard_off', gen_billboard_off, dict(seed=1015), dict(roughness=0.7))
    if 'billboard' in n or 'storebillboard' in n:
        v = 0
        for i, k in enumerate(['6', '7', '8', '10', '2']):
            if k in n:
                v = i; break
        return (f'billboard_{v}', gen_billboard, dict(seed=1016 + v, variant=v), dict(roughness=0.55, emissive='#ffffff', emissiveIntensity=0.18))
    if 'salebanner' in n:
        return ('banner', gen_banner, dict(seed=1022), dict(roughness=0.7))
    if 'apologize' in n:
        return ('sign_apology', gen_apology, dict(seed=1023), dict(roughness=0.7))
    if 'abasralsa' in n:
        return ('sign_store', gen_sign_store, dict(seed=1024), dict(roughness=0.6))
    if 'hekerwall' in n:
        return ('concrete_wall_heker', gen_concrete, dict(seed=1025, base='#8f8e89', seams=True, stains=0.5), dict(roughness=0.9))
    if 'whiteboat' in n:
        return ('white_boat', gen_white_boat, dict(seed=1026), dict(roughness=0.35, metalness=0.05))
    if 'storechiller' in n:
        return ('chiller', gen_chiller, dict(seed=1027), dict(roughness=0.3, metalness=0.15, emissive='#dff4ff', emissiveIntensity=0.25))
    if 'plasticexitsign' in n:
        return ('sign_exit', gen_exit_sign, dict(seed=1028), dict(roughness=0.5, emissive='#3ad07a', emissiveIntensity=0.55))
    if 'building_template' in n:
        return ('building_facade', gen_facade, dict(seed=1029), dict(roughness=0.85))
    # props (models/...)
    if 'chair_office01a' in n:
        return ('prop_chair_office', gen_prop, dict(seed=1030, base='#3a3e44', style='fabric'), dict(roughness=0.9))
    if 'furniture_chair03a' in n:
        return ('prop_chair_wood', gen_wood, dict(seed=1031, base='#8a6a44', kind='shelf'), dict(roughness=0.75))
    if 'furniture_couch01a' in n:
        return ('prop_couch', gen_prop, dict(seed=1032, base='#6a5a48', style='fabric'), dict(roughness=0.92))
    if 'controlroom_cabinets001' in n or 'controlroom_filecabinets001' in n:
        return ('prop_cabinet', gen_prop, dict(seed=1033, base='#b0aa98', style='cabinet'), dict(roughness=0.6, metalness=0.25))
    if 'plastic_junk001a' in n:
        return ('prop_plastic_junk', gen_prop, dict(seed=1034, base='#4a6a8a', style='plastic'), dict(roughness=0.6))
    if 'plasticcrate01a' in n:
        return ('prop_plastic_crate', gen_prop, dict(seed=1035, base='#3a5a8a', style='plastic'), dict(roughness=0.6))
    if 'powerbox001' in n:
        return ('prop_powerbox', gen_prop, dict(seed=1036, base='#8a8e90', style='powerbox'), dict(roughness=0.55, metalness=0.35))
    if 'combine_button01' in n:
        return ('prop_button', gen_prop, dict(seed=1037, base='#6a6e72', style='button'), dict(roughness=0.5, metalness=0.35))
    if 'pushcart01a' in n:
        return ('prop_pushcart', gen_prop, dict(seed=1038, base='#8a9094', style='stainless'), dict(roughness=0.45, metalness=0.65))
    if 'prison_objects' in n:
        return ('prop_prison_metal', gen_prop, dict(seed=1039, base='#9a9fa2', style='stainless'), dict(roughness=0.4, metalness=0.7))
    if 'computer01' in n:
        return ('prop_computer', gen_prop, dict(seed=1040, base='#c8c0a8', style='computer'), dict(roughness=0.65))
    if 'monitor02' in n:
        return ('prop_monitor', gen_prop, dict(seed=1041, base='#0a1418', style='screen'), dict(roughness=0.3, emissive='#5fd8e8', emissiveIntensity=0.6))
    if 'lab_objects02' in n:
        return ('prop_lab', gen_prop, dict(seed=1042, base='#c8ccd0', style='lab'), dict(roughness=0.5, metalness=0.2))
    if 'garbage00' in n:
        return ('prop_garbage', gen_prop, dict(seed=1043, base='#2a2e2c', style='garbage'), dict(roughness=0.85))
    if 'controlroom_tables001' in n:
        return ('prop_table', gen_prop, dict(seed=1044, base='#7a7e82', style='table'), dict(roughness=0.55, metalness=0.35))
    if 'sink' in n:
        return ('prop_sink', gen_prop, dict(seed=1045, base='#e2e4e2', style='porcelain'), dict(roughness=0.25, metalness=0.05))
    if 'prisonkitchen' in n:
        return ('prop_kitchen', gen_prop, dict(seed=1046, base='#a8adb0', style='stainless'), dict(roughness=0.38, metalness=0.7))
    if 'fence' in n:
        return ('prop_fence', gen_fence, dict(seed=1047, base='#8f9498'), dict(roughness=0.5, metalness=0.55, opacity=0.95))
    if 'prison_lamp001a' in n or 'cagebulb01' in n:
        return ('prop_lamp', gen_prop, dict(seed=1048, base='#ffd890', style='light'), dict(roughness=0.4, emissive='#ffd890', emissiveIntensity=0.9))
    if 'door01a' in n:
        return ('prop_door', gen_wood, dict(seed=1049, base='#6a4a30', kind='door'), dict(roughness=0.7))
    if 'combine_panel001' in n:
        return ('prop_panel', gen_metal_panel, dict(seed=1050, base='#4a5056', seams=128, rust=0.1), dict(roughness=0.5, metalness=0.5))
    if 'handrail' in n:
        return ('prop_handrail', gen_galv, dict(seed=1051, base='#9a9fa2', ribs='v', step=64, rust=0.08), dict(roughness=0.4, metalness=0.7))
    if 'generator02' in n:
        return ('prop_generator', gen_prop, dict(seed=1052, base='#c8a030', style='generator'), dict(roughness=0.55, metalness=0.35))
    if 'gasmeters' in n:
        return ('prop_gasmeter', gen_prop, dict(seed=1053, base='#8a8e90', style='gasmeter'), dict(roughness=0.55, metalness=0.4))
    if 'trashdumpster' in n:
        return ('prop_dumpster', gen_prop, dict(seed=1054, base='#2f5a44', style='dumpster'), dict(roughness=0.6, metalness=0.35))
    if 'trackprops' in n:
        return ('prop_track', gen_prop, dict(seed=1055, base='#6a4a34', style='rust'), dict(roughness=0.85, metalness=0.25))
    if 'furniture_detailprops' in n:
        return ('prop_detail', gen_prop, dict(seed=1056, base='#8a8e90', style='table'), dict(roughness=0.6, metalness=0.3))
    if 'servers_disp' in n or 'servers_sheet' in n or 'server_wires' in n:
        return ('prop_server', gen_prop, dict(seed=1057, base='#1a1c20', style='server'), dict(roughness=0.45, metalness=0.35, emissive='#3ad070', emissiveIntensity=0.35))
    if 'security_screen' in n or 'security_sheet' in n:
        return ('prop_security', gen_prop, dict(seed=1058, base='#0a1418', style='screen'), dict(roughness=0.3, emissive='#5fd8e8', emissiveIntensity=0.55))
    if 'lobby_fixtures' in n:
        return ('prop_brass', gen_prop, dict(seed=1059, base='#b08a3a', style='brass'), dict(roughness=0.35, metalness=0.75))
    if 'freightelevator' in n:
        return ('prop_elevator', gen_prop, dict(seed=1060, base='#9a9fa2', style='elevator'), dict(roughness=0.4, metalness=0.65))
    if 'pushbroom' in n:
        return ('prop_broom', gen_prop, dict(seed=1061, base='#a08050', style='broom'), dict(roughness=0.85))
    if 'cardboard_boxes' in n:
        return ('prop_cardboard', gen_prop, dict(seed=1062, base='#a8845a', style='cardboard'), dict(roughness=0.9))
    return None


def main():
    gltf = json.load(open(GLTF))
    mats = gltf['materials']
    manifest = {}
    cache = {}
    unclassified = []
    for m in mats:
        name = m['name']
        res = classify(name)
        if res is None:
            unclassified.append(name)
            res = ('default_gray', gen_concrete, dict(seed=901, base='#8a8a86', seams=False), dict(roughness=0.9))
        key, fn, kwargs, props = res
        if key == 'hidden':
            manifest[name] = {
                'file': None, 'color': '#000000', 'roughness': 1.0, 'metalness': 0.0,
                'opacity': 0.0, 'emissive': None, 'emissiveIntensity': 0.0, 'hidden': True,
            }
            continue
        if key not in cache:
            img = fn(**kwargs)
            ext = '.png' if img.mode == 'RGBA' else '.jpg'
            fname = key + ext
            path = os.path.join(OUT, fname)
            if img.mode == 'RGBA':
                img.save(path, optimize=True)
            else:
                img.save(path, quality=84, optimize=True, progressive=True)
            cache[key] = (fname, avg_hex(img), img.mode)
        fname, color, mode = cache[key]
        entry = {
            'file': fname,
            'color': color,
            'roughness': float(props.get('roughness', 0.85)),
            'metalness': float(props.get('metalness', 0.0)),
            'opacity': float(props.get('opacity', 1.0)),
            'emissive': props.get('emissive'),
            'emissiveIntensity': float(props.get('emissiveIntensity', 0.0)),
        }
        manifest[name] = entry
    with open(os.path.join(OUT, 'manifest.json'), 'w') as f:
        json.dump(manifest, f, indent=1, sort_keys=True)
    total = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT) if f != 'manifest.json')
    print('materials:', len(mats), 'textures:', len(cache), 'total bytes:', total, '(%.2f MB)' % (total / 1048576))
    print('unclassified:', len(unclassified), unclassified[:20])
    # contact sheet for review
    files = sorted(f for f in os.listdir(OUT) if f.lower().endswith(('.jpg', '.png')))
    cols = 8
    rows = (len(files) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * 128, rows * 128), (24, 24, 28))
    for i, f in enumerate(files):
        im = Image.open(os.path.join(OUT, f)).convert('RGBA')
        bg = Image.new('RGBA', im.size, (60, 60, 66, 255))
        im = Image.alpha_composite(bg, im).convert('RGB').resize((124, 124), Image.Resampling.LANCZOS)
        sheet.paste(im, ((i % cols) * 128 + 2, (i // cols) * 128 + 2))
    sheet.save(os.path.join(ROOT, 'tools', 'mallparking-textures', 'contact_sheet.jpg'), quality=85)
    print('contact sheet:', os.path.join('tools', 'mallparking-textures', 'contact_sheet.jpg'), sheet.size)


if __name__ == '__main__':
    main()
