"""Put the pivots back after `gltf-transform quantize` (KHR_mesh_quantization).

Quantize folds each mesh's dequantisation (a centre offset and a scale) into its node's TRS, so the
node no longer turns about its modelled pivot and code that writes position or scale breaks it.
This restores every node to its TRS from the unquantised export and moves each mesh into a new
child node "<name>_mesh" that carries only the dequantisation. The named node keeps its pivot; the
binary chunk is untouched (a JSON-only edit, no WebAssembly at runtime).

Usage: python keep_pivots.py ORIGINAL.glb QUANTISED.glb OUT.glb
"""
import json
import struct
import sys


def read_glb(path):
    b = open(path, 'rb').read()
    n = struct.unpack('<I', b[12:16])[0]
    j = json.loads(b[20:20 + n])
    rest = b[20 + n:]  # the BIN chunk header and data, as is
    return j, rest


def write_glb(path, j, rest):
    js = json.dumps(j, separators=(',', ':')).encode('utf-8')
    js += b' ' * ((4 - len(js) % 4) % 4)
    total = 12 + 8 + len(js) + len(rest)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, total))
        f.write(struct.pack('<II', len(js), 0x4E4F534A))
        f.write(js)
        f.write(rest)


def q_conj(q):
    return [-q[0], -q[1], -q[2], q[3]]


def q_rotate(q, v):
    # v' = q v q*, quaternions as [x, y, z, w]
    x, y, z, w = q
    vx, vy, vz = v
    tx = 2 * (y * vz - z * vy)
    ty = 2 * (z * vx - x * vz)
    tz = 2 * (x * vy - y * vx)
    return [vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx)]


def main(orig_path, quant_path, out_path):
    o, _ = read_glb(orig_path)
    q, rest = read_glb(quant_path)
    qn = q['nodes']
    # match by name: quantize may add unnamed wrapper nodes of its own (left as they are)
    by_name = {n['name']: n for n in o['nodes'] if n.get('name')}
    assert len(by_name) == sum(1 for n in o['nodes'] if n.get('name')), 'duplicate node names'
    moved = 0
    for b in list(qn):
        a = by_name.get(b.get('name'))
        if a is None:
            continue
        assert 'matrix' not in a and 'matrix' not in b, 'matrix nodes are not handled'
        t_o, r_o, s_o = a.get('translation', [0, 0, 0]), a.get('rotation', [0, 0, 0, 1]), a.get('scale', [1, 1, 1])
        t_q, r_q, s_q = b.get('translation', [0, 0, 0]), b.get('rotation', [0, 0, 0, 1]), b.get('scale', [1, 1, 1])
        assert max(abs(x - y) for x, y in zip(r_o, r_q)) < 1e-4, f'rotation changed on {b.get("name")}'
        for k in ('translation', 'rotation', 'scale'):
            b.pop(k, None)
            if k in a:
                b[k] = a[k]
        if 'mesh' not in b:
            continue
        # D = M_o^-1 M_q = T(S_o^-1 R^-1 (t_q - t_o)) * S_o^-1 S_q
        d = q_rotate(q_conj(r_o), [t_q[k] - t_o[k] for k in range(3)])
        child = {
            'name': f"{b.get('name', 'mesh')}_mesh",
            'mesh': b.pop('mesh'),
            'translation': [d[k] / s_o[k] for k in range(3)],
            'scale': [s_q[k] / s_o[k] for k in range(3)],
        }
        qn.append(child)
        b.setdefault('children', []).append(len(qn) - 1)
        moved += 1
    write_glb(out_path, q, rest)
    print(f'{out_path}: {moved} meshes moved under their pivots')


if __name__ == '__main__':
    main(*sys.argv[1:4])
