#!/usr/bin/env python3
"""Generate GM_CONSTRUCT flat collision for the game.

Reads public/models/gm_construct.glb, rasterises walls at player height (game y 0.30..1.15),
finds the ground-level floor (game y -1.4..0.25 = main ground, lake, stairwell, white room),
carves two gameplay doorways (stair passage -> yard, white room -> mirror corridor) and merges
wall + void cells into 2D AABBs for src/maps/gmconstructCollision.js.

Run: python3 tools/gm_construct/gen_collision.py
"""
import json, struct, os
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
GLB = os.path.join(ROOT, 'public/models/gm_construct.glb')
OUT_JS = os.path.join(ROOT, 'src/maps/gmconstructCollision.js')
OUT_NPZ = '/tmp/gc_poi_grid.npz'

OFF = np.array([17.36, 1.48, 9.6])   # game offset (map.position)
SIZE = 112
RES = 0.25
X0, Z0 = -40.0, -57.0
W, H = 320, 460


def load_glb(path):
    b = open(path, 'rb').read()
    length = struct.unpack('<I', b[8:12])[0]
    off = 12
    chunks = []
    while off < length:
        clen, ctype = struct.unpack('<II', b[off:off + 8]); off += 8
        chunks.append((ctype, b[off:off + clen])); off += clen
    j = json.loads(chunks[0][1]); bin_ = chunks[1][1]
    CT = {5120: ('b', 1), 5121: ('B', 1), 5122: ('h', 2), 5123: ('H', 2), 5125: ('I', 4), 5126: ('f', 4)}
    NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}

    def acc(i):
        a = j['accessors'][i]; bv = j['bufferViews'][a['bufferView']]
        fmt, sz = CT[a['componentType']]; n = NC[a['type']]
        start = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
        stride = bv.get('byteStride', sz * n)
        if stride == sz * n:
            arr = np.frombuffer(bin_, dtype=np.dtype('<' + fmt), count=a['count'] * n, offset=start)
        else:
            arr = np.zeros((a['count'], n), dtype=np.dtype('<' + fmt))
            for k in range(a['count']):
                arr[k] = np.frombuffer(bin_, dtype=np.dtype('<' + fmt), count=n, offset=start + k * stride)
        return arr.reshape(a['count'], n) if n > 1 else arr

    name2i = {n.get('name'): k for k, n in enumerate(j['nodes'])}
    tris = []

    def collect(ni):
        n = j['nodes'][ni]
        if 'mesh' in n:
            for pr in j['meshes'][n['mesh']]['primitives']:
                pos = acc(pr['attributes']['POSITION']).astype(np.float64) + OFF
                idx = acc(pr['indices']).astype(np.int64).reshape(-1)
                tris.append(pos[idx].reshape(-1, 3))
        for c in n.get('children', []):
            collect(c)

    collect(name2i['map'])
    return np.concatenate(tris)


def raster(T, mask):
    g = np.zeros((H, W), bool)
    for t in T.reshape(-1, 3, 3)[mask]:
        ax = max(0, int((t[:, 0].min() - X0) / RES)); bx = min(W - 1, int((t[:, 0].max() - X0) / RES))
        az = max(0, int((t[:, 2].min() - Z0) / RES)); bz = min(H - 1, int((t[:, 2].max() - Z0) / RES))
        g[az:bz + 1, ax:bx + 1] = True
    return g


def rc(x1, z1, x2, z2):
    return (int(round((x1 - X0) / RES)), int(round((z1 - Z0) / RES)), int(round((x2 - X0) / RES)), int(round((z2 - Z0) / RES)))


def dilate(mask, rcells):
    out = np.zeros_like(mask)
    r = int(np.ceil(rcells))
    for dz in range(-r, r + 1):
        for dx in range(-r, r + 1):
            if dx * dx + dz * dz > rcells * rcells:
                continue
            ys0 = max(0, dz); ys1 = H + min(0, dz); xs0 = max(0, dx); xs1 = W + min(0, dx)
            out[ys0:ys1, xs0:xs1] |= mask[ys0 - dz:ys1 - dz, xs0 - dx:xs1 - dx]
    return out


def merge(mask):
    used = np.zeros_like(mask)
    rects = []
    for iz in range(H):
        ix = 0
        while ix < W:
            if not mask[iz, ix] or used[iz, ix]:
                ix += 1
                continue
            x2 = ix
            while x2 + 1 < W and mask[iz, x2 + 1] and not used[iz, x2 + 1]:
                x2 += 1
            z2 = iz
            while z2 + 1 < H and all(mask[z2 + 1, xx] and not used[z2 + 1, xx] for xx in range(ix, x2 + 1)):
                z2 += 1
            used[iz:z2 + 1, ix:x2 + 1] = True
            rects.append((ix, iz, x2 + 1, z2 + 1))
            ix = x2 + 1
    return rects


