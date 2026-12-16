#!/usr/bin/env python3
"""Add Source-style sky_day clouds to the GM_CONSTRUCT skybox cubemap faces.

The pre-rendered skybox faces (public/models/gm_construct/skybox_{px,nx,py,ny,pz,nz}.jpg) are a
clear blue gradient with distant hills, which reads as a flat "web sky" in game. Garry's Mod's
day skyboxes (sky_day01_01 for gm_construct / gm_flatgrass) are the same blue with soft white
cumulus banks near the horizon thinning to wisps at the zenith.

Clouds are a seamless 3D fbm field sampled by view direction on the cube, so there are no seams
between faces. They are blended only into sky-coloured pixels, so the hills and skyline stay put.

Also bakes the equirect day sky used by the GM_FLATGRASS sky dome (public/models/gm_flatgrass_sky.jpg)
with the same cloud field and gradient, so both outdoor maps share one sky look.

Run: python3 tools/gm_construct/add_clouds.py
"""
import os
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SKY = os.path.join(ROOT, 'public/models/gm_construct')
FACES = ['px', 'nx', 'py', 'ny', 'pz', 'nz']

MASK32 = np.int64(0xFFFFFFFF)


def hash3(ix, iy, iz):
    """Integer lattice hash -> float in [0, 1)."""
    n = (ix * 374761393 + iy * 668265263 + iz * 1274126177) & MASK32
    n = ((n ^ (n >> 13)) * 1103515245) & MASK32
    n = (n ^ (n >> 16)) & MASK32
    return (n & 0xFFFFFF).astype(np.float64) / float(0x1000000)


def vnoise(x, y, z):
    xi = np.floor(x).astype(np.int64); yi = np.floor(y).astype(np.int64); zi = np.floor(z).astype(np.int64)
    xf = x - xi; yf = y - yi; zf = z - zi
    u = xf * xf * (3 - 2 * xf); v = yf * yf * (3 - 2 * yf); w = zf * zf * (3 - 2 * zf)
    c000 = hash3(xi, yi, zi); c100 = hash3(xi + 1, yi, zi)
    c010 = hash3(xi, yi + 1, zi); c110 = hash3(xi + 1, yi + 1, zi)
    c001 = hash3(xi, yi, zi + 1); c101 = hash3(xi + 1, yi, zi + 1)
    c011 = hash3(xi, yi + 1, zi + 1); c111 = hash3(xi + 1, yi + 1, zi + 1)
    x00 = c000 + (c100 - c000) * u; x10 = c010 + (c110 - c010) * u
    x01 = c001 + (c101 - c001) * u; x11 = c011 + (c111 - c011) * u
    y0 = x00 + (x10 - x00) * v; y1 = x01 + (x11 - x01) * v
    return y0 + (y1 - y0) * w


def fbm(x, y, z, octaves=5, gain=0.5, lac=2.03):
    total = 0.0; amp = 0.5; norm = 0.0; f = 1.0
    for i in range(octaves):
        total = total + amp * vnoise(x * f + i * 17.13, y * f + i * 31.71, z * f + i * 47.37)
        norm += amp; amp *= gain; f *= lac
    return total / norm


