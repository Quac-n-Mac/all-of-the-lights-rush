#!/usr/bin/env python3
"""Plan GM_CONSTRUCT gameplay POIs (lockers, spawns, nextbot spawns, powerups) on the generated collision.

Run after tools/gm_construct/gen_collision.py:  python3 tools/gm_construct/plan_pois.py
Writes /tmp/gc/pois.json (final scaled game coordinates) and prints the chosen sets.
"""
import json
import math
import os

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BOXES_JS = os.path.join(ROOT, 'src/maps/gmconstructCollision.js')
GRID = '/tmp/gc_poi_grid.npz'
OUT = '/tmp/gc/pois.json'
BOUND = 384 / 2 - 0.75
RANGES = {
    'lake': (-0.7, 0.4), 'yard': (-0.7, 3.8), 'hill_west': (-0.7, 4.0),
    'east_ridge': (-0.7, 4.0), 'west_approach': (-0.7, 4.5), 'mirror_room': (-6.5, -5.2), 'south_yard': (-0.7, 4.5),
    'white_room': (-3.3, -2.0), 'south_west': (-0.7, 10.4), 'hangar': (-0.7, 10.4),
}

ROOMS = [
    ('lake', 'LAKE', -32, -132, 86, -25, 'grass', 'C1', '#7fc4ff', '#12324a'),
    ('yard', 'MAIN YARD', -60, -25, 60, 45, 'grass', 'C2', '#8fce6a', '#1b2a1c'),
    ('hill_west', 'WEST HILL', -94, -25, -60, 70, 'grass', 'C4', '#ffcf5a', '#232019'),
    ('east_ridge', 'EAST RIDGE', 60, -25, 94, 70, 'concrete', 'C5', '#9fe7ff', '#14232b'),
    ('west_approach', 'WEST APPROACH', -60, 45, -28, 70, 'concrete', 'C6', '#ffb347', '#211d18'),
    ('mirror_room', 'MIRROR ROOM', -28, 45, 22, 72, 'concrete', 'C7', '#9fe7ff', '#14232b'),
    ('south_yard', 'SOUTH YARD', 22, 45, 60, 70, 'concrete', 'C8', '#d9d2c4', '#1c2126'),
    ('white_room', 'WHITE ROOM', -37, 72, 22, 134, 'concrete', 'C9', '#f2f2f2', '#26262a'),
    ('south_west', 'SOUTH DECK', -94, 70, -37, 134, 'concrete', 'C10', '#ffe2a8', '#262218'),
    ('hangar', 'HANGAR', 22, 70, 94, 134, 'concrete', 'C11', '#ff8f6b', '#261a16'),
]


def load_boxes():
    boxes = []
    for line in open(BOXES_JS).read().splitlines():
        line = line.strip().rstrip(',')
        if line.startswith('{') and '"x1"' in line:
            boxes.append(json.loads(line))
    return boxes


