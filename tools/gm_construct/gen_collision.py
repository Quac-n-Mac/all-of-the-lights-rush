#!/usr/bin/env python3
"""Generate GM_CONSTRUCT multi-level collision, floor heights and water region from the GLB.

The imported gm_construct model is a 0.01-scale Sketchfab/MDR rip whose raw footprint is
78 x 111 m; real GMod gm_construct is ~178 x 279 m (7,000 x 11,000 Hammer units), so the whole
model is scaled by SCALE = 2.4 (game coords = (raw + OFF) * SCALE) and the arena becomes 384 m.

Collision model (same shape as gmmallparkingCollision.js):
  * solidBoxes  y-banded AABBs from wall triangles (kind "wall") so doorways stay open (lintels sit
                above the 0.25..1.75 m body band) and stacked floors collide separately.
  * floor grid  1 m cells with the walkable floor heights that are reachable on foot from the yard
                (BFS over 0.5 m sub-cells with <= 0.5 m rise per step; stairs and ramps connect).
                Cells without a reachable floor return a high sentinel from floorAt() so the void
                outside the walkable map blocks movement like a wall.
  * waterAt()   lake surface height inside the water_13 rectangle.

Outputs: src/maps/gmconstructCollision.js and /tmp/gc_poi_grid.npz (for plan_pois.py).
Run: python3 tools/gm_construct/gen_collision.py [--debug]
"""
import base64
import json
import os
import struct
import sys

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
GLB = os.path.join(ROOT, 'public/models/gm_construct.glb')
OUT_JS = os.path.join(ROOT, 'src/maps/gmconstructCollision.js')
OUT_NPZ = '/tmp/gc_poi_grid.npz'

SCALE = 2.4                       # raw model -> real GMod scale (1 unit = 0.0254 m)
OFF_RAW = np.array([17.36, 1.48, 9.6])   # original raw->old game offset (112 m version)
OFF = OFF_RAW * SCALE             # (41.664, 3.552, 23.04)
SIZE = 384                        # arena size (m); model footprint 188 x 267 m sits inside
RES = 0.25                        # collision raster cell (m)
X0, Z0 = -95.0, -135.0            # raster origin
W, H = 760, 1080                  # 190 x 270 m raster at 0.25 m (covers the scaled footprint)
Y_LO, Y_HI = -20.0, 14.0          # wall band range (scaled metres; basement .. upper floors)
BAND = 0.5
NBY = int(round((Y_HI - Y_LO) / BAND))
FLOOR_MAX_Y = 13.5                # ignore roof decks above this
STEP_BFS = 0.3                    # max rise per 0.25 m sub-cell step
GX0, GZ0, GNX, GNZ = -95, -135, 190, 270   # 1 m floor grid
FLOOR_Y_OFF = 20.0                # floor blob encoding: dm value = (y + 20) * 10 (matches floorAt decode)
VOID_Y = 60.0                     # floorAt() sentinel for non-walkable cells (blocks movement)

