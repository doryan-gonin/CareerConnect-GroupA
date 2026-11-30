from pathlib import Path
import struct
import subprocess

for path in sorted(Path(__file__).with_name('artifacts').glob('*.xwd')):
    data = path.read_bytes()
    info = struct.unpack('>25I', data[:100])
    header, version, fmt, depth, w, h, _, byte_order, *rest = info
    assert (version, fmt, depth, byte_order) == (7, 2, 24, 0)
    assert info[11:14] == (32, w * 4, 4)
    assert info[14:17] == (0xFF0000, 0xFF00, 0xFF)
    payload = data[header + info[19] * 12:]
    assert len(payload) == w * h * 4
    subprocess.run(['magick', '-size', f'{w}x{h}', '-depth', '8', 'bgra:-', '-alpha', 'off', '-define', 'webp:lossless=true', str(path.with_suffix('.webp'))], input=payload, check=True)
