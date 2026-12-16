#!/usr/bin/env python3
"""Plan GM_CONSTRUCT gameplay POIs (lockers, spawns, nextbot spawns, powerups) against the generated collision.

Run after tools/gm_construct/gen_collision.py:  python3 tools/gm_construct/plan_pois.py
Prints candidate lists and a suggested POI set; the chosen numbers go into src/maps/gmconstruct.js.
"""
import json, math, os
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BOXES_JS = os.path.join(ROOT, 'src/maps/gmconstructCollision.js')
GRID = '/tmp/gc_poi_grid.npz'
HALF_BOUND = 56 - 0.75


def load_boxes():
    boxes = []
    for line in open(BOXES_JS).read().splitlines():
        line = line.strip().rstrip(',')
        if line.startswith('{') and '"x1"' in line:
            boxes.append(json.loads(line))
    return boxes


def main():
    boxes = load_boxes()
    walls = [b for b in boxes if b['kind'] == 'wall']
    g = np.load(GRID)
    walk_main = g['main']
    RES = float(g['RES']); X0 = float(g['X0']); Z0 = float(g['Z0'])
    H, W = walk_main.shape

    def in_main(x, z):
        ix = int((x - X0) / RES); iz = int((z - Z0) / RES)
        return 0 <= ix < W and 0 <= iz < H and bool(walk_main[iz, ix])

    def hit(x, z, r=0.0, kind=None):
        if abs(x) > HALF_BOUND - r or abs(z) > HALF_BOUND - r:
            return True
        for b in boxes:
            if kind and b.get('kind') != kind:
                continue
            if x + r < b['x1'] or x - r > b['x2'] or z + r < b['z1'] or z - r > b['z2']:
                continue
            cx = min(max(x, b['x1']), b['x2']); cz = min(max(z, b['z1']), b['z2'])
            if (x - cx) ** 2 + (z - cz) ** 2 < max(r, 0.0001) ** 2:
                return True
        return False

    def free(x, z, r):
        return not hit(x, z, r)

    # ---- lockers: 0.42 m in front of a real wall face, front + exit free ----
    cands = []
    for b in walls:
        faces = [((b['x2'] + 0.42, None), (1, 0)), ((b['x1'] - 0.42, None), (-1, 0)),
                 ((None, b['z2'] + 0.42), (0, 1)), ((None, b['z1'] - 0.42), (0, -1))]
        for (fx_, fz_), (fx, fz) in faces:
            if fx_ is not None:
                pts = [(fx_, zz) for zz in np.arange(b['z1'] + 0.9, b['z2'] - 0.89, 0.25)]
            else:
                pts = [(xx, fz_) for xx in np.arange(b['x1'] + 0.9, b['x2'] - 0.89, 0.25)]
            for (x, z) in pts:
                x = round(x, 2); z = round(z, 2)
                if not in_main(x + fx * 0.95, z + fz * 0.95) or not in_main(x + fx * 1.05, z + fz * 1.05):
                    continue
                if not hit(x - fx * 0.36, z - fz * 0.36, 0.09, 'wall'):
                    continue
                fr = (x + fx * 0.95, z + fz * 0.95); ou = (x + fx * 1.05, z + fz * 1.05)
                if not (free(fr[0], fr[1], 0.5) and free(ou[0], ou[1], 0.45)):
                    continue
                px, pz = -fz, fx
                ok = True
                for sgn in (-1, 1):
                    if hit(x + px * 0.58 * sgn - fx * 0.30, z + pz * 0.58 * sgn - fz * 0.30, 0.03, 'wall'):
                        ok = False
                if ok:
                    cands.append((x, z, fx, fz))
    uniq = []
    for c in cands:
        if any(abs(c[0] - u[0]) < 1.5 and abs(c[1] - u[1]) < 1.5 and c[2] == u[2] and c[3] == u[3] for u in uniq):
            continue
        uniq.append(c)

    regions = {
        'lake_north': (-14, 22, -54, -33),
        'lake_south': (-14, 22, -33, -8),
        'yard_west': (-16, 4, -8, 28),
        'yard_east': (4, 24, -8, 28),
        'south_yard': (4, 24, 28, 36),
        'mirror_wall': (-16, 4, 28, 36),
    }
    print('locker candidates', len(uniq))
    for name, (x1, x2, z1, z2) in regions.items():
        lst = [c for c in uniq if x1 <= c[0] <= x2 and z1 <= c[1] <= z2]
        print(' ', name, len(lst), lst[:8])

    # ---- free spot pool for spawns / nextbots / powerups (clearance 1.15 m, main comp) ----
    pool = []
    for iz in range(0, H, 2):
        for ix in range(0, W, 2):
            if not walk_main[iz, ix]:
                continue
            x = round(X0 + (ix + 0.5) * RES, 2); z = round(Z0 + (iz + 0.5) * RES, 2)
            if free(x, z, 1.15):
                pool.append((x, z))
    print('pool r=1.15', len(pool))

    # pick spread across rooms: prefer room centroids / far spots
    def pick_in(x1, x2, z1, z2, n=1, mind=3.0):
        lst = [p for p in pool if x1 <= p[0] <= x2 and z1 <= p[1] <= z2]
        picked = []
        if not lst:
            return picked
        # start from the point closest to the room centre, then farthest-point sample
        cx = (x1 + x2) / 2; cz = (z1 + z2) / 2
        lst.sort(key=lambda p: (p[0] - cx) ** 2 + (p[1] - cz) ** 2)
        picked.append(lst[0])
        while len(picked) < n:
            best = None; bd = -1
            for p in lst:
                d = min(math.hypot(p[0] - q[0], p[1] - q[1]) for q in picked)
                if d > bd and d >= mind:
                    bd = d; best = p
            if best is None:
                break
            picked.append(best)
        return picked

    print('\nspawns per room:')
    spawns = []
    for name, r in regions.items():
        n = 4 if name in ('lake_north', 'lake_south') else 3
        ps = pick_in(*r, n=n, mind=4.0)
        print(' ', name, ps)
        spawns.extend(ps)
    print('\nnextbot spawns:')
    nb = []
    for name, r in regions.items():
        ps = pick_in(*r, n=1, mind=0)
        nb.extend(ps)
    print(nb)
    print('\npowerups per room:')
    pups = []
    for name, r in regions.items():
        ps = pick_in(*r, n=2, mind=3.0)
        pups.extend(ps)
    print(pups)


if __name__ == '__main__':
    main()
