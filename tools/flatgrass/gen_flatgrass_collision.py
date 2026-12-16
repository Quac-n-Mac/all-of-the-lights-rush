#!/usr/bin/env python3
"""Generate GM_FLATGRASS player-height collision boxes from public/models/gm_flatgrass.glb.

Reads the GLB, takes the wall materials (brick / concrete / annex), slices their vertical
triangles at player chest height (y = 1.0 m) and rasterises the resulting wall lines on a
0.25 m grid, then merges the cells into axis-aligned rectangles. The raised annex block is
filled as a solid footprint. Writes src/maps/gmflatgrassCollision.js.

Usage: python3 tools/flatgrass/gen_flatgrass_collision.py
"""
import json, struct, os
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
GLB = os.path.join(ROOT, 'public', 'models', 'gm_flatgrass.glb')
OUT = os.path.join(ROOT, 'src', 'maps', 'gmflatgrassCollision.js')

RES = 0.25          # collision raster cell in game metres
SCALE = 0.8         # game-space scale applied by src/gmFlatgrass.js (model.scale.setScalar(SCALE))
RES_M = RES / SCALE # raster cell in model units (the GLB is authored in model space)
X0, Z0, X1, Z1 = -194.0, -194.0, 194.0, 194.0
SLICE_Y = 1.0 / SCALE  # chest height in model units (1.0 m in game space)
BAND = (0.25, 2.2)  # player body band (model units)
WALL_MATS = ('brick', 'concrete', 'annex')


def load_glb(path):
    b = open(path, 'rb').read()
    assert b[:4] == b'glTF'
    off = 12
    chunks = []
    while off < len(b):
        clen, ctype = struct.unpack('<II', b[off:off + 8]); off += 8
        chunks.append((ctype, b[off:off + clen])); off += clen
    j = json.loads(chunks[0][1].decode('utf-8'))
    return j, chunks[1][1]


def acc(j, bin_, i):
    a = j['accessors'][i]; bv = j['bufferViews'][a['bufferView']]
    o = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    comps = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
    dt = {5126: 'f4', 5123: 'u2', 5125: 'u4', 5121: 'u1'}[a['componentType']]
    arr = np.frombuffer(bin_, dtype=dt, count=a['count'] * comps, offset=o)
    return arr.reshape(a['count'], comps)


def main():
    j, bin_ = load_glb(GLB)
    W = int(round((X1 - X0) / RES_M)); H = int(round((Z1 - Z0) / RES_M))
    grid = np.zeros((H, W), dtype=bool)
    annex_tris = 0
    for p in j['meshes'][0]['primitives']:
        mat = j['materials'][p['material']]['name']
        if mat not in WALL_MATS:
            continue
        pos = acc(j, bin_, p['attributes']['POSITION']).astype(np.float64)
        idx = acc(j, bin_, p['indices']).reshape(-1, 3)
        tri = pos[idx]  # (nt, 3, 3)
        ymin = tri[:, :, 1].min(axis=1); ymax = tri[:, :, 1].max(axis=1)
        sel = (ymax > BAND[0]) & (ymin < BAND[1])
        for t in tri[sel]:
            # slice the triangle at y = SLICE_Y (wall shells cross chest height)
            if t[:, 1].min() > SLICE_Y or t[:, 1].max() < SLICE_Y:
                continue
            pts = []
            for a, b in ((0, 1), (1, 2), (2, 0)):
                p1, p2 = t[a], t[b]
                if abs(p1[1] - p2[1]) < 1e-9:
                    if abs(p1[1] - SLICE_Y) < 1e-6:
                        pts.append(p1); pts.append(p2)
                    continue
                if (p1[1] - SLICE_Y) * (p2[1] - SLICE_Y) <= 0:
                    u = (SLICE_Y - p1[1]) / (p2[1] - p1[1])
                    if -1e-6 <= u <= 1 + 1e-6:
                        pts.append(p1 + (p2 - p1) * u)
            if len(pts) < 2:
                continue
            p = max(pts, key=lambda q: (q[0] - pts[0][0]) ** 2 + (q[2] - pts[0][2]) ** 2)
            pa, pb = pts[0], p
            L = float(np.hypot(pb[0] - pa[0], pb[2] - pa[2]))
            if L < 1e-4:
                continue
            if mat == 'annex':
                annex_tris += 1
            n = max(1, int(L / 0.04))
            for s in range(n + 1):
                q = pa + (pb - pa) * (s / n)
                ix = int((q[0] - X0) / RES_M); iz = int((q[2] - Z0) / RES_M)
                if 0 <= ix < W and 0 <= iz < H:
                    grid[iz, ix] = True
    # Fill the raised annex block footprint (x 8.39..19.91, z -8.96..8.96) as solid.
    for iz in range(H):
        z = Z0 + (iz + 0.5) * RES_M
        if -8.96 < z < 8.96:
            for ix in range(W):
                x = X0 + (ix + 0.5) * RES_M
                if 8.39 < x < 19.91:
                    grid[iz, ix] = True

    # Merge filled cells into greedy rectangles.
    boxes = []
    for iz in range(H):
        ix = 0
        while ix < W:
            if not grid[iz, ix]:
                ix += 1; continue
            x_start = ix
            while ix < W and grid[iz, ix]:
                ix += 1
            # extend down while the whole run is filled
            z_end = iz + 1
            while z_end < H and grid[z_end, x_start:ix].all():
                z_end += 1
            grid[iz:z_end, x_start:ix] = False
            boxes.append({
                'x1': round((X0 + x_start * RES_M) * SCALE, 3), 'z1': round((Z0 + iz * RES_M) * SCALE, 3),
                'x2': round((X0 + ix * RES_M) * SCALE, 3), 'z2': round((Z0 + z_end * RES_M) * SCALE, 3),
                'kind': 'wall',
            })
    areas = sum((b['x2'] - b['x1']) * (b['z2'] - b['z1']) for b in boxes)
    print(f'wall cells {int((grid).sum())} boxes {len(boxes)} area {areas:.1f} m2 annexTris {annex_tris}')
    js = ['// GENERATED by tools/flatgrass/gen_flatgrass_collision.py from public/models/gm_flatgrass.glb — do not edit by hand.',
          '// GM_FLATGRASS player-height collision: wall shells sliced at y = 1.0 m on a 0.25 m grid,',
          '// merged into rectangles, plus the raised annex block. Coordinates: x east, z south (game metres).',
          f'// The GLB is drawn at scale {SCALE} (src/gmFlatgrass.js); boxes below are already scaled to game space.',
          f'export const flatgrassBoxes = {json.dumps(boxes, separators=(",", ":"))};',
          'export default flatgrassBoxes;', '']
    open(OUT, 'w').write('\n'.join(js))
    print('wrote', OUT)


if __name__ == '__main__':
    main()
