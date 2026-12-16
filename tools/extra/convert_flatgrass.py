#!/usr/bin/env python3
"""Convert the gm_flatgrass port (BeamNG gm_flatgrass building DAEs + Source grass/brick/concrete
textures) into a runtime GLB + layout data for the game.

Usage: python3 tools/extra/convert_flatgrass.py
Reads:  import/extra/src/flatgrass.dae, flatgrassinside.dae
        import/extra/src/GmConstruct/*.png  (original Source textures, from the gm_construct rip)
Writes: public/models/gm_flatgrass.glb
        public/models/gm_flatgrass/ (sky gradient + preview)
        import/extra/layout.json
        import/extra/topdown.png
"""
import os, json, struct, math
import xml.etree.ElementTree as ET
import numpy as np
from PIL import Image, ImageDraw

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC = os.path.join(ROOT, 'import', 'extra', 'src')
OUT_GLB = os.path.join(ROOT, 'public', 'models', 'gm_flatgrass.glb')
OUT_TEXDIR = os.path.join(ROOT, 'public', 'models', 'gm_flatgrass')
OUT_LAYOUT = os.path.join(ROOT, 'import', 'extra', 'layout.json')
OUT_TOPDOWN = os.path.join(ROOT, 'import', 'extra', 'topdown.png')
NS = '{http://www.collada.org/2005/11/COLLADASchema}'

# Decorative world: grass field 360 x 360 m inside the 384 m arena, water ring around it.
FIELD = 360.0          # grass island side
SHORE = 14.0           # shore/sand strip around the grass
WATER_Y = -0.55
PAD = 58.0             # concrete apron around the spawn building

# Z-up (COLLADA) -> Y-up (glTF): (x, y, z) -> (x, z, -y)
R_ZUP = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], dtype=np.float64)


def parse_dae(fn):
    """Return list of (geometry_id, material, positions[N,3] z-up, uvs[N,2], indices[M*3])."""
    root = ET.parse(os.path.join(SRC, fn)).getroot()
    out = []
    for g in root.findall('.//' + NS + 'geometry'):
        mesh = g.find(NS + 'mesh')
        srcs = {}
        for s in mesh.findall(NS + 'source'):
            fa = s.find(NS + 'float_array')
            if fa is not None and fa.text:
                srcs[s.get('id')] = np.fromstring(fa.text, sep=' ', dtype=np.float64)
        verts = mesh.find(NS + 'vertices')
        vkey = verts.find(NS + 'input').get('source')[1:]
        for tri in mesh.findall(NS + 'triangles'):
            ins = tri.findall(NS + 'input')
            stride = max(int(i.get('offset')) for i in ins) + 1
            off = {i.get('semantic'): int(i.get('offset')) for i in ins}
            p = np.fromstring(tri.find(NS + 'p').text, sep=' ', dtype=np.int64).reshape(-1, stride)
            pos = srcs[vkey].reshape(-1, 3)
            uv = srcs[ins[0].get('source')[1:]] if False else None
            uvkey = None
            for i in ins:
                if i.get('semantic') == 'TEXCOORD':
                    uvkey = i.get('source')[1:]
            uv = srcs[uvkey].reshape(-1, 2) if uvkey in srcs else None
            vi = p[:, off['VERTEX']]
            ti = p[:, off['TEXCOORD']] if 'TEXCOORD' in off else None
            ni = p[:, off['NORMAL']] if 'NORMAL' in off else None
            out.append({
                'geo': g.get('id'), 'mat': tri.get('material'),
                'pos': pos, 'uv': uv, 'vi': vi, 'ti': ti, 'ni': ni,
                'ntri': len(p),
            })
    return out


