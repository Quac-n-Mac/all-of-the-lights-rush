#!/usr/bin/env python3
"""Convert the gm_construct COLLADA rip (Models Resource) into a runtime GLB + layout data.

Usage: python3 tools/gm_construct/convert.py
Reads:  import/gm_construct/src/GmConstruct/GmConstruct.dae (+ PNG textures next to it)
Writes: public/models/gm_construct.glb
        public/models/gm_construct/sky.png
        import/gm_construct/layout.json
        import/gm_construct/topdown.png
"""
import os, sys, json, struct, math, io, re
import xml.etree.ElementTree as ET
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC = os.path.join(ROOT, 'import', 'gm_construct', 'src', 'GmConstruct')
DAE = os.path.join(SRC, 'GmConstruct.dae')
OUT_GLB = os.path.join(ROOT, 'public', 'models', 'gm_construct.glb')
OUT_TEXDIR = os.path.join(ROOT, 'public', 'models', 'gm_construct')
OUT_LAYOUT = os.path.join(ROOT, 'import', 'gm_construct', 'layout.json')
OUT_TOPDOWN = os.path.join(ROOT, 'import', 'gm_construct', 'topdown.png')
NS = '{http://www.collada.org/2005/11/COLLADASchema}'

# Z-up (COLLADA) -> Y-up (glTF): (x, y, z) -> (x, z, -y)
R_ZUP = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], dtype=np.float64)

SKIP_MATS = {'tools/toolsnodraw'}
SKY_MATS = {'tools/toolsskybox'}

# Materials that need special handling (name substrings from the DAE material names).
def mat_kind(name):
    n = name.lower()
    if 'toolsnodraw' in n: return 'nodraw'
    if 'toolsskybox' in n: return 'skybox'
    if 'water_13' in n or n.endswith('/water') or 'water' in n: return 'water'
    if 'reflectiveglass' in n: return 'mirror'
    if 'color_room' in n: return 'white'
    if 'refinery_skybox' in n: return 'backdrop'
    if 'florescentlight' in n: return 'light'
    if 'tree_springers' in n: return 'foliage'
    if n.startswith('decals/') or '/overlay_' in n: return 'decal'
    return 'default'


def parse_floats(text):
    return np.fromstring(text, sep=' ', dtype=np.float64)


