#!/usr/bin/env python3
"""Write src/maps/gmconstruct.js from /tmp/gc/pois.json (output of plan_pois.py)."""
import json, os
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
d = json.load(open('/tmp/gc/pois.json'))
def fr(r): return "  { id: %r, name: %r, x1: %s, x2: %s, z1: %s, z2: %s, floor: %r, tag: %r, accent: %r, fill: %r }," % (r['id'], r['name'], r['x1'], r['x2'], r['z1'], r['z2'], r['floor'], r['tag'], r['accent'], r['fill'])
def fp(p): return "  { x: %s, z: %s, y: %s }," % (p['x'], p['z'], p['y'])
def fl(l): return "  { room: %r, x: %s, z: %s, y: %s, f: [%d, %d] }," % (l['room'], l['x'], l['z'], l['y'], l['f'][0], l['f'][1])
tpl = open(os.path.join(ROOT, 'tools/gm_construct/map_template.js')).read()
out = tpl.replace('@@ROOMS@@', '\n'.join(fr(r) for r in d['rooms'])).replace('@@LOCKERS@@', '\n'.join(fl(l) for l in d['lockers'])).replace('@@SPAWNS@@', '\n'.join(fp(p) for p in d['spawns'])).replace('@@NEXTBOTS@@', '\n'.join(fp(p) for p in d['nextbots'])).replace('@@POWERUPS@@', '\n'.join(fp(p) for p in d['powerups']))
open(os.path.join(ROOT, 'src/maps/gmconstruct.js'), 'w').write(out)
print('wrote src/maps/gmconstruct.js', len(out))
