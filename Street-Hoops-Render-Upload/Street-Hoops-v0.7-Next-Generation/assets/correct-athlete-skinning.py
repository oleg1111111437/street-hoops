#!/usr/bin/env python3
"""Correct the audited athlete's sleeveless jersey and rigid sneaker weights.

Run against the already normalized GLB. This is authoring only and does not
change positions, UVs, normals, topology, materials, bones or animation clips.
The original GLB is never overwritten. convert-athlete.py must be beside this
script. No runtime dependency is introduced.

The garment follows the existing torso weights and the clavicles. Upper-arm
motion cannot pull the sleeveless armholes into loose flaps. The clavicle
contribution rises smoothly near the shoulder, and is limited to 35 percent;
the remaining weight goes to the upper torso. Head/neck and thigh influences
are moved onto the torso/pelvis. The whole shirt is not made a rigid object.
All sneaker pieces follow their own Foot bone exactly, matching the source
generator's stated rigid-shoe intent without its accidental shin influence.
"""

import argparse
import hashlib
import importlib.util
import json
import math
from pathlib import Path
import struct


def smoothstep(lo, hi, value):
    t = min(1.0, max(0.0, (value-lo)/(hi-lo)))
    return t*t*(3-2*t)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('destination', type=Path)
    args = parser.parse_args()
    assert args.source.resolve() != args.destination.resolve(), 'Preserve the high source'
    specification = importlib.util.spec_from_file_location('athlete_converter', Path(__file__).with_name('convert-athlete.py'))
    converter = importlib.util.module_from_spec(specification)
    specification.loader.exec_module(converter)
    document, binary, source = converter.load_glb(args.source)
    primitives = document['meshes'][0]['primitives']
    attributes = primitives[0]['attributes']
    assert all(primitive['attributes'] == attributes for primitive in primitives)
    positions = converter.read_accessor(document, binary, attributes['POSITION'])
    assert abs(max(p[1] for p in positions)-1.95) < .001
    joints = converter.read_accessor(document, binary, attributes['JOINTS_0'])
    weights = converter.read_accessor(document, binary, attributes['WEIGHTS_0'])
    bone_names = [document['nodes'][index]['name'] for index in document['skins'][0]['joints']]
    bone_lookup = {name:index for index, name in enumerate(bone_names)}
    garment_indices, shoe_indices = set(), set()
    original_by_vertex = {}
    for primitive in primitives:
        name = document['materials'][primitive['material']]['name']
        indices = {row[0] for row in converter.read_accessor(document, binary, primitive['indices'])}
        if 'jersey' in name.lower():
            garment_indices.update(indices)
        if name.startswith('Sneaker '):
            shoe_indices.update(indices)
    assert garment_indices and shoe_indices and not garment_indices.intersection(shoe_indices)
    allowed = {'Hips', 'Spine', 'Spine1', 'Spine2', 'LeftShoulder', 'RightShoulder'}
    before_arm_max, before_shin_max = 0.0, 0.0
    shoulder_max = 0.0
    for index in sorted(garment_indices | shoe_indices):
        old = {bone_names[j]:w for j,w in zip(joints[index], weights[index]) if w > 0}
        original_by_vertex[index] = (joints[index][:], weights[index][:])
        if index in shoe_indices:
            side = 'Left' if positions[index][0] > 0 else 'Right'
            assert side+'Foot' in old and old[side+'Foot'] > .8
            before_shin_max = max(before_shin_max, old.get(side+'Leg', 0))
            new = {side+'Foot':1.0}
        else:
            before_arm_max = max(before_arm_max, sum(w for name,w in old.items() if 'Arm' in name))
            new = {}
            for name, weight in old.items():
                # The straps may follow clavicle lift, but never humeral rotation.
                if name in ('LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm'):
                    name = ('Left' if name.startswith('Left') else 'Right')+'Shoulder'
                elif name in ('Neck', 'Head'):
                    name = 'Spine2'
                elif name in ('LeftUpLeg', 'RightUpLeg'):
                    name = 'Hips'
                assert name in allowed, f'Unexpected garment influence {name}'
                new[name] = new.get(name, 0)+weight
            # At the bottom of the armhole the cloth belongs wholly to the torso.
            # Smoothly restore a limited clavicle share towards the strap top.
            shoulder_factor = smoothstep(1.49, 1.63, positions[index][1])
            for side in ('Left', 'Right'):
                name = side+'Shoulder'
                if name in new:
                    previous = new[name]
                    new[name] = min(.35, previous*shoulder_factor)
                    new['Spine2'] = new.get('Spine2', 0)+previous-new[name]
            shoulder_max = max(shoulder_max, new.get('LeftShoulder', 0)+new.get('RightShoulder', 0))
        ranked = sorted(((bone_lookup[name], weight) for name,weight in new.items() if weight > 0), key=lambda row: -row[1])[:4]
        total = sum(weight for _,weight in ranked)
        joints[index] = [joint for joint,_ in ranked] + [0]*(4-len(ranked))
        weights[index] = [weight/total for _,weight in ranked] + [0.0]*(4-len(ranked))
    for attribute, rows in (('JOINTS_0', joints), ('WEIGHTS_0', weights)):
        accessor = document['accessors'][attributes[attribute]]
        assert 'sparse' not in accessor and accessor['type'] == 'VEC4'
        view = document['bufferViews'][accessor['bufferView']]
        code, size = converter.COMPONENTS[accessor['componentType']]
        start = view.get('byteOffset', 0)+accessor.get('byteOffset', 0)
        stride = view.get('byteStride', size*4)
        for index in sorted(garment_indices | shoe_indices):
            struct.pack_into('<'+code*4, binary, start+index*stride, *rows[index])
    args.destination.parent.mkdir(parents=True, exist_ok=True)
    result = converter.write_glb(args.destination, document, binary)
    new_weights = converter.read_accessor(document, binary, attributes['WEIGHTS_0'])
    assert converter.read_accessor(document, binary, attributes['POSITION']) == positions
    max_error = max(abs(sum(row)-1) for row in new_weights)
    assert max_error < 1e-6
    report = {
        'version':1, 'sourceSha256':hashlib.sha256(source).hexdigest(),
        'correctedSha256':hashlib.sha256(result).hexdigest(),
        'garmentVertices':len(garment_indices), 'shoeVertices':len(shoe_indices),
        'garmentArmWeightBeforeMax':before_arm_max, 'garmentArmWeightAfterMax':0,
        'garmentShoulderWeightAfterMax':shoulder_max,
        'shoeShinWeightBeforeMax':before_shin_max, 'shoeShinWeightAfterMax':0,
        'maxPackedWeightSumError':max_error,
        'positionsUnchanged':True, 'materialsUnchanged':True, 'skeletonUnchanged':True,
        'animationsUnchanged':True,
    }
    args.destination.with_suffix('.skinning-audit.json').write_text(json.dumps(report, indent=2)+'\n')
    print(json.dumps(report, indent=2))


if __name__ == '__main__':
    main()