def main():
    os.makedirs(OUT_TEXDIR, exist_ok=True)
    os.makedirs(os.path.dirname(OUT_LAYOUT), exist_ok=True)

    ext = parse_dae('flatgrass.dae')
    inside = parse_dae('flatgrassinside.dae')
    # Visual shell (brick + concrete) + the small annex/interior geometry.
    parts = []
    for t in ext:
        if t['geo'] == 'flatass_004-mesh':
            parts.append(t)
        elif t['geo'] == 'flatass_002-mesh':
            parts.append(t)
    for t in inside:
        if t['geo'] == 'flatass_003-mesh':
            parts.append(t)
    print('building parts:', [(p['geo'], p['mat'], p['ntri']) for p in parts])

    # Node matrix translation (0,-1.61085,0) z-up -> y-up (0,0,1.61085) applied before centring.
    OFF_Z = -1.61085

    def to_world(pos):
        q = pos.copy()
        q[:, 1] += OFF_Z
        return q @ R_ZUP.T

    allw = [to_world(p['pos']) for p in parts]
    mx0 = min(w[:, 0].min() for w in allw); mx1 = max(w[:, 0].max() for w in allw)
    mz0 = min(w[:, 2].min() for w in allw); mz1 = max(w[:, 2].max() for w in allw)
    my0 = min(w[:, 1].min() for w in allw); my1 = max(w[:, 1].max() for w in allw)
    cx = (mx0 + mx1) / 2; cz = (mz0 + mz1) / 2
    print('raw building y-up bounds x %.2f..%.2f y %.2f..%.2f z %.2f..%.2f' % (mx0, mx1, my0, my1, mz0, mz1))
    print('offset applied: (-%.2f, -%.2f, -%.2f)' % (cx, my0, cz))

    # ---- textures (original Source textures from the gm_construct rip) ----
    def load_tex(name, size, mode='RGB', q=84):
        im = Image.open(os.path.join(SRC, 'GmConstruct', name)).convert(mode)
        if im.size[0] != size:
            im = im.resize((size, size), Image.LANCZOS)
        import io
        buf = io.BytesIO(); im.save(buf, 'JPEG', quality=q)
        return buf.getvalue()

    tex_grass = load_tex('grass1.png', 1024, q=80)
    tex_brick = load_tex('brickwall003a.png', 512, q=86)
    tex_concrete = load_tex('concretefloor008a.png', 512, q=86)
    tex_ground = load_tex('construct_concrete_ground.png', 512, q=84)
    # sand / shore tone derived from the concrete ground
    im = Image.open(os.path.join(SRC, 'GmConstruct', 'construct_concrete_ground.png')).convert('RGB').resize((512, 512), Image.LANCZOS)
    r, g, b = im.split()
    r = r.point(lambda v: min(255, int(v * 1.02 + 34)))
    g = g.point(lambda v: min(255, int(v * 0.95 + 20)))
    b = b.point(lambda v: min(255, int(v * 0.72 - 6)))
    import io
    buf = io.BytesIO(); Image.merge('RGB', (r, g, b)).save(buf, 'JPEG', quality=84)
    tex_sand = buf.getvalue()

    # ---- build geometry buffers ----
    meshes = []      # (material, positions, normals, uvs, indices)

    def add_mesh(mat, pos, uvs, idx, normals=None):
        pos = np.asarray(pos, dtype=np.float32)
        idx = np.asarray(idx, dtype=np.uint32).reshape(-1)
        if normals is None:
            n = np.zeros_like(pos)
            tri = idx.reshape(-1, 3)
            fn = np.cross(pos[tri[:, 1]] - pos[tri[:, 0]], pos[tri[:, 2]] - pos[tri[:, 0]])
            for k in range(3):
                np.add.at(n, tri[:, k], fn)
            ln = np.linalg.norm(n, axis=1); ln[ln == 0] = 1
            n /= ln[:, None]
            normals = n
        meshes.append({'mat': mat, 'pos': pos.astype(np.float32), 'uv': np.asarray(uvs, dtype=np.float32),
                       'nrm': np.asarray(normals, dtype=np.float32), 'idx': idx})

    for p in parts:
        w = to_world(p['pos']) - np.array([cx, my0, cz])
        matname = p['mat'].lower()
        if 'brick' in matname: mat = 'brick'
        elif 'concrete' in matname: mat = 'concrete'
        else: mat = 'annex'
        pos = w[p['vi']]
        uv = p['uv'][p['ti']].copy() if p['uv'] is not None else np.zeros((len(p['vi']), 2))
        # DAE UVs are already world-scaled (1 unit ~ 1.6 m); keep them.
        nrm = None
        add_mesh(mat, pos, uv, np.arange(len(pos)), None)

    b_min = np.array([min(m['pos'][:, 0].min() for m in meshes), min(m['pos'][:, 1].min() for m in meshes), min(m['pos'][:, 2].min() for m in meshes)])
    b_max = np.array([max(m['pos'][:, 0].max() for m in meshes), max(m['pos'][:, 1].max() for m in meshes), max(m['pos'][:, 2].max() for m in meshes)])
    print('building final bounds', b_min.round(2), b_max.round(2))

    def quad(mat, x0, z0, x1, z1, y, tile):
        pos = [(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)]
        uv = [(x0 / tile, z0 / tile), (x1 / tile, z0 / tile), (x1 / tile, z1 / tile), (x0 / tile, z1 / tile)]
        add_mesh(mat, pos, uv, [0, 2, 1, 0, 3, 2], normals=[(0, 1, 0)] * 4)

    # Concrete apron around the spawn building, grass island, sand shore ring, water plane.
    quad('concrete', -PAD / 2, -PAD / 2, PAD / 2, PAD / 2, 0.03, 4.0)
    H = FIELD / 2
    quad('grass', -H, -H, H, H, 0.0, 7.0)
    S = H + SHORE
    # sand shore: 4 strips around the grass (top side up)
    for (x0, z0, x1, z1) in [(-S, -S, S, -H), (-S, H, S, S), (-S, -H, -H, H), (H, -H, S, H)]:
        quad('sand', x0, z0, x1, z1, -0.06, 6.0)
    # water: everything below the shore, drawn as one big translucent plane
    quad('water', -400, -400, 400, 400, WATER_Y, 40.0)

    # ---- collision: wall segments at player height (0.3..1.9 m) on a 1 m grid ----
    # Curved walls are thin, so mark every cell whose centre is within 0.55 m of a wall triangle's
    # XZ edge; also mark the raised annex room (floor at y=0.8, too high to step onto).
    gx0, gz0, gn = -32, -32, 64
    xs = gx0 + np.arange(gn) + 0.5; zs = gz0 + np.arange(gn) + 0.5
    GX, GZ = np.meshgrid(xs, zs)
    P2 = np.stack([GX.ravel(), GZ.ravel()], 1)
    d2 = np.full(gn * gn, 99.0)
    segs = []
    for m in meshes:
        if m['mat'] == 'water': continue
        pos = m['pos']; idx = m['idx'].reshape(-1, 3)
        for tri in idx:
            a, b, c = pos[tri[0]], pos[tri[1]], pos[tri[2]]
            n = np.cross(b - a, c - a); ln = np.linalg.norm(n)
            if ln < 1e-9: continue
            if abs(n[1] / ln) > 0.6: continue
            if max(a[1], b[1], c[1]) < 0.3 or min(a[1], b[1], c[1]) > 1.9: continue
            segs.append((a, b)); segs.append((b, c)); segs.append((c, a))
    for p, q in segs:
        A = p[[0, 2]]; B = q[[0, 2]]; AB = B - A; L2 = AB @ AB
        if L2 < 1e-9: continue
        tt = np.clip(((P2 - A) @ AB) / L2, 0, 1)
        proj = A + tt[:, None] * AB
        d2 = np.minimum(d2, ((P2 - proj) ** 2).sum(1))
    occ = (d2 < 0.55 * 0.55).reshape(gn, gn)
    # raised annex room (base-frame bounds x 8.39..19.91, z -8.15..9.77; shifted by z -0.81)
    for (rx0, rz0, rx1, rz1) in [(8.2, -9.0, 20.1, 9.0)]:
        occ[max(0, int(rz0 - gz0)):int(rz1 - gz0) + 1, max(0, int(rx0 - gx0)):int(rx1 - gx0) + 1] = True

    # merge occupancy into rectangles (greedy rows)
    rects = []
    used = np.zeros_like(occ)
    for iz in range(gn):
        ix = 0
        while ix < gn:
            if occ[iz, ix] and not used[iz, ix]:
                x1 = ix
                while x1 + 1 < gn and occ[iz, x1 + 1] and not used[iz, x1 + 1]: x1 += 1
                z1 = iz
                while z1 + 1 < gn and all(occ[z1 + 1, x] and not used[z1 + 1, x] for x in range(ix, x1 + 1)): z1 += 1
                used[iz:z1 + 1, ix:x1 + 1] = True
                rects.append({'x1': gx0 + ix, 'z1': gz0 + iz, 'x2': gx0 + x1 + 1, 'z2': gz0 + z1 + 1})
                ix = x1 + 1
            else:
                ix += 1
    print('solid rects:', len(rects), 'cells:', int(occ.sum()))

    # topdown preview
    scale = 10
    img = Image.new('RGB', (gn * scale, gn * scale), (46, 96, 48))
    dr = ImageDraw.Draw(img)
    for iz in range(gn):
        for ix in range(gn):
            if occ[iz, ix]:
                dr.rectangle([ix * scale, iz * scale, (ix + 1) * scale - 1, (iz + 1) * scale - 1], fill=(120, 116, 108))
    img.save(OUT_TOPDOWN)

    # ---- GLB writer ----
    bin_parts = []; views = []; accessors = []

    def add_view(data, target=None):
        while len(bin_parts) % 4: bin_parts.append(b'\0')
        off = sum(len(b) for b in bin_parts)
        bin_parts.append(data)
        v = {'buffer': 0, 'byteOffset': off, 'byteLength': len(data)}
        if target: v['target'] = target
        views.append(v); return len(views) - 1

    def add_acc(arr, ctype, atype, target=None, minmax=False):
        data = arr.tobytes()
        v = add_view(data, target)
        a = {'bufferView': v, 'componentType': ctype, 'count': int(arr.shape[0]) if arr.ndim > 1 else int(arr.size), 'type': atype}
        if ctype == 5126 and arr.dtype == np.float32 and minmax:
            a['min'] = [float(x) for x in arr.min(0)]
            a['max'] = [float(x) for x in arr.max(0)]
        accessors.append(a); return len(accessors) - 1

    images = [('grass', tex_grass), ('brick', tex_brick), ('concrete', tex_concrete), ('ground', tex_ground), ('sand', tex_sand)]
    imgs_json = []; tex_json = []; mat_json = []
    matdefs = {
        'grass':    {'tex': 0, 'color': [1, 1, 1, 1], 'rough': 0.95, 'metal': 0.0},
        'brick':    {'tex': 1, 'color': [1, 0.94, 0.88, 1], 'rough': 0.9, 'metal': 0.0},
        'concrete': {'tex': 2, 'color': [0.94, 0.94, 0.92, 1], 'rough': 0.88, 'metal': 0.0},
        'annex':    {'tex': 3, 'color': [0.8, 0.8, 0.78, 1], 'rough': 0.9, 'metal': 0.0},
        'sand':     {'tex': 4, 'color': [1, 1, 1, 1], 'rough': 0.95, 'metal': 0.0},
        'water':    {'tex': None, 'color': [0.09, 0.32, 0.46, 0.78], 'rough': 0.08, 'metal': 0.0, 'blend': True},
    }
    for i, (name, data) in enumerate(images):
        v = add_view(data)
        imgs_json.append({'bufferView': v, 'mimeType': 'image/jpeg', 'name': name})
        tex_json.append({'source': i, 'sampler': 0})
    for name, d in matdefs.items():
        pbr = {'baseColorFactor': d['color'], 'roughnessFactor': d['rough'], 'metallicFactor': d['metal']}
        m = {'name': name, 'pbrMetallicRoughness': pbr, 'doubleSided': name in ('brick', 'concrete', 'annex')}
        if d.get('tex') is not None:
            pbr['baseColorTexture'] = {'index': d['tex']}
            pbr['baseColorFactor'] = [1, 1, 1, 1] if name in ('grass', 'sand') else pbr['baseColorFactor']
        if d.get('blend'):
            m['alphaMode'] = 'BLEND'
        mat_json.append(m)

    prims = []
    order = ['grass', 'sand', 'concrete', 'brick', 'annex', 'water']
    for mat in order:
        ms = [m for m in meshes if m['mat'] == mat]
        if not ms: continue
        pos = np.concatenate([m['pos'] for m in ms]).astype(np.float32)
        nrm = np.concatenate([m['nrm'] for m in ms]).astype(np.float32)
        uv = np.concatenate([m['uv'] for m in ms]).astype(np.float32)
        idx = []; base = 0
        for m in ms:
            idx.append(m['idx'].astype(np.uint32) + base); base += len(m['pos'])
        idx = np.concatenate(idx).reshape(-1)
        mi = list(matdefs.keys()).index(mat)
        prims.append({
            'attributes': {
                'POSITION': add_acc(pos, 5126, 'VEC3', 34962, True),
                'NORMAL': add_acc(nrm, 5126, 'VEC3', 34962),
                'TEXCOORD_0': add_acc(uv, 5126, 'VEC2', 34962),
            },
            'indices': add_acc(idx, 5125, 'SCALAR', 34963),
            'material': mi,
        })
    # Uint32 accessor count must be element count (set above) - ok.

    bin_blob = b''.join(bin_parts)
    while len(bin_blob) % 4: bin_blob += b'\0'
    gltf = {
        'asset': {'version': '2.0', 'generator': 'AOTL flatgrass converter'},
        'scene': 0,
        'scenes': [{'nodes': [0]}],
        'nodes': [{'name': 'gm_flatgrass', 'mesh': 0}],
        'meshes': [{'name': 'gm_flatgrass', 'primitives': prims}],
        'materials': mat_json,
        'textures': tex_json,
        'images': imgs_json,
        'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}],
        'buffers': [{'byteLength': len(bin_blob)}],
        'bufferViews': views,
        'accessors': accessors,
    }
    jb = json.dumps(gltf, separators=(',', ':')).encode('utf-8')
    while len(jb) % 4: jb += b' '
    total = 12 + 8 + len(jb) + 8 + len(bin_blob)
    with open(OUT_GLB, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, total))
        f.write(struct.pack('<II', len(jb), 0x4E4F534A)); f.write(jb)
        f.write(struct.pack('<II', len(bin_blob), 0x004E4942)); f.write(bin_blob)
    print('wrote', OUT_GLB, '%.2f MB' % (total / 1048576), 'tris', sum(len(m['idx']) for m in meshes) // 3)

    # sky gradient image
    grad = Image.new('RGB', (8, 256))
    stops = [(0.0, (58, 120, 206)), (0.45, (132, 178, 232)), (0.62, (207, 227, 245)), (1.0, (226, 236, 244))]
    px = grad.load()
    for y in range(256):
        t = y / 255
        for i in range(len(stops) - 1):
            if stops[i][0] <= t <= stops[i + 1][0]:
                u = (t - stops[i][0]) / (stops[i + 1][0] - stops[i][0])
                c = [int(stops[i][1][k] + (stops[i + 1][1][k] - stops[i][1][k]) * u) for k in range(3)]
                for x in range(8): px[x, y] = tuple(c)
                break
    grad.save(os.path.join(OUT_TEXDIR, 'sky_gradient.png'))

    def free_cell(x, z, r=1.2):
        ix, iz = int(math.floor(x - gx0)), int(math.floor(z - gz0))
        for dz in range(-2, 3):
            for dx in range(-2, 3):
                jx, jz = ix + dx, iz + dz
                if 0 <= jx < gn and 0 <= jz < gn and occ[jz, jx] and math.hypot(dx, dz) <= r: return False
        return True

    # Suggested gameplay POIs (open field + building passage/halls), all free of solidRects.
    def pick(points):
        out = []
        for (x, z) in points:
            if free_cell(x, z) and all(math.hypot(x - p['x'], z - p['z']) > 6 for p in out):
                out.append({'x': x, 'z': z, 'y': 0, 'yaw': 0})
        return out

    spawn_pts = pick([(0, 26), (-10, 26), (10, 26), (0, -26), (-10, -26), (10, -26), (-34, 0), (34, 0),
                      (-60, -60), (60, -60), (-60, 60), (60, 60), (-100, 0), (100, 0), (0, -100), (0, 100)])
    nextbot_pts = pick([(-110, -110), (110, -110), (-110, 110), (110, 110), (0, -140), (0, 140), (-140, 0), (140, 0)])
    powerup_pts = pick([(0, 30), (-11, 30), (11, 30), (0, -30), (-11, -30), (11, -30), (0, -12), (0, 12),
                        (-28, 22), (28, 22), (-28, -22), (28, -22), (-70, 70), (70, -70), (-70, -70), (70, 70),
                        (-120, 60), (120, 60), (-120, -60), (120, -60)])
    # Lockers: backs against the straight interior walls (x=-7 west hall, x=7 east hall, annex z=+-9).
    locker_cand = [
        {'x': -19.62, 'z': -12.5, 'f': [1, 0], 'room': 'west_hall'}, {'x': -19.62, 'z': 12.5, 'f': [1, 0], 'room': 'west_hall'},
        {'x': 6.62, 'z': -14.5, 'f': [-1, 0], 'room': 'east_hall'}, {'x': 6.62, 'z': 14.5, 'f': [-1, 0], 'room': 'east_hall'},
        {'x': 9.5, 'z': -9.38, 'f': [0, -1], 'room': 'east_hall'}, {'x': 9.5, 'z': 10.38, 'f': [0, 1], 'room': 'east_hall'},
        {'x': 6.62, 'z': -18.5, 'f': [-1, 0], 'room': 'east_hall'}, {'x': 6.62, 'z': 18.5, 'f': [-1, 0], 'room': 'east_hall'},
    ]
    locker_pts = []
    for lc in locker_cand:
        fx, fz = lc['f']; bx, bz = lc['x'] - fx * 0.42, lc['z'] - fz * 0.42
        frontx, frontz = lc['x'] + fx * 0.9, lc['z'] + fz * 0.9
        def in_wall(x, z):
            ix, iz = int(math.floor(x - gx0)), int(math.floor(z - gz0))
            return 0 <= ix < gn and 0 <= iz < gn and bool(occ[iz, ix])
        if not in_wall(lc['x'], lc['z']) and in_wall(bx, bz) and not in_wall(frontx, frontz):
            locker_pts.append(lc)
        else:
            print('locker candidate rejected', lc, 'wall behind', in_wall(bx, bz), 'front free', not in_wall(frontx, frontz))
    layout = {
        'map': 'gm_flatgrass',
        'source': 'BeamNG gm_flatgrass port (building DAEs) + original Source grass/brick/concrete textures from the gm_construct rip',
        'license': 'CC Attribution (BeamNG port by The Shotty, original map by Facepunch/Garry); Source textures (C) Valve/Facepunch',
        'glb': 'models/gm_flatgrass.glb',
        'bounds': {'minX': -192, 'maxX': 192, 'minZ': -192, 'maxZ': 192, 'minY': -1.0, 'maxY': float(b_max[1])},
        'size': 384,
        'field': {'half': H, 'grass': FIELD, 'shore': SHORE, 'waterY': WATER_Y, 'pad': PAD},
        'building': {'x1': float(b_min[0]), 'z1': float(b_min[2]), 'x2': float(b_max[0]), 'z2': float(b_max[2]), 'y1': 0.0, 'y2': float(b_max[1])},
        'solidRects': rects,
        'rooms': [
            {'id': 'field_north', 'name': 'NORTH FIELD', 'x1': -180, 'x2': 180, 'z1': -180, 'z2': -30, 'floor': 'grass'},
            {'id': 'field_south', 'name': 'SOUTH FIELD', 'x1': -180, 'x2': 180, 'z1': 30, 'z2': 180, 'floor': 'grass'},
            {'id': 'field_west', 'name': 'WEST FIELD', 'x1': -180, 'x2': -30, 'z1': -30, 'z2': 30, 'floor': 'grass'},
            {'id': 'field_east', 'name': 'EAST FIELD', 'x1': 30, 'x2': 180, 'z1': -30, 'z2': 30, 'floor': 'grass'},
            {'id': 'west_hall', 'name': 'SPAWN HALL WEST', 'x1': -20.5, 'x2': -2, 'z1': -20, 'z2': 20.5, 'floor': 'concrete'},
            {'id': 'passage', 'name': 'CENTRE PASSAGE', 'x1': -2, 'x2': 2, 'z1': -20, 'z2': 20.5, 'floor': 'concrete'},
            {'id': 'east_hall', 'name': 'SPAWN HALL EAST', 'x1': 2, 'x2': 8, 'z1': -20, 'z2': 20.5, 'floor': 'concrete'},
            {'id': 'annex', 'name': 'EAST ANNEX', 'x1': 8, 'x2': 20.5, 'z1': -20, 'z2': 20.5, 'floor': 'concrete'},
        ],
        'spawnPoints': spawn_pts,
        'nextbotSpawns': nextbot_pts,
        'powerupSpots': powerup_pts,
        'lockers': locker_pts,
        'sky': {'top': '#3a78ce', 'mid': '#84b2e8', 'horizon': '#cfe3f5', 'bottom': '#e2ecf4'},
        'fog': {'color': '#c9dcea', 'near': 150, 'far': 420},
        'notes': 'Flat grass island (360 m) with water ring at y=-0.55; spawn building ~41 x 41 x 10.2 m centred at origin on a 58 m concrete pad. Building: two curved halls (west/east) split by a 4 m central passage (x -2..2), east annex (x 8..20, z -9..9) has a raised floor (y 0.8) so it is marked solid. All players walk at y=0. Outdoor map: POIs on grass or in the building halls; lockers against the curved walls.',
    }
    with open(OUT_LAYOUT, 'w') as f:
        json.dump(layout, f, indent=1)
    print('wrote', OUT_LAYOUT, 'solid rects', len(rects), '| suggested POIs: spawns', len(spawn_pts), 'nextbots', len(nextbot_pts), 'powerups', len(powerup_pts), 'lockers', len(locker_pts))


if __name__ == '__main__':
    main()