def main():
    boxes = load_boxes()
    g = np.load(GRID)
    RES = float(g['RES']); X0 = float(g['X0']); Z0 = float(g['Z0'])
    nodes = list(zip(g['seen_iz'].tolist(), g['seen_ix'].tolist(), g['seen_y'].tolist()))
    # 1 m floor levels from reachable 0.25 m nodes.
    cells = {}
    for iz, ix, y in nodes:
        cx = X0 + (ix + 0.5) * RES; cz = Z0 + (iz + 0.5) * RES
        gx = int(math.floor(cx)); gz = int(math.floor(cz))
        cells.setdefault((gx, gz), []).append(y)
    grid = {}
    for k, ys in cells.items():
        ys = sorted(ys); merged = []
        cur = [ys[0]]
        for v in ys[1:]:
            if v - cur[-1] <= 0.4:
                cur.append(v)
            else:
                merged.append(sum(cur) / len(cur)); cur = [v]
        merged.append(sum(cur) / len(cur))
        grid[k] = merged

    def levels_at(x, z):
        return grid.get((int(math.floor(x)), int(math.floor(z))), [])

    def floor_near(x, z, yref=0.0, rng_=None):
        lv = levels_at(x, z)
        if not lv:
            return None
        if rng_ is not None:
            lv = [v for v in lv if rng_[0] <= v <= rng_[1]]
            if not lv:
                return None
        below = [v for v in lv if v <= yref + 0.6]
        return max(below) if below else min(lv)

    def hits(x, z, r, y):
        if abs(x) > BOUND - r or abs(z) > BOUND - r:
            return True
        for b in boxes:
            if x + r < b['x1'] or x - r > b['x2'] or z + r < b['z1'] or z - r > b['z2']:
                continue
            if b['y2'] < y + 0.25 or b['y1'] > y + 1.75:
                continue
            cx = min(max(x, b['x1']), b['x2']); cz = min(max(z, b['z1']), b['z2'])
            if (x - cx) ** 2 + (z - cz) ** 2 < r * r:
                return True
        return False

    def free(x, z, r, y):
        return not hits(x, z, r, y)

    def room_of(x, z):
        for r in ROOMS:
            if r[2] <= x <= r[4] and r[3] <= z <= r[5]:
                return r
        return None

    rng = np.random.default_rng(7)

    # ---- Lockers: 0.45 m in front of a wall face, front and exit free ----
    lockers = []
    for room in ROOMS:
        rid, name, x1, z1, x2, z2 = room[0], room[1], room[2], room[3], room[4], room[5]
        cands = []
        for b in boxes:
            faces = [((b['x2'] + 0.38, None), (1, 0)), ((b['x1'] - 0.38, None), (-1, 0)),
                     ((None, b['z2'] + 0.38), (0, 1)), ((None, b['z1'] - 0.38), (0, -1))]
            for (fx_, fz_), (fx, fz) in faces:
                if fx_ is not None:
                    pts = [(fx_, (b['z1'] + b['z2']) / 2)] + [(fx_, zz) for zz in np.arange(b['z1'] + 0.8, b['z2'] - 0.79, 0.6)]
                else:
                    pts = [((b['x1'] + b['x2']) / 2, fz_)] + [(xx, fz_) for xx in np.arange(b['x1'] + 0.8, b['x2'] - 0.79, 0.6)]
                for (lx, lz) in pts:
                    if not (x1 + 0.6 <= lx <= x2 - 0.6 and z1 + 0.6 <= lz <= z2 - 0.6):
                        continue
                    y = floor_near(lx, lz, 4.0, RANGES.get(rid))
                    if y is None:
                        continue
                    if b['y2'] < y + 0.25 or b['y1'] > y + 1.75:
                        continue
                    # locker body sits on the wall side; front is 0.45 m into the room
                    frontx = lx + fx * 0.45; frontz = lz + fz * 0.45
                    outx = lx + fx * 0.9; outz = lz + fz * 0.9
                    if not free(lx, lz, 0.30, y):
                        continue
                    if not free(frontx, frontz, 0.5, y) or not free(outx, outz, 0.45, y):
                        continue
                    if floor_near(frontx, frontz, y) is None or abs(floor_near(frontx, frontz, y) - y) > 0.5:
                        continue
                    if any(math.hypot(lx - o['x'], lz - o['z']) < 3.0 for o in lockers):
                        continue
                    cands.append({'room': rid, 'x': round(float(lx), 2), 'z': round(float(lz), 2), 'y': round(float(y), 2),
                                  'f': [fx, fz]})
        # pick up to 2 lockers per room, spread apart
        picked = 0
        for c in cands:
            if picked >= 2:
                break
            if any(math.hypot(c['x'] - o['x'], c['z'] - o['z']) < 14.0 for o in lockers):
                continue
            lockers.append(c); picked += 1
        if picked == 0 and cands:
            lockers.append(cands[0])
    print('lockers', len(lockers))

    def pick_spread(n, r, rooms_filter=None, min_dist=10.0, yref=0.0, prefer=None):
        out = []
        keys = [k for k in grid.keys() if (rooms_filter is None or (room_of(k[0] + 0.5, k[1] + 0.5) or ('',))[0] in rooms_filter)]
        rng.shuffle(keys)
        for (gx, gz) in keys:
            if len(out) >= n:
                break
            x = gx + 0.5; z = gz + 0.5
            rm = room_of(x, z)
            if rm is None:
                continue
            y = floor_near(x, z, 12.0, RANGES.get(rm[0]))
            if y is None:
                continue
            if not free(x, z, r, y):
                continue
            if any(math.hypot(x - o['x'], z - o['z']) < min_dist for o in out):
                continue
            if any(math.hypot(x - o['x'], z - o['z']) < 4.0 for o in lockers):
                continue
            out.append({'x': round(float(x), 2), 'z': round(float(z), 2), 'y': round(float(y), 2)})
        return out

    # Spawns: 18 spread over the outdoor rooms + a few interiors.
    spawns = []
    for rid, cnt in [('yard', 5), ('lake', 3), ('hill_west', 2), ('east_ridge', 2),
                     ('white_room', 2), ('hangar', 2), ('mirror_room', 1), ('south_west', 1), ('south_yard', 1), ('west_approach', 1)]:
        got = pick_spread(cnt, 0.55, rooms_filter={rid}, min_dist=7.0)
        spawns += got
    print('spawns', len(spawns))

    nextbots = []
    for rid, cnt in [('lake', 2), ('hill_west', 1), ('east_ridge', 1), ('white_room', 1), ('hangar', 1), ('south_west', 1), ('yard', 1)]:
        got = pick_spread(cnt, 0.66, rooms_filter={rid}, min_dist=12.0)
        nextbots += got
    print('nextbotSpawns', len(nextbots))

    powerups = []
    for rid, cnt in [('yard', 3), ('lake', 2), ('hill_west', 2), ('east_ridge', 1), ('white_room', 1),
                     ('hangar', 1), ('mirror_room', 1), ('south_west', 1), ('south_yard', 1), ('west_approach', 1)]:
        got = pick_spread(cnt, 0.8, rooms_filter={rid}, min_dist=8.0)
        powerups += got
    print('powerups', len(powerups))

    rooms_out = [{'id': r[0], 'name': r[1], 'x1': r[2], 'z1': r[3], 'x2': r[4], 'z2': r[5], 'floor': r[6], 'tag': r[7], 'accent': r[8], 'fill': r[9]} for r in ROOMS]
    json.dump({'rooms': rooms_out, 'lockers': lockers, 'spawns': spawns, 'nextbots': nextbots, 'powerups': powerups}, open(OUT, 'w'), indent=1)
    print('wrote', OUT)
    for r in rooms_out:
        ins = lambda p: r['x1'] <= p['x'] <= r['x2'] and r['z1'] <= p['z'] <= r['z2']
        print('  room %-14s lockers %d spawns %d nextbots %d powerups %d' % (
            r['id'], sum(1 for l in lockers if ins(l)), sum(1 for s in spawns if ins(s)),
            sum(1 for s in nextbots if ins(s)), sum(1 for s in powerups if ins(s))))


if __name__ == '__main__':
    main()