TERRAIN_MATS = ('gm_construct/grass_13', 'gm_construct/grass-sand_13', 'gm_construct/construct_concrete_ground',
                'gm_construct/construct_concrete_floor', 'gm_construct/wall_bottom')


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
    mats = []

    def collect(ni):
        n = j['nodes'][ni]
        if 'mesh' in n:
            for pr in j['meshes'][n['mesh']]['primitives']:
                pos = (acc(pr['attributes']['POSITION']).astype(np.float64) + OFF_RAW) * SCALE
                idx = acc(pr['indices']).astype(np.int64).reshape(-1)
                tris.append(pos[idx].reshape(-1, 3, 3))
                mn = j['materials'][pr['material']]['name'] if 'material' in pr else '?'
                mats.append(np.full(len(idx) // 3, mn, dtype=object))
        for c in n.get('children', []):
            collect(c)

    collect(name2i['map'])
    return np.concatenate(tris), np.concatenate(mats)


def raster_walls(T, sel):
    """Voxelise wall triangles conservatively: every 0.25 m cell overlapping the triangle's 2D AABB gets its y-band."""
    vox = np.zeros((NBY, H, W), dtype=bool)
    for tri in T[sel]:
        y1 = tri[:, 1].min(); y2 = tri[:, 1].max()
        if y2 <= Y_LO or y1 >= Y_HI:
            continue
        # Shrink tiny diagonal over-coverage: use the triangle AABB pulled in by half a cell.
        ax = max(0, int(np.floor((tri[:, 0].min() - X0) / RES + 0.5))); bx = min(W - 1, int(np.floor((tri[:, 0].max() - X0) / RES - 0.5)))
        az = max(0, int(np.floor((tri[:, 2].min() - Z0) / RES + 0.5))); bz = min(H - 1, int(np.floor((tri[:, 2].max() - Z0) / RES - 0.5)))
        if ax > bx or az > bz:
            ax = max(0, int(np.floor((tri[:, 0].min() - X0) / RES))); bx = min(W - 1, int(np.floor((tri[:, 0].max() - X0) / RES)))
            az = max(0, int(np.floor((tri[:, 2].min() - Z0) / RES))); bz = min(H - 1, int(np.floor((tri[:, 2].max() - Z0) / RES)))
            if ax > bx or az > bz:
                continue
        b0 = max(0, int(np.floor((y1 - Y_LO) / BAND)))
        b1 = min(NBY - 1, int(np.ceil((y2 - Y_LO) / BAND)) - 1) if y2 > y1 else min(NBY - 1, int(np.floor((y1 - Y_LO) / BAND)))
        vox[b0:b1 + 1, az:bz + 1, ax:bx + 1] = True
    return vox


def floor_samples(T, ny, nrm, sel):
    """Per-cell list of walkable floor heights (plane height at each 0.5 m cell centre inside the triangle)."""
    cells = {}
    t = T[sel]; n = nrm[sel]
    idxs = np.nonzero(sel)[0]
    for tri, nv in zip(t, n):
        v0, v1, v2 = tri[0], tri[1], tri[2]
        x1 = tri[:, 0].min(); x2 = tri[:, 0].max(); z1 = tri[:, 2].min(); z2 = tri[:, 2].max()
        ax = max(0, int((x1 - X0) / RES)); bx = min(W - 1, int((x2 - X0) / RES))
        az = max(0, int((z1 - Z0) / RES)); bz = min(H - 1, int((z2 - Z0) / RES))
        if ax > bx or az > bz:
            continue
        xs = X0 + (np.arange(ax, bx + 1) + 0.5) * RES
        zs = Z0 + (np.arange(az, bz + 1) + 0.5) * RES
        gx, gz = np.meshgrid(xs, zs)
        # Barycentric 2D inside test (project to xz).
        x_a, z_a = v0[0], v0[2]; x_b, z_b = v1[0], v1[2]; x_c, z_c = v2[0], v2[2]
        den = (z_b - z_c) * (x_a - x_c) + (x_c - x_b) * (z_a - z_c)
        if abs(den) < 1e-9:
            continue
        w0 = ((z_b - z_c) * (gx - x_c) + (x_c - x_b) * (gz - z_c)) / den
        w1 = ((z_c - z_a) * (gx - x_c) + (x_a - x_c) * (gz - z_c)) / den
        w2 = 1.0 - w0 - w1
        inside = (w0 >= -0.02) & (w1 >= -0.02) & (w2 >= -0.02)
        if not inside.any():
            continue
        iy, ix = np.nonzero(inside)
        yy = v0[1] - (nv[0] * (gx[iy, ix] - x_a) + nv[2] * (gz[iy, ix] - z_a)) / nv[1]
        for k in range(len(iy)):
            h = float(yy[k])
            if h < Y_LO or h > FLOOR_MAX_Y:
                continue
            key = (az + int(iy[k]), ax + int(ix[k]))
            cells.setdefault(key, []).append(h)
    return cells


def merge_levels(vals, gap=0.22):
    vals = sorted(vals)
    out = []
    cur = [vals[0]]
    for v in vals[1:]:
        if v - cur[-1] <= gap:
            cur.append(v)
        else:
            out.append(sum(cur) / len(cur)); cur = [v]
    out.append(sum(cur) / len(cur))
    return out


def main():
    debug = '--debug' in sys.argv
    T, M = load_glb(GLB)
    v0 = T[:, 0]; v1 = T[:, 1]; v2 = T[:, 2]
    nrm = np.cross(v1 - v0, v2 - v0)
    ln = np.linalg.norm(nrm, axis=1); ln[ln < 1e-12] = 1.0; nrm = nrm / ln[:, None]
    ny = nrm[:, 1]
    tmin = T.min(axis=1); tmax = T.max(axis=1)

    terrain = np.isin(M, TERRAIN_MATS)
    # Walls: vertical-ish surfaces (not walkable terrain slopes).
    wall_sel = (np.abs(ny) < 0.45) & (~terrain) & (tmax[:, 1] > Y_LO) & (tmin[:, 1] < Y_HI) & (M != 'water_13')
    # Tiny decal/overlay/foliage cards should not become collision walls.
    small = ((tmax[:, 0] - tmin[:, 0]) < 0.05) & ((tmax[:, 2] - tmin[:, 2]) < 0.05)
    wall_sel &= ~small
    # Stair risers / kerbs / small props (< 1.0 m tall) are steppable, never walls.
    wall_sel &= (tmax[:, 1] - tmin[:, 1]) >= 1.0
    wall_vox = raster_walls(T, wall_sel)
    print('wall voxels', int(wall_vox.sum()), 'cells touched', int(wall_vox.any(axis=0).sum()))

    # Floors: upward-facing surfaces (terrain up to ~60 deg, structures up to ~53 deg).
    floor_sel = (((ny > 0.6) & (~terrain)) | ((ny > 0.5) & terrain)) & (M != 'water_13')
    floor_sel &= (tmin[:, 1] < FLOOR_MAX_Y) & (tmax[:, 1] > Y_LO)
    cells = floor_samples(T, ny, nrm, floor_sel)

    # Merge cell floor candidates and drop blocked levels (wall voxels overlapping the body band).
    levels = {}
    for key, vals in cells.items():
        iz, ix = key
        for y in merge_levels(vals):
            b0 = int((y + 0.25 - Y_LO) / BAND); b1 = int((y + 1.75 - Y_LO) / BAND)
            b0 = max(0, b0); b1 = min(NBY - 1, b1)
            if wall_vox[b0:b1 + 1, iz, ix].any():
                continue
            levels.setdefault(key, []).append(y)
    print('floor cells', len(levels), 'floor levels', sum(len(v) for v in levels.values()))

    # Water rectangle: bounds of the water_13 triangles (scaled).
    wsel = M == 'water_13'
    water_y = float(round(float(np.mean(T[wsel][:, :, 1])), 2)) if wsel.any() else 0.0
    if wsel.any():
        wx1 = float(T[wsel][:, :, 0].min()); wx2 = float(T[wsel][:, :, 0].max())
        wz1 = float(T[wsel][:, :, 2].min()); wz2 = float(T[wsel][:, :, 2].max())
    else:
        wx1 = wx2 = wz1 = wz2 = 0.0
    print('water y', water_y, 'rect', round(wx1, 1), round(wx2, 1), round(wz1, 1), round(wz2, 1))

    # BFS reachability from the yard: find seed cells near (0, 12) at floor ~0 and near old spawns * SCALE.
    def find_seed(x, z, yhint=None):
        ix = int((x - X0) / RES); iz = int((z - Z0) / RES)
        best = None
        for r in range(0, 12):
            for dz in range(-r, r + 1):
                for dx in range(-r, r + 1):
                    if max(abs(dx), abs(dz)) != r:
                        continue
                    kx, kz = ix + dx, iz + dz
                    for y in levels.get((kz, kx), []):
                        if yhint is None or abs(y - yhint) < 0.8:
                            d = dx * dx + dz * dz
                            if best is None or d < best[0]:
                                best = (d, kx, kz, y)
            if best:
                break
        return best

    def bfs(seeds):
        seen = {}            # cell -> sorted reached floor heights
        seen_set = set()     # (iz, ix, round(y, 2)) nodes already reached
        stack = []

        def add(iz, ix, y):
            node = (iz, ix, round(float(y), 2))
            if node in seen_set:
                return
            seen_set.add(node)
            seen.setdefault((iz, ix), []).append(float(y))
            stack.append((iz, ix, float(y)))

        for (sx, sz, sy) in seeds:
            k = (int((sz - Z0) / RES), int((sx - X0) / RES))
            for y in levels.get(k, []):
                if abs(y - sy) <= 0.35:
                    add(k[0], k[1], y)
        while stack:
            iz, ix, y = stack.pop()
            for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
                nk = (iz + dz, ix + dx)
                lv = levels.get(nk)
                if not lv:
                    continue
                lim = STEP_BFS if (dx == 0 or dz == 0) else STEP_BFS * 0.72
                for yy in lv:
                    if yy - y <= lim and y - yy <= lim:
                        add(nk[0], nk[1], yy)
        for k in seen:
            seen[k].sort()
        return seen

    def reach_total(seen):
        return sum(len(v) for v in seen.values())

    # Candidate seeds: every floor cell at lawn height (y in -0.4..0.4) near the old yard centre and old spawns.
    seed0 = find_seed(0, 12, 0.0)
    print('seed0', seed0)
    seen = bfs([(X0 + (seed0[1] + 0.5) * RES, Z0 + (seed0[2] + 0.5) * RES, seed0[3])]) if seed0 else {}
    print('reachable 0.25m cells from seed0:', len(seen), 'levels', reach_total(seen))

    # ---- Open the real interior rooms: carve doorway/ramp connectors to enclosed floor components ----
    from collections import deque
    CARVE_HALF = 1.0      # corridor half-width (m) cleared through walls
    CARVE_RISE = 2.5      # headroom cleared above the ramp (m)
    CARVE_MAX_LEN = 16.0
    CARVE_MAX_SLOPE = 0.42

    def unreachable_components():
        seen_nodes = set()
        for k, yl in seen.items():
            for y in yl:
                seen_nodes.add((k[0], k[1], round(y, 2)))
        comps = []
        visited = set()
        for k, lv in levels.items():
            for y in lv:
                node = (k[0], k[1], round(y, 2))
                if node in visited or node in seen_nodes:
                    continue
                dq = deque([(k, y)]); visited.add(node); members = []
                while dq:
                    kk, yy = dq.popleft(); members.append((kk[0], kk[1], yy))
                    iz, ix = kk
                    for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        nk = (iz + dz, ix + dx); nlv = levels.get(nk)
                        if not nlv:
                            continue
                        for v in nlv:
                            if abs(v - yy) > 0.3:
                                continue
                            nn = (nk[0], nk[1], round(v, 2))
                            if nn in visited or nn in seen_nodes:
                                continue
                            visited.add(nn); dq.append((nk, v))
                if len(members) >= 160:
                    comps.append(members)
        comps.sort(key=len, reverse=True)
        return comps

    def carve(a, b):
        """Clear a walkable ramp corridor from reachable point a=(ix,iz,y) to enclosed point b."""
        ax = X0 + (a[0] + 0.5) * RES; az = Z0 + (a[1] + 0.5) * RES
        bx = X0 + (b[0] + 0.5) * RES; bz = Z0 + (b[1] + 0.5) * RES
        ya, yb = a[2], b[2]
        L = float(np.hypot(bx - ax, bz - az))
        if L < 1e-6:
            return False
        n = max(2, int(L / 0.25) + 1)
        for si in range(n + 1):
            t = si / n
            x = ax + (bx - ax) * t; z = az + (bz - az) * t; y = ya + (yb - ya) * t
            r_cells = int(np.ceil(CARVE_HALF / RES))
            cix = int((x - X0) / RES); ciz = int((z - Z0) / RES)
            b0 = max(0, int(np.floor((y - 0.4 - Y_LO) / BAND)))
            b1 = min(NBY - 1, int(np.ceil((y + CARVE_RISE - Y_LO) / BAND)) - 1)
            for dz in range(-r_cells, r_cells + 1):
                for dx in range(-r_cells, r_cells + 1):
                    if dx * dx + dz * dz > (CARVE_HALF / RES) ** 2 + 0.01:
                        continue
                    iz = ciz + dz; ix = cix + dx
                    if iz < 0 or ix < 0 or iz >= H or ix >= W:
                        continue
                    wall_vox[b0:b1 + 1, iz, ix] = False
                    if dx * dx + dz * dz <= (0.62 / RES) ** 2 + 0.01:
                        lv = levels.setdefault((iz, ix), [])
                        if not any(abs(v - y) < 0.2 for v in lv):
                            lv.append(y)
                            lv.sort()
        return True

    connectors = []
    tried = set()
    prev_reach = reach_total(seen)
    for _pass in range(8):
        comps = unreachable_components()
        if not comps:
            break
        opened = 0
        for comp in comps[:8]:
            step = max(1, len(comp) // 160)
            cset = comp[::step]
            best = None
            R = int(np.ceil(CARVE_MAX_LEN / RES))
            for (iz, ix, y) in cset:
                for rr in range(1, R + 1, 2):
                    found_ring = False
                    for dz in range(-rr, rr + 1, 2):
                        for dx in range(-rr, rr + 1, 2):
                            if max(abs(dx), abs(dz)) != rr:
                                continue
                            nk = (iz + dz, ix + dx)
                            ryl = seen.get(nk)
                            if not ryl:
                                continue
                            d = float(np.hypot(dx, dz)) * RES
                            for ry in ryl:
                                dy = abs(y - ry)
                                if d > CARVE_MAX_LEN or dy > d * CARVE_MAX_SLOPE + 0.35:
                                    continue
                                cost = d + 2.5 * dy
                                if best is None or cost < best[0]:
                                    best = (cost, (nk[1], nk[0], ry), (ix, iz, y), d, dy)
                                    found_ring = True
                    if best and rr * RES > best[3] + 2.0:
                        break
            if best is None:
                continue
            _, a, b, d, dy = best
            key = (a[0], a[1], b[0], b[1])
            if key in tried:
                continue
            tried.add(key)
            if carve(a, b):
                connectors.append((round(X0 + (a[0] + 0.5) * RES, 1), round(Z0 + (a[1] + 0.5) * RES, 1), round(a[2], 2),
                                   round(X0 + (b[0] + 0.5) * RES, 1), round(Z0 + (b[1] + 0.5) * RES, 1), round(b[2], 2)))
                opened += 1
        seen = bfs([(X0 + (seed0[1] + 0.5) * RES, Z0 + (seed0[2] + 0.5) * RES, seed0[3])])
        print('carve pass', _pass, 'opened', opened, 'reachable now', len(seen))
        if not opened or len(seen) == prev_reach:
            break
        prev_reach = reach_total(seen)
    print('connectors:', connectors)

    # 1 m floor grid from reachable sub-cells.
    grid = {}
    for (iz, ix), yl in seen.items():
        cx = X0 + (ix + 0.5) * RES; cz = Z0 + (iz + 0.5) * RES
        gx = int(np.floor(cx - GX0)); gz = int(np.floor(cz - GZ0))
        if 0 <= gx < GNX and 0 <= gz < GNZ:
            for y in yl:
                grid.setdefault((gz, gx), []).append(y)
    floor_grid = {}
    for k, vals in grid.items():
        merged = merge_levels(vals, gap=0.4)
        # drop tiny slivers: each merged level needs >= 1 sub-cell (always true); keep up to 4 levels
        if merged:
            floor_grid[k] = [float(v) for v in merged[:4]]
    print('floor grid 1m cells', len(floor_grid), 'levels', sum(len(v) for v in floor_grid.values()))
    ys = [y for v in floor_grid.values() for y in v]
    print('level height histogram:', {round(a, 1): 0 for a in []} or sorted(set(round(y, 1) for y in ys))[:24])

    # Wall boxes: per cell merge wall bands into [y1, y2] intervals (gaps <= 0.6 m merged), then 2D merge.
    cell_iv = {}
    anyw = wall_vox.any(axis=0)
    for iz, ix in zip(*np.nonzero(anyw)):
        bands = np.nonzero(wall_vox[:, iz, ix])[0]
        ivs = []
        s = bands[0]; prev = bands[0]
        for b in bands[1:]:
            if b - prev <= 1:
                prev = b
            else:
                ivs.append((Y_LO + s * BAND, Y_LO + (prev + 1) * BAND)); s = b; prev = b
        ivs.append((Y_LO + s * BAND, Y_LO + (prev + 1) * BAND))
        cell_iv[(int(iz), int(ix))] = [iv for iv in ivs if iv[1] - iv[0] >= 0.4]

    # Only keep wall boxes that can matter: bands intersecting [-4, Y_HI] (basement .. upper floors).
    boxes = []
    for iv in [(-4.0, 0.5), (-1.5, 1.5)]:
        pass
    # Group by interval rounded to 0.5 m.
    by_iv = {}
    for k, ivs in cell_iv.items():
        for (a, b) in ivs:
            if b < -5.0 or a > 13.0:
                continue
            a2 = max(-6.0, round(a * 2) / 2); b2 = min(Y_HI, round(b * 2) / 2)
            by_iv.setdefault((a2, b2), set()).add(k)
    import sys as _sys
    _sys.setrecursionlimit(10000)
    nbox = 0
    for (a, b), cells_set in by_iv.items():
        # greedy rectangle merge on 0.5 m cells
        remaining = set(cells_set)
        for k in sorted(cells_set):
            if k not in remaining:
                continue
            iz, ix = k
            w = 1
            while (iz, ix + w) in remaining:
                w += 1
            hgt = 1
            while all((iz + hgt, ix + x) in remaining for x in range(w)):
                hgt += 1
            for dz in range(hgt):
                for dx in range(w):
                    remaining.discard((iz + dz, ix + dx))
            boxes.append((round(X0 + ix * RES, 2), round(Z0 + iz * RES, 2), round(X0 + (ix + w) * RES, 2), round(Z0 + (iz + hgt) * RES, 2), a, b))
            nbox += 1
    print('wall boxes', nbox, 'for', len(by_iv), 'y-intervals')

    # ---- Debug image ----
    if debug:
        from PIL import Image
        img = np.zeros((H, W, 3), dtype=np.uint8)
        wv = wall_vox.any(axis=0)
        img[wv] = (150, 40, 40)
        for (iz, ix), yl in seen.items():
            y = min(yl)
            if y < -1.0:
                col = (80, 140, 255)
            elif y < 0.45:
                col = (70, 210, 130)
            elif y < 2.5:
                col = (240, 200, 60)
            else:
                col = (250, 130, 60)
            img[iz, ix] = col
        im = Image.fromarray(img[::-1]).resize((W // 2, H // 2), Image.NEAREST)
        im.save('/tmp/gc/reach.png')
        print('saved /tmp/gc/reach.png')

    nodes = [(k[0], k[1], y) for k, yl in seen.items() for y in yl]
    np.savez(OUT_NPZ, seen_iz=np.array([n[0] for n in nodes]), seen_ix=np.array([n[1] for n in nodes]),
             seen_y=np.array([n[2] for n in nodes]), RES=RES, X0=X0, Z0=Z0)

    # ---- JS output ----
    blob = bytearray()
    keys = sorted(floor_grid.keys())
    blob += struct.pack('<I', len(keys))
    for (gz, gx) in keys:
        blob += struct.pack('<I', gz * GNX + gx)
    for (gz, gx) in keys:
        lv = floor_grid[(gz, gx)]
        blob.append(len(lv))
        for y in lv:
            raw = int(round((y + FLOOR_Y_OFF) * 10))
            blob += struct.pack('<H', raw & 0xffff)
    b64 = base64.b64encode(bytes(blob)).decode('ascii')

    L = []
    L.append('// GENERATED by tools/gm_construct/gen_collision.py from public/models/gm_construct.glb — do not edit by hand.')
    L.append('// GM_CONSTRUCT multi-level collision at real GMod scale (x%.1f): y-banded wall boxes + reachable 1 m floor grid.' % SCALE)
    L.append('// Coordinates: x = east, z = south, y = up. Game frame = (raw model + (17.36, 1.48, 9.6)) * %.1f.' % SCALE)
    L.append('// solidBoxes carry a y band {y1,y2}: a box blocks only a mover whose body band [feet+0.25, feet+1.75] overlaps it.')
    L.append('// floorAt(x, z, yRef) returns the walkable floor nearest to (and not above) yRef + STEP_UP; non-walkable cells return VOID_Y.')
    L.append('export const SCALE = %s;' % SCALE)
    L.append('export const SIZE = %d;' % SIZE)
    L.append('export const GX0 = %d, GZ0 = %d, GNX = %d, GNZ = %d, CELL = 1;' % (GX0, GZ0, GNX, GNZ))
    L.append('export const STEP_UP = 0.55;')
    L.append('export const VOID_Y = %.1f;' % VOID_Y)
    L.append('export const BOUNDS = { minX: %.2f, maxX: %.2f, minZ: %.2f, maxZ: %.2f, minY: %.2f, maxY: %.2f };' % (
        X0, X0 + W * RES, Z0, Z0 + H * RES, Y_LO, Y_HI))
    L.append('export const WATER_Y = %.2f;' % water_y)
    L.append('export const WATER_RECT = { x1: %.2f, z1: %.2f, x2: %.2f, z2: %.2f };' % (wx1, wz1, wx2, wz2))
    L.append('export function waterAt(x, z) {')
    L.append('  return x >= WATER_RECT.x1 && x <= WATER_RECT.x2 && z >= WATER_RECT.z1 && z <= WATER_RECT.z2 ? WATER_Y : null;')
    L.append('}')
    L.append('export const gmConstructBoxes = [')
    for (x1, z1, x2, z2, a, b) in boxes:
        L.append('  ' + json.dumps({'x1': x1, 'z1': z1, 'x2': x2, 'z2': z2, 'y1': round(a, 2), 'y2': round(b, 2), 'kind': 'wall'}, separators=(',', ':')) + ',')
    L.append('];')
    L.append('// %d wall boxes; floor grid %d cells (%d levels); water y %.2f in rect (%s).' % (len(boxes), len(floor_grid), sum(len(v) for v in floor_grid.values()), water_y, (round(wx1, 1), round(wz1, 1), round(wx2, 1), round(wz2, 1))))
    L.append('const FLOOR_B64 = ' + json.dumps(b64) + ';')
    L.append('''
let cellOff = null;
let floorBlob = null;
function initFloor() {
  if (cellOff) return;
  let raw;
  if (typeof atob === 'function') {
    const s = atob(FLOOR_B64);
    raw = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) raw[i] = s.charCodeAt(i);
  } else {
    raw = new Uint8Array(Buffer.from(FLOOR_B64, 'base64'));
  }
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const count = dv.getUint32(0, true);
  cellOff = new Int32Array(GNX * GNZ).fill(-1);
  let off = 4 + count * 4;
  for (let k = 0; k < count; k++) {
    const ci = dv.getUint32(4 + k * 4, true);
    cellOff[ci] = off;
    off += 1 + raw[off] * 2;
  }
  floorBlob = raw;
}
function offsetAt(x, z) {
  initFloor();
  const ix = Math.floor(x - GX0), iz = Math.floor(z - GZ0);
  if (ix < 0 || iz < 0 || ix >= GNX || iz >= GNZ) return -1;
  return cellOff[iz * GNX + ix];
}
// Reachable walkable floor heights at (x, z), ascending. Empty for solid/void cells.
export function floorLevelsAt(x, z) {
  const off = offsetAt(x, z);
  if (off < 0) return [];
  const b = floorBlob, n = b[off], out = [];
  for (let k = 0; k < n; k++) {
    const o = off + 1 + k * 2;
    const raw = b[o] | (b[o + 1] << 8);
    out.push(((raw & 0x7fff) << 16 >> 16) / 10 - 20);
  }
  return out;
}
// Walkable floor at (x, z) for a mover coming from yRef: highest reachable floor <= yRef + STEP_UP,
// otherwise the lowest floor above (a raised deck blocks a grounded mover). Void cells return VOID_Y.
export function floorAt(x, z, yRef = 0) {
  const off = offsetAt(x, z);
  if (off < 0) return VOID_Y;
  const b = floorBlob, n = b[off];
  if (!n) return VOID_Y;
  const lim = (Number.isFinite(yRef) ? yRef : 0) + STEP_UP;
  let best = -Infinity, low = Infinity;
  for (let k = 0; k < n; k++) {
    const o = off + 1 + k * 2;
    const raw = b[o] | (b[o + 1] << 8);
    const y = ((raw & 0x7fff) << 16 >> 16) / 10 - 20;
    if (y <= lim && y > best) best = y;
    if (y < low) low = y;
  }
  return best > -Infinity ? best : low;
}
''')
    open(OUT_JS, 'w').write('\n'.join(L) + '\n')
    print('wrote', OUT_JS, os.path.getsize(OUT_JS), 'bytes')


if __name__ == '__main__':
    main()