def main():
    os.makedirs(OUT_TEXDIR, exist_ok=True)
    tree = ET.parse(DAE)
    root = tree.getroot()

    # ---- images ----
    images = {}
    for im in root.find(NS + 'library_images'):
        init = im.find(NS + 'init_from')
        images[im.get('id')] = (init.text or '').strip() if init is not None else ''

    # ---- effects: id -> {image, color} ----
    effects = {}
    for ef in root.find(NS + 'library_effects'):
        prof = ef.find(NS + 'profile_COMMON')
        tex = None; col = None; emis = None
        for t in prof.iter():
            tag = t.tag.replace(NS, '')
            if tag == 'diffuse':
                tx = t.find(NS + 'texture')
                if tx is not None: tex = tx.get('texture')
                c = t.find(NS + 'color')
                if c is not None: col = c.text
            if tag == 'emission':
                c = t.find(NS + 'color')
                if c is not None: emis = c.text
        surf = {}; samp = {}
        for np_ in prof.findall(NS + 'newparam'):
            s = np_.find(NS + 'surface')
            if s is not None:
                ii = s.find(NS + 'init_from')
                if ii is not None: surf[np_.get('sid')] = ii.text
            s2 = np_.find(NS + 'sampler2D')
            if s2 is not None:
                src = s2.find(NS + 'source')
                if src is not None: samp[np_.get('sid')] = src.text
        img = None
        if tex:
            s = samp.get(tex)
            if s: img = surf.get(s)
        effects[ef.get('id')] = {'image': images.get(img, img), 'color': col, 'emission': emis}

    # ---- materials: id -> {name, image, color} ----
    materials = {}
    for m in root.find(NS + 'library_materials'):
        ie = m.find(NS + 'instance_effect')
        eid = ie.get('url').lstrip('#') if ie is not None else None
        e = effects.get(eid, {})
        materials[m.get('id')] = {'name': m.get('name'), 'image': e.get('image'), 'color': e.get('color')}

    # ---- geometries ----
    geoms = {}
    for g in root.find(NS + 'library_geometries'):
        mesh = g.find(NS + 'mesh')
        if mesh is None: continue
        sources = {}
        for s in mesh.findall(NS + 'source'):
            fa = s.find(NS + 'float_array')
            if fa is None: continue
            acc = s.find(NS + 'technique_common').find(NS + 'accessor')
            stride = int(acc.get('stride', '1'))
            arr = parse_floats(fa.text)
            n = int(acc.get('count', str(len(arr) // stride)))
            sources[s.get('id')] = arr[:n * stride].reshape(n, stride)
        verts = {}
        for v in mesh.findall(NS + 'vertices'):
            for i in v.findall(NS + 'input'):
                if i.get('semantic') == 'POSITION':
                    verts[v.get('id')] = i.get('source').lstrip('#')
        prims = []
        for t in mesh.findall(NS + 'triangles'):
            inputs = [(i.get('semantic'), int(i.get('offset')), i.get('source').lstrip('#')) for i in t.findall(NS + 'input')]
            p = np.fromstring(t.find(NS + 'p').text or '', sep=' ', dtype=np.int64)
            stride = max(o for _, o, _ in inputs) + 1
            cnt = int(t.get('count'))
            p = p[:cnt * 3 * stride].reshape(cnt * 3, stride)
            prims.append({'material': t.get('material'), 'inputs': inputs, 'p': p, 'count': cnt})
        geoms[g.get('id')] = {'sources': sources, 'verts': verts, 'prims': prims}

    # ---- visual scene nodes ----
    vs = root.find(NS + 'library_visual_scenes').find(NS + 'visual_scene')
    nodes = []
    for n in vs.findall(NS + 'node'):
        m = n.find(NS + 'matrix')
        ig = n.find(NS + 'instance_geometry')
        if ig is None: continue
        M = parse_floats(m.text).reshape(4, 4) if m is not None else np.eye(4)
        bind = {}
        bm = ig.find(NS + 'bind_material')
        if bm is not None:
            tc = bm.find(NS + 'technique_common')
            for b in tc.findall(NS + 'instance_material'):
                bind[b.get('symbol')] = b.get('target').lstrip('#')
        nodes.append({'id': n.get('id'), 'M': M, 'geom': ig.get('url').lstrip('#'), 'bind': bind})

    print('nodes', len(nodes), 'geoms', len(geoms), 'materials', len(materials))

    # ---- accumulate geometry per material ----
    # mat name -> dict(pos=[], nrm=[], uv=[], idx=[])
    acc = {}
    stats = {}
    sky_bounds = None
    non_identity = 0
    for nd in nodes:
        g = geoms.get(nd['geom'])
        if g is None: continue
        M = nd['M']
        M3 = M[:3, :3]
        if not np.allclose(M3, np.eye(3), atol=1e-4): non_identity += 1
        try:
            N3 = np.linalg.inv(M3)  # row-vector normal transform: n' = n @ inv(M3)
        except np.linalg.LinAlgError:
            N3 = np.eye(3)
        for pr in g['prims']:
            sym = pr['material']
            mid = nd['bind'].get(sym, sym)
            mat = materials.get(mid)
            if mat is None:
                mat = materials.get(sym) or {'name': sym, 'image': None, 'color': None}
            name = mat['name'] or sym
            kind = mat_kind(name)
            if kind == 'nodraw': continue
            # gather attribute arrays
            srcs = {}
            for sem, off, src in pr['inputs']:
                if sem == 'VERTEX':
                    srcs['POSITION'] = g['sources'][g['verts'][src]]
                elif sem == 'NORMAL':
                    srcs['NORMAL'] = g['sources'][src]
                elif sem == 'TEXCOORD':
                    srcs['TEXCOORD'] = g['sources'][src]
            P = srcs.get('POSITION')
            if P is None: continue
            p = pr['p']
            offs = {sem: off for sem, off, _ in pr['inputs']}
            vi = p[:, offs['VERTEX']]
            pos = P[vi]
            # transform
            pos_w = pos @ M3.T + M[:3, 3]
            pos_y = pos_w @ R_ZUP.T
            if 'NORMAL' in srcs:
                ni = p[:, offs['NORMAL']]
                nrm = srcs['NORMAL'][ni] @ N3
                nrm = nrm @ R_ZUP.T
                ln = np.linalg.norm(nrm, axis=1, keepdims=True)
                ln[ln < 1e-9] = 1.0
                nrm = nrm / ln
            else:
                nrm = np.zeros_like(pos_y)
            if 'TEXCOORD' in srcs:
                ti = p[:, offs['TEXCOORD']]
                uv = srcs['TEXCOORD'][ti][:, :2].copy()
                uv[:, 1] = 1.0 - uv[:, 1]  # COLLADA bottom-left -> glTF top-left
            else:
                uv = np.zeros((len(pos_y), 2), dtype=np.float64)
            if kind == 'skybox':
                mn = pos_y.min(axis=0); mx = pos_y.max(axis=0)
                sky_bounds = (mn, mx) if sky_bounds is None else (np.minimum(sky_bounds[0], mn), np.maximum(sky_bounds[1], mx))
                continue
            grp = 'skybox' if float(pos_y[:, 1].min()) > 100.0 else 'map'
            a = acc.get((grp, name))
            if a is None:
                a = acc[(grp, name)] = {'pos': [], 'nrm': [], 'uv': [], 'idx': [], 'kind': kind, 'mat': mat, 'tris': 0, 'group': grp}
            base = sum(len(x) for x in a['pos'])
            a['pos'].append(pos_y.astype(np.float32))
            a['nrm'].append(nrm.astype(np.float32))
            a['uv'].append(uv.astype(np.float32))
            a['idx'].append((np.arange(len(pos_y), dtype=np.uint32) + base))
            a['tris'] += pr['count']
    print('non-identity node matrices:', non_identity)

    # ---- textures ----
    tex_cache = {}  # filename -> {uri, mime, bytes, w, h, hasAlpha}
    def prep_texture(fn, max_size=512):
        if fn in tex_cache: return tex_cache[fn]
        path = os.path.join(SRC, fn)
        if not os.path.exists(path):
            print('  missing texture', fn); tex_cache[fn] = None; return None
        im = Image.open(path)
        has_alpha = False
        if im.mode in ('RGBA', 'LA', 'P'):
            rgba = im.convert('RGBA')
            al = np.asarray(rgba)[:, :, 3]
            has_alpha = bool(al.min() < 250)
        else:
            rgba = im.convert('RGB')
        if max(rgba.size) > max_size:
            rgba = rgba.resize((max_size, max_size) if rgba.size[0] == rgba.size[1] else (max_size, int(rgba.size[1] * max_size / rgba.size[0])), Image.LANCZOS)
        buf = io.BytesIO()
        if has_alpha:
            rgba.save(buf, format='PNG', optimize=True)
            mime = 'image/png'
        else:
            rgba.convert('RGB').save(buf, format='JPEG', quality=84, optimize=True)
            mime = 'image/jpeg'
        data = buf.getvalue()
        tex_cache[fn] = {'name': os.path.splitext(fn)[0], 'mime': mime, 'bytes': data, 'w': rgba.size[0], 'h': rgba.size[1], 'hasAlpha': has_alpha}
        return tex_cache[fn]

    # ---- build glTF ----
    bin_parts = []
    bin_len = 0
    bufferViews = []
    accessors = []
    gltf_materials = []
    gltf_meshes = []
    gltf_nodes = []
    gltf_textures = []
    gltf_images = []
    gltf_samplers = [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}]
    tex_index = {}  # filename -> texture index

    def add_view(data, target=None):
        nonlocal bin_len
        off = bin_len
        b = data.tobytes() if hasattr(data, 'tobytes') else data
        pad = (-len(b)) % 4
        bin_parts.append(b + b'\x00' * pad)
        bin_len += len(b) + pad
        bv = {'buffer': 0, 'byteOffset': off, 'byteLength': len(b)}
        if target: bv['target'] = target
        bufferViews.append(bv)
        return len(bufferViews) - 1

    def add_accessor(arr, comp_type, type_, target=None, minmax=False):
        bv = add_view(arr, target)
        ac = {'bufferView': bv, 'componentType': comp_type, 'count': int(arr.shape[0]) if hasattr(arr, 'shape') else len(arr), 'type': type_}
        if minmax:
            ac['min'] = [float(x) for x in arr.min(axis=0)]
            ac['max'] = [float(x) for x in arr.max(axis=0)]
        accessors.append(ac)
        return len(accessors) - 1

    def get_texture(fn):
        if fn in tex_index: return tex_index[fn]
        t = prep_texture(fn)
        if t is None: return None
        bv = add_view(t['bytes'])
        gltf_images.append({'bufferView': bv, 'mimeType': t['mime'], 'name': t['name']})
        gltf_textures.append({'source': len(gltf_images) - 1, 'sampler': 0, 'name': t['name']})
        tex_index[fn] = len(gltf_textures) - 1
        return tex_index[fn]

    mat_index = {}
    total_tris = 0
    total_verts = 0
    mat_bounds = {}
    map_nodes = []; sky_nodes = []
    for key in sorted(acc.keys()):
        grp, name = key
        a = acc[key]
        kind = a['kind']
        pos = np.concatenate(a['pos'], axis=0)
        nrm = np.concatenate(a['nrm'], axis=0)
        uv = np.concatenate(a['uv'], axis=0)
        idx = np.concatenate(a['idx'], axis=0)
        total_tris += a['tris']; total_verts += len(pos)
        mn = pos.min(axis=0); mx = pos.max(axis=0)
        mat_bounds[key] = {'group': grp, 'kind': kind, 'tris': int(a['tris']), 'verts': int(len(pos)),
                            'min': [round(float(x), 2) for x in mn], 'max': [round(float(x), 2) for x in mx]}
        # material
        gmat = {'name': name, 'pbrMetallicRoughness': {'baseColorFactor': [1, 1, 1, 1], 'metallicFactor': 0.0, 'roughnessFactor': 0.86}, 'doubleSided': False}
        img_fn = a['mat'].get('image')
        tex = get_texture(img_fn) if img_fn else None
        if kind == 'water':
            gmat['name'] = 'water_13'
            gmat['pbrMetallicRoughness'] = {'baseColorFactor': [0.09, 0.30, 0.42, 0.74], 'metallicFactor': 0.0, 'roughnessFactor': 0.06}
            gmat['alphaMode'] = 'BLEND'
            gmat['doubleSided'] = True
        elif kind == 'mirror':
            gmat['name'] = 'reflectiveglass001'
            gmat['pbrMetallicRoughness'] = {'baseColorFactor': [0.86, 0.93, 0.96, 1.0], 'metallicFactor': 0.94, 'roughnessFactor': 0.035}
            gmat['doubleSided'] = True
        elif kind == 'white':
            gmat['name'] = 'color_room'
            gmat['pbrMetallicRoughness'] = {'baseColorFactor': [0.96, 0.96, 0.96, 1.0], 'metallicFactor': 0.0, 'roughnessFactor': 0.92}
            if tex is not None:
                gmat['pbrMetallicRoughness']['baseColorTexture'] = {'index': tex}
        elif kind == 'backdrop':
            gmat['name'] = 'refinery_skybox'
            gmat['pbrMetallicRoughness'] = {'baseColorFactor': [1, 1, 1, 1], 'metallicFactor': 0.0, 'roughnessFactor': 1.0}
            if tex is not None: gmat['pbrMetallicRoughness']['baseColorTexture'] = {'index': tex}
            gmat['extensions'] = {'KHR_materials_unlit': {}}
            gmat['doubleSided'] = False
        elif kind == 'light':
            gmat['pbrMetallicRoughness'] = {'baseColorFactor': [0.35, 0.35, 0.35, 1], 'metallicFactor': 0.0, 'roughnessFactor': 0.6}
            if tex is not None:
                gmat['emissiveTexture'] = {'index': tex}
                gmat['emissiveFactor'] = [1.0, 0.96, 0.86]
        elif kind == 'foliage':
            gmat['pbrMetallicRoughness'] = {'baseColorFactor': [1, 1, 1, 1], 'metallicFactor': 0.0, 'roughnessFactor': 0.9}
            if tex is not None: gmat['pbrMetallicRoughness']['baseColorTexture'] = {'index': tex}
            gmat['alphaMode'] = 'MASK'; gmat['alphaCutoff'] = 0.45; gmat['doubleSided'] = True
        elif kind == 'decal':
            gmat['pbrMetallicRoughness'] = {'baseColorFactor': [1, 1, 1, 1], 'metallicFactor': 0.0, 'roughnessFactor': 0.9}
            if tex is not None: gmat['pbrMetallicRoughness']['baseColorTexture'] = {'index': tex}
            if tex is not None and tex_cache[img_fn]['hasAlpha']:
                gmat['alphaMode'] = 'BLEND'
            gmat['doubleSided'] = True
        else:
            if tex is not None: gmat['pbrMetallicRoughness']['baseColorTexture'] = {'index': tex}
            # glass-like names (other than the mirror) get a bit of gloss; everything else stays matte.
            if 'glass' in name.lower():
                gmat['pbrMetallicRoughness']['roughnessFactor'] = 0.12
                gmat['pbrMetallicRoughness']['metallicFactor'] = 0.35
            elif 'metal' in name.lower():
                gmat['pbrMetallicRoughness']['roughnessFactor'] = 0.55
                gmat['pbrMetallicRoughness']['metallicFactor'] = 0.25
            elif 'concrete' in name.lower() or 'plaster' in name.lower() or 'brick' in name.lower() or 'grass' in name.lower():
                gmat['pbrMetallicRoughness']['roughnessFactor'] = 0.92
            if tex is not None and tex_cache[img_fn]['hasAlpha']:
                gmat['alphaMode'] = 'BLEND'
        if grp == 'skybox':
            gmat['name'] = 'sky:' + gmat['name']
        mat_index[key] = len(gltf_materials)
        gltf_materials.append(gmat)

        # mesh
        pos32 = pos.astype(np.float32)
        nrm32 = nrm.astype(np.float32)
        uv32 = uv.astype(np.float32)
        idx32 = idx.astype(np.uint32)
        a_pos = add_accessor(pos32, 5126, 'VEC3', 34962, minmax=True)
        a_nrm = add_accessor(nrm32, 5126, 'VEC3', 34962)
        a_uv = add_accessor(uv32, 5126, 'VEC2', 34962)
        a_idx = add_accessor(idx32, 5125, 'SCALAR', 34963)
        mname = ('sky:' + name) if grp == 'skybox' else name
        gltf_meshes.append({'name': mname, 'primitives': [{'attributes': {'POSITION': a_pos, 'NORMAL': a_nrm, 'TEXCOORD_0': a_uv}, 'indices': a_idx, 'material': mat_index[key], 'mode': 4}]})
        gltf_nodes.append({'name': mname, 'mesh': len(gltf_meshes) - 1})
        (sky_nodes if grp == 'skybox' else map_nodes).append(len(gltf_nodes) - 1)

    gltf = {
        'asset': {'version': '2.0', 'generator': 'aotl gm_construct converter'},
        'extensionsUsed': ['KHR_materials_unlit'],
        'scene': 0,
        'scenes': [{'name': 'gm_construct', 'nodes': [len(gltf_nodes), len(gltf_nodes) + 1]}],
        'nodes': gltf_nodes + [{'name': 'map', 'children': map_nodes}, {'name': 'skybox', 'children': sky_nodes}],
        'meshes': gltf_meshes,
        'materials': gltf_materials,
        'textures': gltf_textures,
        'images': gltf_images,
        'samplers': gltf_samplers,
        'accessors': accessors,
        'bufferViews': bufferViews,
        'buffers': [{'byteLength': bin_len}],
    }
    js = json.dumps(gltf, separators=(',', ':')).encode('utf-8')
    js += b' ' * ((-len(js)) % 4)
    bin_data = b''.join(bin_parts)
    total = 12 + 8 + len(js) + 8 + len(bin_data)
    with open(OUT_GLB, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, total))
        f.write(struct.pack('<I4s', len(js), b'JSON')); f.write(js)
        f.write(struct.pack('<I4s', len(bin_data), b'BIN\x00')); f.write(bin_data)
    print('GLB', OUT_GLB, round(total / 1e6, 2), 'MB', 'tris', total_tris, 'verts', total_verts, 'materials', len(gltf_materials), 'textures', len(gltf_textures))

    # ---- bounds per group ----
    map_min = np.min([np.array(v['min']) for k, v in mat_bounds.items() if k[0] == 'map'], axis=0)
    map_max = np.max([np.array(v['max']) for k, v in mat_bounds.items() if k[0] == 'map'], axis=0)
    sky_min = np.min([np.array(v['min']) for k, v in mat_bounds.items() if k[0] == 'skybox'], axis=0)
    sky_max = np.max([np.array(v['max']) for k, v in mat_bounds.items() if k[0] == 'skybox'], axis=0)
    # skybox diorama ground level: median y of the big flatgrass_2 terrain
    fg = acc.get(('skybox', 'gm_construct/flatgrass_2'))
    sky_ground = float(np.percentile(np.concatenate(fg['pos'], axis=0)[:, 1], 10)) if fg else float(sky_min[1])
    print('map bounds min', map_min, 'max', map_max)
    print('skybox bounds min', sky_min, 'max', sky_max, 'groundY', round(sky_ground, 2))
    all_min, all_max = map_min, map_max

    # ---- sky gradient (gm_construct has a clear blue painted sky: deep blue zenith -> pale horizon) ----
    sky_info = {'gradient': 'public/models/gm_construct/sky_gradient.png', 'cube': {'dir': 'public/models/gm_construct/', 'faces': ['skybox_px.jpg', 'skybox_nx.jpg', 'skybox_py.jpg', 'skybox_ny.jpg', 'skybox_pz.jpg', 'skybox_nz.jpg'], 'order': 'px, nx, py, ny, pz, nz', 'size': 1024}, 'colors': {'top': '#4a7fc4', 'mid': '#86b0dc', 'horizon': '#cfe2f0', 'bottom': '#dbe4e8'}, 'fog': {'color': '#b9cfe2', 'near': 90, 'far': 420}}
    W, H = 64, 512
    stops = [(0.0, (0x4a, 0x7f, 0xc4)), (0.35, (0x6a, 0x99, 0xd2)), (0.62, (0xa6, 0xc6, 0xe6)), (0.78, (0xcf, 0xe2, 0xf0)), (1.0, (0xdb, 0xe4, 0xe8))]
    grad = np.zeros((H, W, 3), dtype=np.uint8)
    for y in range(H):
        t = y / (H - 1)
        for i in range(len(stops) - 1):
            t0, c0 = stops[i]; t1, c1 = stops[i + 1]
            if t0 <= t <= t1:
                u = (t - t0) / (t1 - t0)
                grad[y, :, :] = [int(c0[k] + (c1[k] - c0[k]) * u) for k in range(3)]
                break
    Image.fromarray(grad).save(os.path.join(OUT_TEXDIR, 'sky_gradient.png'))
    print('sky', sky_info)

    # ---- layout: occupancy grid + regions + solid rects ----
    # Rebuild triangle soup from kept geometry for analysis.
    cell = 1.0
    x0 = math.floor(all_min[0]); z0 = math.floor(all_min[2])
    w = int(math.ceil(all_max[0] - x0)); h = int(math.ceil(all_max[2] - z0))
    walls = np.zeros((h, w), dtype=bool)
    floor_y = np.full((h, w), np.inf)
    water = np.zeros((h, w), dtype=bool)
    mirror = np.zeros((h, w), dtype=bool)
    white = np.zeros((h, w), dtype=bool)
    for key, a in acc.items():
        if key[0] != 'map': continue
        pos = np.concatenate(a['pos'], axis=0).astype(np.float64)
        idx = np.concatenate(a['idx'], axis=0).astype(np.int64)
        tri = pos[idx.reshape(-1, 3)]
        kind = a['kind']
        v0 = tri[:, 1] - tri[:, 0]; v1 = tri[:, 2] - tri[:, 0]
        nrm = np.cross(v0, v1); ln = np.linalg.norm(nrm, axis=1); ln[ln < 1e-12] = 1.0; nrm = nrm / ln[:, None]
        ny = np.abs(nrm[:, 1])
        tmin = tri.min(axis=1); tmax = tri.max(axis=1)
        # wall cells: vertical-ish triangles overlapping player height
        wm = (ny < 0.5) & (tmax[:, 1] > 0.35) & (tmin[:, 1] < 2.3)
        for t in tri[wm]:
            ax = int(math.floor(t[:, 0].min() - x0)); bx = int(math.floor(t[:, 0].max() - x0))
            az = int(math.floor(t[:, 2].min() - z0)); bz = int(math.floor(t[:, 2].max() - z0))
            ax = max(0, min(w - 1, ax)); bx = max(0, min(w - 1, bx)); az = max(0, min(h - 1, az)); bz = max(0, min(h - 1, bz))
            walls[az:bz + 1, ax:bx + 1] = True
        # floors: upward triangles
        fm = (nrm[:, 1] > 0.6)
        for t in tri[fm]:
            cx = int(math.floor((t[:, 0].mean()) - x0)); cz = int(math.floor((t[:, 2].mean()) - z0))
            if 0 <= cx < w and 0 <= cz < h:
                y = float(t[:, 1].mean())
                if y < floor_y[cz, cx]: floor_y[cz, cx] = y
        # special areas
        if kind in ('water', 'mirror', 'white'):
            tgt = {'water': water, 'mirror': mirror, 'white': white}[kind]
            for t in tri:
                ax = int(math.floor(t[:, 0].min() - x0)); bx = int(math.floor(t[:, 0].max() - x0))
                az = int(math.floor(t[:, 2].min() - z0)); bz = int(math.floor(t[:, 2].max() - z0))
                ax = max(0, min(w - 1, ax)); bx = max(0, min(w - 1, bx)); az = max(0, min(h - 1, az)); bz = max(0, min(h - 1, bz))
                tgt[az:bz + 1, ax:bx + 1] = True

    # rows: '#' wall, '~' water, '=' mirror, 'W' white, '.' open floor, ' ' void
    rows = []
    for z in range(h):
        row = []
        for x in range(w):
            if walls[z, x]: row.append('#')
            elif water[z, x]: row.append('~')
            elif mirror[z, x]: row.append('=')
            elif white[z, x]: row.append('W')
            elif np.isfinite(floor_y[z, x]): row.append('.')
            else: row.append(' ')
        rows.append(''.join(row))

    # greedy merge wall cells into solid rects (in world coords)
    used = np.zeros_like(walls)
    rects = []
    for z in range(h):
        for x in range(w):
            if not walls[z, x] or used[z, x]: continue
            x2 = x
            while x2 + 1 < w and walls[z, x2 + 1] and not used[z, x2 + 1]: x2 += 1
            z2 = z
            while z2 + 1 < h and all(walls[z2 + 1, xx] and not used[z2 + 1, xx] for xx in range(x, x2 + 1)): z2 += 1
            used[z:z2 + 1, x:x2 + 1] = True
            rects.append({'x1': round(x0 + x, 2), 'z1': round(z0 + z, 2), 'x2': round(x0 + x2 + 1, 2), 'z2': round(z0 + z2 + 1, 2)})
    # keep rects of reasonable size (>= 1 m) and cap count
    rects.sort(key=lambda r: -(r['x2'] - r['x1']) * (r['z2'] - r['z1']))
    rects = rects[:400]

    # flood-fill open regions (floor present, not wall)
    open_cells = np.isfinite(floor_y) & ~walls
    seen = np.zeros_like(open_cells)
    regions = []
    for z in range(h):
        for x in range(w):
            if not open_cells[z, x] or seen[z, x]: continue
            stack = [(x, z)]; seen[z, x] = True; cells = []
            while stack:
                cx, cz = stack.pop(); cells.append((cx, cz))
                for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, nz = cx + dx, cz + dz
                    if 0 <= nx < w and 0 <= nz < h and open_cells[nz, nx] and not seen[nz, nx]:
                        seen[nz, nx] = True; stack.append((nx, nz))
            if len(cells) >= 12:
                xs = [c[0] for c in cells]; zs = [c[1] for c in cells]
                ys = [floor_y[c[1], c[0]] for c in cells]
                regions.append({'cells': len(cells), 'x1': round(x0 + min(xs), 1), 'x2': round(x0 + max(xs) + 1, 1), 'z1': round(z0 + min(zs), 1), 'z2': round(z0 + max(zs) + 1, 1), 'floorY': round(float(np.median(ys)), 2)})
    regions.sort(key=lambda r: -r['cells'])

    layout = {
        'source': 'gm_construct (Models Resource rip, DAE + PNG)',
        'glb': 'public/models/gm_construct.glb',
        'coords': 'glTF Y-up, meters. x east, z south, y up. Raw model coords (not yet centered).',
        'bounds': {'min': [round(float(v), 2) for v in map_min], 'max': [round(float(v), 2) for v in map_max]},
        'center': [round(float((map_min[i] + map_max[i]) / 2), 2) for i in range(3)],
        'size': [round(float(map_max[i] - map_min[i]), 2) for i in range(3)],
        'groundY': -1.48,
        'suggestedOffset': [round(float(-(map_min[0] + map_max[0]) / 2), 2), 1.48, round(float(-(map_min[2] + map_max[2]) / 2), 2)],
        'skybox': {
            'node': 'skybox', 'mapNode': 'map',
            'bounds': {'min': [round(float(v), 2) for v in sky_min], 'max': [round(float(v), 2) for v in sky_max]},
            'center': [round(float((sky_min[i] + sky_max[i]) / 2), 2) for i in range(3)],
            'groundY': round(sky_ground, 2),
            'note': '3D skybox diorama at 1/16 scale, floating ~110 m above the map (raw y 106.5..125.2). Recommended: hide this node and use the pre-rendered cubemap in sky.cube as scene.background. Alternative (authentic parallax): render the skybox node in a separate pass with a camera at playerPos/16 in raw diorama space, or scale it 16x around the map origin and lower it so its ground sits at map ground (needs camera far >= 4200).',
        },
        'sky': sky_info,
        'special': {
            'water': {'material': 'water_13', 'cells': int(water.sum())},
            'mirror': {'material': 'reflectiveglass001', 'cells': int(mirror.sum())},
            'white': {'material': 'color_room', 'cells': int(white.sum())},
        },
        'materials': {f'{k[0]}|{k[1]}': v for k, v in mat_bounds.items()},
        'grid': {'x0': x0, 'z0': z0, 'cell': cell, 'w': w, 'h': h, 'legend': '# wall, . floor, ~ water, = mirror, W white, space void', 'rows': rows},
        'solidRects': rects,
        'regions': regions[:24],
    }
    with open(OUT_LAYOUT, 'w') as f:
        json.dump(layout, f, indent=1)
    print('layout', OUT_LAYOUT, 'grid', w, 'x', h, 'rects', len(rects), 'regions', len(regions))

    # top-down preview
    scale = 4
    img = Image.new('RGB', (w * scale, h * scale), (12, 14, 18))
    px = img.load()
    for z in range(h):
        for x in range(w):
            c = None
            if walls[z, x]: c = (40, 44, 52)
            elif water[z, x]: c = (40, 110, 160)
            elif mirror[z, x]: c = (120, 220, 235)
            elif white[z, x]: c = (240, 240, 240)
            elif np.isfinite(floor_y[z, x]):
                y = floor_y[z, x]
                v = int(max(0, min(255, 70 + y * 28)))
                c = (v, v - 10, v - 25)
            if c is None: continue
            for dz in range(scale):
                for dx in range(scale):
                    px[x * scale + dx, z * scale + dz] = c
    img.save(OUT_TOPDOWN)
    print('topdown', OUT_TOPDOWN, img.size)


if __name__ == '__main__':
    main()
