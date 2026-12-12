#!/usr/bin/env python3
"""Convert the audited Ara GLB into Street Hoops' embedded, dependency-free data.

Authoring only; Python 3 standard library. The source GLB has one shared vertex
stream, one identity mesh node, one identity Armature, and a single skin. Fail
closed if a different export changes those assumptions. All normalization uses
one uniform scale; the gameplay simulation does not consume this asset.
"""

import argparse
import base64
import copy
import hashlib
import json
import math
from pathlib import Path
import struct

COMPONENTS = {5120: ("b", 1), 5121: ("B", 1), 5122: ("h", 2), 5123: ("H", 2),
              5125: ("I", 4), 5126: ("f", 4)}
WIDTHS = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def load_glb(path):
    raw = Path(path).read_bytes()
    magic, version, length = struct.unpack_from("<III", raw)
    assert magic == 0x46546C67 and version == 2 and length == len(raw)
    chunks = {}
    offset = 12
    while offset < length:
        size, kind = struct.unpack_from("<II", raw, offset)
        chunks[kind] = raw[offset + 8:offset + 8 + size]
        offset += size + 8
    document = json.loads(chunks[0x4E4F534A])
    assert len(document["buffers"]) == 1 and "uri" not in document["buffers"][0]
    return document, bytearray(chunks[0x004E4942]), raw


def view_bytes(doc, binary, index):
    view = doc["bufferViews"][index]
    assert view.get("buffer", 0) == 0
    start = view.get("byteOffset", 0)
    return binary[start:start + view["byteLength"]]


def read_accessor(doc, binary, index):
    accessor = doc["accessors"][index]
    width = WIDTHS[accessor["type"]]
    code, size = COMPONENTS[accessor["componentType"]]
    rows = [[0] * width for _ in range(accessor["count"])]
    if "bufferView" in accessor:
        view = doc["bufferViews"][accessor["bufferView"]]
        stride = view.get("byteStride", size * width)
        start = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
        rows = [list(struct.unpack_from("<" + code * width, binary, start + i * stride))
                for i in range(accessor["count"])]
    if "sparse" in accessor:
        sparse = accessor["sparse"]
        iv = doc["bufferViews"][sparse["indices"]["bufferView"]]
        vv = doc["bufferViews"][sparse["values"]["bufferView"]]
        icode, isize = COMPONENTS[sparse["indices"]["componentType"]]
        istart = iv.get("byteOffset", 0) + sparse["indices"].get("byteOffset", 0)
        vstart = vv.get("byteOffset", 0) + sparse["values"].get("byteOffset", 0)
        for i in range(sparse["count"]):
            slot = struct.unpack_from("<" + icode, binary, istart + i * isize)[0]
            rows[slot] = list(struct.unpack_from("<" + code * width, binary,
                                               vstart + i * size * width))
    assert not accessor.get("normalized"), "Unexpected normalized source accessor"
    assert all(math.isfinite(v) for row in rows for v in row)
    return rows


def scale_accessor(doc, binary, index, scale, columns=None):
    accessor = doc["accessors"][index]
    assert accessor["componentType"] == 5126
    width = WIDTHS[accessor["type"]]
    columns = range(width) if columns is None else columns
    locations = []
    if "bufferView" in accessor:
        view = doc["bufferViews"][accessor["bufferView"]]
        start = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
        stride = view.get("byteStride", width * 4)
        locations.extend(start + i * stride for i in range(accessor["count"]))
    if "sparse" in accessor:
        sparse = accessor["sparse"]
        view = doc["bufferViews"][sparse["values"]["bufferView"]]
        start = view.get("byteOffset", 0) + sparse["values"].get("byteOffset", 0)
        locations.extend(start + i * width * 4 for i in range(sparse["count"]))
    for location in locations:
        for column in columns:
            old = struct.unpack_from("<f", binary, location + column * 4)[0]
            struct.pack_into("<f", binary, location + column * 4, old * scale)
    for bound in ("min", "max"):
        if bound in accessor:
            for column in columns:
                accessor[bound][column] *= scale


