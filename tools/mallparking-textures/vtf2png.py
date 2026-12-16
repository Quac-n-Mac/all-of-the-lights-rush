#!/usr/bin/env python3
"""Convert Valve VTF (DXT1/DXT5) textures to PNG/JPG using Pillow's DDS reader."""
import io
import struct
import sys
from PIL import Image


def _dds_header(w, h, fourcc):
    flags = 0x00081007  # CAPS | HEIGHT | WIDTH | PIXELFORMAT | LINEARSIZE
    pf = struct.pack('<II4sIIIII', 32, 0x4, fourcc, 0, 0, 0, 0, 0)
    caps = struct.pack('<IIIII', 0x1000, 0, 0, 0, 0)
    hdr = struct.pack('<I', 124) + struct.pack('<I', flags) + struct.pack('<II', h, w)
    hdr += struct.pack('<I', 0) + struct.pack('<I', 0) + struct.pack('<I', 1) + b'\0' * 44
    hdr += pf + caps
    return b'DDS ' + hdr


def read_vtf(path):
    data = open(path, 'rb').read()
    if data[:4] != b'VTF\0':
        raise ValueError('not a VTF: ' + path)
    vmaj, vmin = struct.unpack_from('<II', data, 4)
    hs, w, h = struct.unpack_from('<IHH', data, 12)
    flags, frames, first = struct.unpack_from('<IHH', data, 20)
    fmt = struct.unpack_from('<I', data, 52)[0]
    mips = data[56]
    low_fmt = struct.unpack_from('<I', data, 57)[0]
    low_w, low_h = data[61], data[62]
    off = hs
    if low_fmt == 13 and low_w and low_h:
        off += ((low_w + 3) // 4) * ((low_h + 3) // 4) * 8
    if fmt not in (13, 14, 15):
        raise ValueError('unsupported VTF format %d in %s' % (fmt, path))
    fourcc = {13: b'DXT1', 14: b'DXT3', 15: b'DXT5'}[fmt]
    block = 8 if fmt == 13 else 16
    mip_size = max(1, (w + 3) // 4) * max(1, (h + 3) // 4) * block
    dds = _dds_header(w, h, fourcc) + data[off:off + mip_size]
    im = Image.open(io.BytesIO(dds))
    return im.convert('RGBA')


if __name__ == '__main__':
    src, dst = sys.argv[1], sys.argv[2]
    im = read_vtf(src)
    if dst.lower().endswith(('.jpg', '.jpeg')):
        im.convert('RGB').save(dst, quality=90)
    else:
        im.save(dst)
    print(dst, im.size)