def main():
    T = load_glb(GLB)
    v0 = T[0::3]; v1 = T[1::3]; v2 = T[2::3]
    nrm = np.cross(v1 - v0, v2 - v0)
    ln = np.linalg.norm(nrm, axis=1); ln[ln < 1e-12] = 1.0; nrm = nrm / ln[:, None]
    ny = np.abs(nrm[:, 1])
    tmin = T.reshape(-1, 3, 3).min(axis=1); tmax = T.reshape(-1, 3, 3).max(axis=1)

    # Walls that block the player body (game y 0.30..1.15). Lintels / low ceilings above 1.15 stay open.
    wall_mask = (ny < 0.6) & (tmax[:, 1] > 0.30) & (tmin[:, 1] < 1.15)
    walls = raster(T, wall_mask)
    # Ground-level floors: main ground (y 0), lake (-0.12), stairwell (-1.08) and white room (-1.16).
    floor_mask = (nrm[:, 1] > 0.6) & (tmin[:, 1] > -1.4) & (tmax[:, 1] < 0.25) & ((tmax[:, 1] - tmin[:, 1]) < 0.35)
    floor = raster(T, floor_mask)

    # The real gm_construct seals the white room and the underground stairwell; the playable
    # area is the outdoor ground (lake + yard). No gameplay cuts are made.
    CUTS = []

    xs = X0 + (np.arange(W) + 0.5) * RES
    zs = Z0 + (np.arange(H) + 0.5) * RES
    near = dilate(walls, 0.62 / RES)
    walk = floor & ~near
    inb = (np.abs(xs) <= SIZE / 2 - 1.4)[None, :] & (np.abs(zs) <= SIZE / 2 - 1.4)[:, None]
    walk &= inb

    # Main component from the yard spawn (0, 5).
    ix0 = int((0 - X0) / RES); iz0 = int((5 - Z0) / RES)
    main = np.zeros((H, W), bool)
    st = [(ix0, iz0)]; main[iz0, ix0] = True
    while st:
        cx, cz = st.pop()
        for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, nz = cx + dx, cz + dz
            if 0 <= nx < W and 0 <= nz < H and walk[nz, nx] and not main[nz, nx]:
                main[nz, nx] = True
                st.append((nx, nz))

    # Blocked = walls, void (no ground floor), and floor cells outside the main component.
    arena = (np.abs(xs) <= SIZE / 2)[None, :] & (np.abs(zs) <= SIZE / 2)[:, None]
    void = (~floor & arena) | (walk & ~main)
    blocked = walls | void

    rw = merge(walls)
    rv = merge(void & ~walls)

    HALF = SIZE / 2.0

    def box(r):
        # Clamp every merged rect to the 112 m arena (half 56) and drop zero-area rects.
        x1 = max(-HALF, round(X0 + r[0] * RES, 2)); x2 = min(HALF, round(X0 + r[2] * RES, 2))
        z1 = max(-HALF, round(Z0 + r[1] * RES, 2)); z2 = min(HALF, round(Z0 + r[3] * RES, 2))
        if x1 >= x2 or z1 >= z2:
            return None
        return {'x1': x1, 'z1': z1, 'x2': x2, 'z2': z2}

    wall_boxes = [b for b in (box(r) for r in rw) if b]
    void_boxes = [b for b in (box(r) for r in rv) if b]
    # The raster covers x -40..40 and z -57..58 (the full arena in z); the 112 m arena extends to
    # x +-56, so block the two x outer strips inside the arena too.
    void_boxes += [
        {'x1': -HALF, 'z1': -HALF, 'x2': X0, 'z2': HALF},
        {'x1': X0 + W * RES, 'z1': -HALF, 'x2': HALF, 'z2': HALF},
    ]

    np.savez(OUT_NPZ, walls=walls, floor=floor, walk=walk, main=main, blocked=blocked,
             xs=xs, zs=zs, RES=RES, X0=X0, Z0=Z0)

    lines = []
    lines.append('// GENERATED by tools/gm_construct/gen_collision.py from public/models/gm_construct.glb — do not edit by hand.')
    lines.append('// GM_CONSTRUCT flat 2D collision at player height (game y 0.30..1.15) plus void blockers.')
    lines.append('// Coordinates: x = east, z = south, y = up. Game frame = raw model + offset (17.36, 1.48, 9.6).')
    lines.append('// Blockers: kind "wall" = real walls/props; kind "void" = no ground floor or unreachable pocket')
    lines.append('// (upper decks, buildings, fenced east strip, outside the model) so the nav grid only contains playable ground.')
    lines.append('export const GM_CONSTRUCT_CUTS = ' + json.dumps(CUTS) + ';')
    lines.append('export const gmConstructBoxes = [')
    for b in wall_boxes:
        lines.append('  ' + json.dumps({**b, 'kind': 'wall'}, separators=(',', ':')) + ',')
    for b in void_boxes:
        lines.append('  ' + json.dumps({**b, 'kind': 'void'}, separators=(',', ':')) + ',')
    lines.append('];')
    lines.append(f'// {len(wall_boxes)} wall boxes + {len(void_boxes)} void boxes')
    open(OUT_JS, 'w').write('\n'.join(lines) + '\n')
    print('wrote', OUT_JS, 'wall boxes', len(wall_boxes), 'void boxes', len(void_boxes))
    print('walk cells', int(walk.sum()), 'main', int(main.sum()), 'reachable ratio', round(float(main.sum()) / max(1, int(walk.sum())), 3))


if __name__ == '__main__':
    main()
