"""Author a whole-mesh low LOD; run with Blender 4.3.2 --background --python.

No model sources or project files are overwritten. Materials, skeleton and
textures reference the existing high asset. Shape keys stay in the high GLB;
this runtime LOD has no facial morphs, like the existing runtime high mesh.
"""

import argparse
import base64
import bpy
import hashlib
import json
import math
from mathutils import Matrix, Vector
from pathlib import Path
import re
import struct
import sys

ROOT = Path(__file__).resolve().parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--source', type=Path, default=ROOT / 'runtime/Street-Hoops-Athlete-195cm.glb')
parser.add_argument('--runtime', type=Path, default=ROOT / 'runtime/athlete-data.js')
parser.add_argument('--out', type=Path, default=ROOT / 'lod')
arguments = parser.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
SOURCE, RUNTIME, OUT = arguments.source, arguments.runtime, arguments.out
OUT.mkdir(parents=True, exist_ok=True)
text = RUNTIME.read_text()
high = json.loads(text[text.index('{'):text.rindex(';')])
bone_lookup = {bone['name']: index for index, bone in enumerate(high['bones'])}
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(SOURCE), merge_vertices=True)
mesh = next(o for o in bpy.context.scene.objects
            if o.type == 'MESH' and any(m.type == 'ARMATURE' for m in o.modifiers))
armature = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
for obj in bpy.context.scene.objects:
    if obj.animation_data:
        obj.animation_data.action = None
        for track in obj.animation_data.nla_tracks:
            track.mute = True
armature.data.pose_position = 'REST'
for pose in armature.pose.bones:
    pose.matrix_basis = Matrix.Identity(4)
mesh.shape_key_clear()
for modifier in mesh.modifiers:
    if modifier.type == 'ARMATURE':
        modifier.show_viewport = False
        modifier.show_render = False
source_triangles = sum(len(p.vertices) - 2 for p in mesh.data.polygons)
decimate = mesh.modifiers.new('Street Hoops distance LOD', 'DECIMATE')
decimate.decimate_type = 'COLLAPSE'
decimate.ratio = min(1.0, 16000 / source_triangles)
decimate.use_collapse_triangulate = True
bpy.context.view_layer.objects.active = mesh
mesh.select_set(True)
while mesh.modifiers[0] != decimate:
    bpy.ops.object.modifier_move_up(modifier=decimate.name)
bpy.ops.object.modifier_apply(modifier=decimate.name)
mesh.data.calc_loop_triangles()
world = mesh.matrix_world.copy()
normal_matrix = world.to_3x3().inverted().transposed()
uvs = mesh.data.uv_layers.active.data
bone_groups = {g.index: bone_lookup[g.name] for g in mesh.vertex_groups if g.name in bone_lookup}
assert len(mesh.material_slots) == len(high['materials'])
for index, slot in enumerate(mesh.material_slots):
    assert re.sub(r'\.\d+$', '', slot.name) == high['materials'][index]['name']

# Blender uses +Z up and glTF uses +Y up, with character facing +Z.
def to_gltf(vector):
    return [vector.x, vector.z, -vector.y]

weights = []
for vertex in mesh.data.vertices:
    ranked = sorted([(bone_groups[g.group], g.weight) for g in vertex.groups
                     if g.group in bone_groups and g.weight > 0], key=lambda v: -v[1])[:4]
    assert ranked, f'Unweighted vertex {vertex.index}'
    total = sum(v[1] for v in ranked)
    joints = [float(j) for j, _ in ranked] + [0.0] * (4 - len(ranked))
    values = [w / total for _, w in ranked] + [0.0] * (4 - len(ranked))
    weights.append(joints + values)

vertices = bytearray()
known = {}
draws = [[] for _ in mesh.material_slots]
max_weight_error = 0
min_y, max_y = math.inf, -math.inf
for triangle in mesh.data.loop_triangles:
    draw = draws[triangle.material_index]
    for loop_index in triangle.loops:
        loop = mesh.data.loops[loop_index]
        vertex = mesh.data.vertices[loop.vertex_index]
        position = to_gltf(world @ vertex.co)
        # A low LOD uses smooth vertex normals. Carrying the imported per-corner
        # custom normals through collapse splits almost every triangle again.
        normal = to_gltf((normal_matrix @ vertex.normal).normalized())
        uv = uvs[loop_index].uv
        row = position + normal + [uv.x, 1.0 - uv.y] + weights[loop.vertex_index]
        assert all(math.isfinite(v) for v in row)
        packed = struct.pack('<16f', *row)
        if packed not in known:
            known[packed] = len(known)
            vertices.extend(packed)
        draw.append(known[packed])
        min_y, max_y = min(min_y, position[1]), max(max_y, position[1])
        # Check the packed float32 data that the game will actually decode.
        max_weight_error = max(max_weight_error, abs(sum(struct.unpack('<16f', packed)[12:16]) - 1))
primitives = []
for material, indices in enumerate(draws):
    if not indices:
        continue
    code = 'H' if max(indices) < 65536 else 'I'
    primitives.append({'material': material, 'componentType': 5123 if code == 'H' else 5125,
                       'count': len(indices),
                       'indices': base64.b64encode(struct.pack('<' + code * len(indices), *indices)).decode()})
triangle_count = sum(len(draw) for draw in draws) // 3
assert 10000 <= triangle_count <= 18000
assert abs(max_y - min_y - high['height']) < .005
assert max_weight_error < .000001
lod = {'version': 1, 'height': high['height'], 'vertexCount': len(known),
       'sourceGlbSha256': hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
       'vertices': base64.b64encode(vertices).decode(), 'primitives': primitives}
payload = '// Generated by build-athlete-lod.py; shares the high asset bones/materials/textures.\nexport const athleteLowDetail = '
payload += json.dumps(lod, separators=(',', ':')) + ';\n'
(OUT / 'athlete-low.js').write_text(payload)
report = {'sourceTriangles': source_triangles, 'triangles': triangle_count,
          'vertices': len(known), 'draws': len(primitives),
          'sizeBytes': len(payload.encode()), 'maxWeightError': max_weight_error,
          'heightBounds': [min_y, max_y], 'blenderVersion': bpy.app.version_string,
          'sha256': hashlib.sha256(payload.encode()).hexdigest()}
(OUT / 'lod-audit.json').write_text(json.dumps(report, indent=2) + '\n')
for modifier in mesh.modifiers:
    if modifier.type == 'ARMATURE':
        modifier.show_viewport = True
        modifier.show_render = True
armature.data.pose_position = 'POSE'
bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'athlete-low.blend'))
print('LOD_AUDIT', json.dumps(report))