def write_glb(path, doc, binary):
    data = json.dumps(doc, separators=(",", ":")).encode()
    data += b" " * (-len(data) % 4)
    binary += b"\x00" * (-len(binary) % 4)
    blob = struct.pack("<III", 0x46546C67, 2, 28 + len(data) + len(binary))
    blob += struct.pack("<II", len(data), 0x4E4F534A) + data
    blob += struct.pack("<II", len(binary), 0x004E4942) + binary
    Path(path).write_bytes(blob)
    return blob


def base64_packed(code, rows):
    flat = [value for row in rows for value in row]
    return base64.b64encode(struct.pack("<" + code * len(flat), *flat)).decode()


def multiply(a, b):
    return [sum(a[k * 4 + row] * b[col * 4 + k] for k in range(4))
            for col in range(4) for row in range(4)]


def matrix(translation, quaternion):
    x, y, z, w = quaternion
    return [1-2*(y*y+z*z), 2*(x*y+z*w), 2*(x*z-y*w), 0,
            2*(x*y-z*w), 1-2*(x*x+z*z), 2*(y*z+x*w), 0,
            2*(x*z+y*w), 2*(y*z-x*w), 1-2*(x*x+y*y), 0,
            *translation, 1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source")
    parser.add_argument("output", help="Output directory")
    parser.add_argument("--height", type=float, default=1.95)
    args = parser.parse_args()
    assert 1.0 <= args.height <= 3.0
    out = Path(args.output)
    out.mkdir(parents=True, exist_ok=True)
    doc, binary, source = load_glb(args.source)
    assert not doc.get("extensionsRequired")
    assert len(doc["skins"]) == 1 and len(doc["meshes"]) == 1
    skin = doc["skins"][0]
    primitives = doc["meshes"][0]["primitives"]
    attributes = primitives[0]["attributes"]
    assert all(p["attributes"] == attributes and p.get("mode", 4) == 4 for p in primitives)
    assert {"POSITION", "NORMAL", "TEXCOORD_0", "JOINTS_0", "WEIGHTS_0"} <= attributes.keys()
    mesh_nodes = [n for n in doc["nodes"] if "mesh" in n]
    assert len(mesh_nodes) == 1
    assert all(not mesh_nodes[0].get(k) for k in ("translation", "rotation", "scale", "matrix"))

    positions = read_accessor(doc, binary, attributes["POSITION"])
    source_height = max(p[1] for p in positions) - min(p[1] for p in positions)
    assert abs(min(p[1] for p in positions)) < 0.0001
    # Keep an already normalized float32 source stable when authoring weights
    # or LODs. A second export must not slowly alter the shared skeleton.
    scale = 1.0 if abs(args.height-source_height) < 1e-7 else args.height / source_height
    scaled = {attributes["POSITION"]}
    for primitive in primitives:
        for morph in primitive.get("targets", []):
            if "POSITION" in morph:
                scaled.add(morph["POSITION"])
    for animation in doc.get("animations", []):
        for channel in animation["channels"]:
            if channel["target"]["path"] == "translation":
                scaled.add(animation["samplers"][channel["sampler"]]["output"])
    for index in scaled:
        scale_accessor(doc, binary, index, scale)
    scale_accessor(doc, binary, skin["inverseBindMatrices"], scale, [12, 13, 14])
    for node in doc["nodes"]:
        if "translation" in node:
            node["translation"] = [v * scale for v in node["translation"]]
        assert "matrix" not in node, "Unexpected matrix transform"
        assert node.get("scale", [1, 1, 1]) == [1, 1, 1]

    normalized = write_glb(out / "Street-Hoops-Athlete-195cm.glb", doc, binary)
    stream = {name: read_accessor(doc, binary, index) for name, index in attributes.items()}
    rows = [stream["POSITION"][i] + stream["NORMAL"][i] + stream["TEXCOORD_0"][i]
            + stream["JOINTS_0"][i] + stream["WEIGHTS_0"][i]
            for i in range(len(stream["POSITION"]))]
    assert all(len(row) == 16 for row in rows)
    weight_error = max(abs(sum(row) - 1) for row in stream["WEIGHTS_0"])
    assert weight_error < 0.0001
    assert all(0 <= j < len(skin["joints"]) for row in stream["JOINTS_0"] for j in row)
    assert all(0 <= w <= 1 for row in stream["WEIGHTS_0"] for w in row)

    parents = {child: parent for parent, node in enumerate(doc["nodes"])
               for child in node.get("children", [])}
    lookup = {node: bone for bone, node in enumerate(skin["joints"])}
    inverse = read_accessor(doc, binary, skin["inverseBindMatrices"])
    bones = []
    for i, index in enumerate(skin["joints"]):
        node = doc["nodes"][index]
        parent = lookup.get(parents.get(index), -1)
        assert parent < i, "Bone array must be topological"
        if parent == -1 and index in parents:
            armature = doc["nodes"][parents[index]]
            assert all(not armature.get(k) for k in ("translation", "rotation", "scale", "matrix"))
        bones.append({"name": node["name"], "parent": parent,
                      "translation": node.get("translation", [0, 0, 0]),
                      "rotation": node.get("rotation", [0, 0, 0, 1]),
                      "inverseBind": inverse[i]})
    identity = [1 if i % 5 == 0 else 0 for i in range(16)]
    globals_ = []
    bind_error = 0
    for bone in bones:
        global_ = matrix(bone["translation"], bone["rotation"])
        if bone["parent"] != -1:
            global_ = multiply(globals_[bone["parent"]], global_)
        globals_.append(global_)
        product = multiply(global_, bone["inverseBind"])
        bind_error = max(bind_error, max(abs(a - b) for a, b in zip(product, identity)))
    assert bind_error < 0.0001, f"Bind matrix error {bind_error}"

    draws = []
    for primitive in primitives:
        indices = read_accessor(doc, binary, primitive["indices"])
        assert len(indices) % 3 == 0 and max(v[0] for v in indices) < len(rows)
        component = 5123 if max(v[0] for v in indices) < 65536 else 5125
        draws.append({"material": primitive["material"], "componentType": component,
                      "count": len(indices),
                      "indices": base64_packed(COMPONENTS[component][0], indices)})
    textures = []
    for texture in doc.get("textures", []):
        image = doc["images"][texture["source"]]
        assert "uri" not in image
        textures.append({"name": image.get("name", ""), "mimeType": image["mimeType"],
                         "data": base64.b64encode(view_bytes(doc, binary, image["bufferView"])).decode(),
                         "sampler": doc.get("samplers", [{}])[texture.get("sampler", 0)]})
    animations = []
    for animation in doc.get("animations", []):
        channels = []
        for channel in animation["channels"]:
            target = channel["target"]
            if target["node"] not in lookup:
                continue  # Facial morph curves stay in the source GLB, not this runtime.
            sampler = animation["samplers"][channel["sampler"]]
            interpolation = sampler.get("interpolation", "LINEAR")
            assert interpolation in ("LINEAR", "STEP")
            channels.append({"bone": lookup[target["node"]], "path": target["path"],
                             "times": [round(x[0], 7) for x in read_accessor(doc, binary, sampler["input"])],
                             "values": [round(x, 7) for row in read_accessor(doc, binary, sampler["output"]) for x in row],
                             "interpolation": interpolation})
        animations.append({"name": animation["name"], "channels": channels})
    asset = {"version": 1, "height": args.height, "sourceHeight": source_height,
             "normalizationScale": scale, "vertexCount": len(rows),
             "sourceSha256": hashlib.sha256(source).hexdigest(),
             "glbSha256": hashlib.sha256(normalized).hexdigest(),
             "vertices": base64_packed("f", rows), "primitives": draws,
             "bones": bones, "materials": copy.deepcopy(doc["materials"]),
             "textures": textures, "animations": animations}
    encoded = json.dumps(asset, separators=(",", ":"), ensure_ascii=True)
    (out / "athlete-data.js").write_text("// Generated by convert-athlete.py; see THIRD-PARTY-NOTICES.md.\nexport const athleteAsset = " + encoded + ";\n")
    report = {k: asset[k] for k in ("version", "height", "sourceHeight", "normalizationScale", "vertexCount", "sourceSha256", "glbSha256")}
    report.update(triangles=sum(d["count"] for d in draws)//3,
                  primitiveCount=len(draws), boneCount=len(bones),
                  textureCount=len(textures), animations=[a["name"] for a in animations],
                  maxWeightError=weight_error, maxBindPoseError=bind_error,
                  runtimeBytes=(out / "athlete-data.js").stat().st_size)
    (out / "audit.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