def smoothstep(a, b, t):
    t = np.clip((t - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def face_dirs(face, w, h):
    """Unit view directions for a cube face image (row 0 = top = up), seamless across face edges."""
    xs = (np.arange(w) + 0.5) / w * 2.0 - 1.0      # -1..1 left -> right
    ys = 1.0 - (np.arange(h) + 0.5) / h * 2.0      # +1..-1 top -> bottom
    a, b = np.meshgrid(xs, ys)
    o = np.ones_like(a)
    if face == 'px': d = np.stack([o, b, -a], -1)
    elif face == 'nx': d = np.stack([-o, b, a], -1)
    elif face == 'py': d = np.stack([a, o, -b], -1)
    elif face == 'ny': d = np.stack([a, -o, b], -1)
    elif face == 'pz': d = np.stack([a, b, o], -1)
    else: d = np.stack([-a, b, -o], -1)
    return d / np.linalg.norm(d, axis=-1, keepdims=True)


def cloud_field(d):
    """Cloud coverage + shading for unit directions d (..., 3)."""
    dx, dy, dz = d[..., 0], d[..., 1], d[..., 2]
    el = np.degrees(np.arcsin(np.clip(dy, -1, 1)))      # elevation, degrees
    t = np.clip(el / 90.0, 0.0, 1.0)
    # Cumulus banks sit above the horizon; thinner toward the zenith; none below the horizon.
    n1 = fbm(dx * 2.3 + 3.1, dy * 2.3 + 1.7, dz *2.3 + 8.4, 5)
    n2 = fbm(dx * 6.1 + 11.0, dy * 6.1 + 5.0, dz * 6.1 + 2.0, 4)
    shape = n1 * 0.78 + n2 * 0.22
    th = 0.47 + 0.19 * t + 0.15 * (1.0 - smoothstep(2.0, 24.0, el))
    cov = smoothstep(th - 0.075, th + 0.075, shape)
    cov *= smoothstep(-1.0, 6.0, el)                      # fade out right at the horizon
    cov *= 1.0 - 0.55 * smoothstep(40.0, 86.0, el)       # thinner at the zenith
    # Grey-blue undersides in thick cores.
    under = smoothstep(0.55, 0.95, shape + 0.25 * (n2 - 0.5))
    return cov, under


def sky_equirect(path_out, w=1024, h=512):
    """Equirectangular day sky for the gm_flatgrass dome: gradient + the same cumulus field."""
    sky = {'top': (58, 120, 206), 'mid': (132, 178, 232), 'horizon': (207, 227, 245), 'bottom': (226, 236, 244)}
    cols = (np.arange(w) + 0.5) / w * 2.0 * np.pi
    rows = (0.5 - (np.arange(h) + 0.5) / h) * np.pi
    th, el = np.meshgrid(cols, rows)
    ny = np.sin(el); ce = np.cos(el)
    d = np.stack([ce * np.cos(th), ny, ce * np.sin(th)], -1)
    img = np.zeros((h, w, 3), dtype=np.float64)
    top = np.array(sky['top'], dtype=np.float64); mid = np.array(sky['mid'], dtype=np.float64)
    hor = np.array(sky['horizon'], dtype=np.float64); bot = np.array(sky['bottom'], dtype=np.float64)
    low = ny <= 0
    k_lo = np.clip(-ny / 0.35, 0, 1)[..., None]
    k_hi = np.clip(ny / 0.32, 0, 1)[..., None]
    k_top = np.clip((ny - 0.32) / 0.68, 0, 1)[..., None]
    img = np.where(low[..., None], hor + (bot - hor) * k_lo,
                   np.where((ny < 0.32)[..., None], hor + (mid - hor) * k_hi, mid + (top - mid) * k_top))
    cov, under = cloud_field(d)
    ctop = np.array([248.0, 250.0, 253.0]); cbase = np.array([196.0, 207.0, 222.0])
    ccol = ctop[None, None, :] + (cbase - ctop)[None, None, :] * under[..., None]
    alpha = np.clip(cov, 0.0, 1.0)[..., None]
    img = img * (1.0 - alpha) + ccol * alpha
    Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).save(path_out, quality=90, optimize=True)
    print('wrote', path_out, 'cloud cover %.1f%%' % (100.0 * float(alpha.mean())))


def main():
    total_cov = 0
    for face in FACES:
        path = os.path.join(SKY, 'skybox_%s.jpg' % face)
        img = np.asarray(Image.open(path).convert('RGB')).astype(np.float64)
        h, w, _ = img.shape
        dd = face_dirs(face, w, h)
        if face == 'ny':
            continue  # ground face: no clouds
        cov, under = cloud_field(dd)
        # Only touch sky-coloured pixels (blue channel dominates); hills/skyline keep their pixels.
        r, g, bl = img[..., 0], img[..., 1], img[..., 2]
        skymask = np.clip((bl - r - 6.0) / 26.0, 0.0, 1.0) * np.clip((bl - 70.0) / 60.0, 0.0, 1.0)
        alpha = np.clip(cov * skymask, 0.0, 1.0)
        # Cloud colour: warm white tops, cool grey-blue bases.
        top = np.array([248.0, 250.0, 253.0]); base = np.array([196.0, 207.0, 222.0])
        ccol = top[None, None, :] + (base - top)[None, None, :] * under[..., None]
        # Brighten very dark navy zenith a touch so it reads like sky_day01 blue.
        lum = (r + g + bl) / 3.0
        lighten = 0.16 * smoothstep(40.0, 110.0, 130.0 - lum) * skymask
        img = img + (np.array([46.0, 82.0, 150.0])[None, None, :] - img) * lighten[..., None]
        img = img * (1.0 - alpha[..., None]) + ccol * alpha[..., None]
        out = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))
        out.save(path, quality=90, optimize=True)
        total_cov += float(alpha.mean())
        print(face, 'cloud cover %.1f%%' % (100.0 * float(alpha.mean())), 'size', out.size)
    print('done, mean cover %.1f%%' % (100.0 * total_cov / 5.0))
    sky_equirect(os.path.join(ROOT, 'public/models/gm_flatgrass_sky.jpg'))


if __name__ == '__main__':
    main()
