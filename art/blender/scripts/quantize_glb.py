"""Quantize a .glb's geometry (KHR_mesh_quantization) and keep every named node on its modelled pivot.

    python quantize_glb.py IN.glb OUT.glb

POSITION becomes int16 normalized about the mesh's own centre with one uniform scale (so normals stay
true), NORMAL int8 normalized, TEXCOORD_0 uint16 normalized when it lies in [0, 1]. The dequantisation
(translation + uniform scale) goes on a new first child "<name>_mesh" that holds the mesh, so the named
node keeps its TRS and code may move, turn or scale it about its pivot (as keep_pivots.py does after
gltf-transform). three.js reads the extension natively: no decoder, no WebAssembly.
"""
import json
import struct
import sys

import numpy as np

COMP = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NCOMP = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def read_glb(path):
    b = open(path, "rb").read()
    n = struct.unpack("<I", b[12:16])[0]
    j = json.loads(b[20:20 + n])
    m = struct.unpack("<I", b[20 + n:24 + n])[0]
    return j, b[28 + n:28 + n + m]


def read_acc(j, binb, i):
    a = j["accessors"][i]
    bv = j["bufferViews"][a["bufferView"]]
    dt = np.dtype(COMP[a["componentType"]])
    nc = NCOMP[a["type"]]
    off = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    stride = bv.get("byteStride", dt.itemsize * nc)
    raw = np.frombuffer(binb, dtype=np.uint8, count=stride * (a["count"] - 1) + dt.itemsize * nc, offset=off)
    rows = np.lib.stride_tricks.as_strided(raw, shape=(a["count"], dt.itemsize * nc), strides=(stride, 1))
    return np.ascontiguousarray(rows).view(dt).reshape(a["count"], nc)


def main(src, dst):
    j, binb = read_glb(src)
    out = bytearray()
    views, accs = [], []

    def push(arr, target=None, stride=None):
        while len(out) % 4:
            out.append(0)
        v = {"buffer": 0, "byteOffset": len(out), "byteLength": arr.nbytes}
        if stride:
            v["byteStride"] = stride
        if target:
            v["target"] = target
        out.extend(arr.tobytes())
        views.append(v)
        return len(views) - 1

    def acc(view, ctype, count, typ, normalized=False, mn=None, mx=None):
        a = {"bufferView": view, "componentType": ctype, "count": count, "type": typ}
        if normalized:
            a["normalized"] = True
        if mn is not None:
            a["min"], a["max"] = mn, mx
        accs.append(a)
        return len(accs) - 1

    mesh_xf = {}
    for mi, mesh in enumerate(j["meshes"]):
        pos_all = np.concatenate([read_acc(j, binb, p["attributes"]["POSITION"]) for p in mesh["primitives"]])
        lo, hi = pos_all.min(0), pos_all.max(0)
        c = (lo + hi) / 2
        s = float(max((hi - lo).max() / 2, 1e-6))
        mesh_xf[mi] = (c.tolist(), s)
        for p in mesh["primitives"]:
            at = p["attributes"]
            P = read_acc(j, binb, at["POSITION"]).astype(np.float64)
            q = np.clip(np.round((P - c) / s * 32767), -32767, 32767).astype(np.int16)
            q4 = np.zeros((len(q), 4), np.int16)
            q4[:, :3] = q
            na = {"POSITION": acc(push(q4, 34962, 8), 5122, len(q), "VEC3", True,
                                  (q.min(0) / 32767).tolist(), (q.max(0) / 32767).tolist())}
            if "NORMAL" in at:
                N = read_acc(j, binb, at["NORMAL"]).astype(np.float64)
                N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
                n4 = np.zeros((len(N), 4), np.int8)
                n4[:, :3] = np.clip(np.round(N * 127), -127, 127)
                na["NORMAL"] = acc(push(n4, 34962, 4), 5120, len(N), "VEC3", True)
            if "TEXCOORD_0" in at:
                T = read_acc(j, binb, at["TEXCOORD_0"])
                if T.min() >= 0 and T.max() <= 1:
                    t = np.round(T.astype(np.float64) * 65535).astype(np.uint16)
                    na["TEXCOORD_0"] = acc(push(t, 34962, 4), 5123, len(t), "VEC2", True)
                else:
                    na["TEXCOORD_0"] = acc(push(T.astype(np.float32), 34962, 8), 5126, len(T), "VEC2")
            p["attributes"] = na
            if "indices" in p:
                I = read_acc(j, binb, p["indices"]).ravel()
                I = I.astype(np.uint16) if I.max() < 65535 else I.astype(np.uint32)
                p["indices"] = acc(push(I, 34963), 5123 if I.dtype == np.uint16 else 5125, len(I), "SCALAR")

    # images (the placeholder export has none, but keep any) and every other non-geometry view
    for im in j.get("images", []):
        if "bufferView" in im:
            bv = j["bufferViews"][im["bufferView"]]
            raw = np.frombuffer(binb, np.uint8, bv["byteLength"], bv.get("byteOffset", 0))
            im["bufferView"] = push(raw)

    j["accessors"], j["bufferViews"] = accs, views
    while len(out) % 4:
        out.append(0)
    j["buffers"] = [{"byteLength": len(out)}]

    nodes = j["nodes"]
    for ni in range(len(nodes)):
        nd = nodes[ni]
        if "mesh" not in nd:
            continue
        c, s = mesh_xf[nd["mesh"]]
        child = {"name": nd.get("name", "node") + "_mesh", "mesh": nd.pop("mesh"), "translation": c, "scale": [s, s, s]}
        nodes.append(child)
        nd["children"] = [len(nodes) - 1] + nd.get("children", [])  # first, so meshIn finds it before any child

    for k in ("extensionsUsed", "extensionsRequired"):
        j[k] = sorted(set(j.get(k, [])) | {"KHR_mesh_quantization"})

    js = json.dumps(j, separators=(",", ":")).encode("utf-8")
    js += b" " * ((4 - len(js) % 4) % 4)
    total = 12 + 8 + len(js) + 8 + len(out)
    with open(dst, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total))
        f.write(struct.pack("<II", len(js), 0x4E4F534A))
        f.write(js)
        f.write(struct.pack("<II", len(out), 0x004E4942))
        f.write(out)
    print(f"{src} -> {dst}: {len(binb)} -> {len(out)} bytes of geometry")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
