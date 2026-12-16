#!/usr/bin/env python3
"""Tiny software renderer for the gm_flatgrass GLB (verification previews)."""
import os, json, struct, math
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
GLB = os.path.join(ROOT, 'public', 'models', 'gm_flatgrass.glb')
OUT = os.path.join(ROOT, 'import', 'extra')


def load_glb(fn):
    b = open(fn, 'rb').read()
    jlen = struct.unpack_from('<I', b, 12)[0]
    j = json.loads(b[20:20 + jlen])
    boff = 20 + jlen + 8
    binb = b[boff:]
    prims = []
    for p in j['meshes'][0]['primitives']:
        a = j['accessors'][p['attributes']['POSITION']]; bv = j['bufferViews'][a['bufferView']]
        pos = np.frombuffer(binb, dtype=np.float32, count=a['count'] * 3, offset=bv['byteOffset'] + a.get('byteOffset', 0)).reshape(-1, 3)
        ia = j['accessors'][p['indices']]; ibv = j['bufferViews'][ia['bufferView']]
        idx = np.frombuffer(binb, dtype=np.uint32, count=ia['count'], offset=ibv['byteOffset'] + ia.get('byteOffset', 0)).reshape(-1, 3)
        prims.append((j['materials'][p['material']]['name'], pos, idx))
    return prims


def render(prims, eye, target, fov=55, W=900, H=600, skip=()):
    eye = np.array(eye, float); target = np.array(target, float)
    f = target - eye; f /= np.linalg.norm(f)
    up = np.array([0, 1, 0.0]); r = np.cross(f, up); r /= np.linalg.norm(r); u = np.cross(r, f)
    colmap = {'grass': (92, 150, 70), 'brick': (150, 78, 62), 'concrete': (176, 174, 168), 'annex': (150, 150, 144), 'sand': (196, 178, 138), 'water': (40, 110, 150)}
    img = np.zeros((H, W, 3), np.float32); img[:] = (150, 190, 235)
    zb = np.full((H, W), 1e9, np.float32)
    focal = (H / 2) / math.tan(math.radians(fov) / 2)
    for mat, pos, idx in prims:
        if mat in skip: continue
        P = pos - eye
        cx = P @ r; cy = P @ u; cz = P @ f
        for tri in idx:
            z0, z1, z2 = cz[tri]
            if z0 < 0.2 or z1 < 0.2 or z2 < 0.2: continue
            x0, x1, x2 = focal * cx[tri] / cz[tri], focal * cx[tri] / cz[tri], focal * cx[tri] / cz[tri]
            sx = W / 2 + x0; sy = H / 2 - cy[tri] * focal / cz[tri]
            minx = max(0, int(min(sx))); maxx = min(W - 1, int(max(sx)) + 1)
            miny = max(0, int(min(sy))); maxy = min(H - 1, int(max(sy)) + 1)
            if minx > maxx or miny > maxy: continue
            xs = np.arange(minx, maxx + 1); ys = np.arange(miny, maxy + 1)
            gx, gy = np.meshgrid(xs + 0.5, ys + 0.5)
            d = (sy[1] - sy[2]) * (sx[0] - sx[2]) + (sx[2] - sx[1]) * (sy[0] - sy[2])
            if abs(d) < 1e-6: continue
            w0 = ((sy[1] - sy[2]) * (gx - sx[2]) + (sx[2] - sx[1]) * (gy - sy[2])) / d
            w1 = ((sy[2] - sy[0]) * (gx - sx[2]) + (sx[0] - sx[2]) * (gy - sy[2])) / d
            w2 = 1 - w0 - w1
            m = (w0 >= 0) & (w1 >= 0) & (w2 >= 0)
            if not m.any(): continue
            zz = w0 * z0 + w1 * z1 + w2 * z2
            sub = zb[miny:maxy + 1, minx:maxx + 1]
            upd = m & (zz < sub)
            if not upd.any(): continue
            sub[upd] = zz[upd]
            base = np.array(colmap.get(mat, (140, 140, 140)), np.float32)
            P0, P1, P2 = pos[tri]
            n = np.cross(P1 - P0, P2 - P0); ln = np.linalg.norm(n); n = n / ln if ln else np.array([0, 1, 0])
            light = 0.45 + 0.55 * max(0.0, float(n @ np.array([0.4, 0.8, 0.45])))
            img[miny:maxy + 1, minx:maxx + 1][upd] = base * light
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))


def main():
    prims = load_glb(GLB)
    render(prims, (62, 46, 68), (0, 3, 0), skip=('water', 'sand')).save(os.path.join(OUT, 'view_building_iso.png'))
    render(prims, (58, 16, 36), (0, 4, 0), skip=('water', 'sand')).save(os.path.join(OUT, 'view_building_side.png'))
    render(prims, (0, 9, 46), (0, 4, 0), fov=65, skip=('water', 'sand')).save(os.path.join(OUT, 'view_building_front.png'))
    render(prims, (150, 110, 150), (0, 0, 0), fov=50).save(os.path.join(OUT, 'view_field.png'))
    print('previews written')


if __name__ == '__main__':
    main()
