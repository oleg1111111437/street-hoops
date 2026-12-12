#!/usr/bin/env python3
"""Restore original body faces hidden by the sleeveless jersey's static mask.

Both inputs must be exports of exactly the same Ara character, normalized to
the same height. The reference differs only by top='none'; retain shoes and
shorts so other body masks and the ground offset remain the same. No body is
invented, enlarged or shifted. Existing surface geometry is unchanged; only
the exact missing Skin triangles from the reference are reinserted. This
lets the torso remain present when animated cloth uncovers the armholes.

convert-athlete.py must be beside this script. Authoring only; Python stdlib.
"""

import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import struct


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('reference', type=Path)
    parser.add_argument('destination', type=Path)
    args = parser.parse_args()
    assert args.destination.resolve() not in (args.source.resolve(), args.reference.resolve())
    specification = importlib.util.spec_from_file_location('athlete_converter', Path(__file__).with_name('convert-athlete.py'))
    converter = importlib.util.module_from_spec(specification)
    specification.loader.exec_module(converter)
    doc, binary, source = converter.load_glb(args.source)
    ref, ref_binary, reference = converter.load_glb(args.reference)
    def skin_part(document):
        return next(p for p in document['meshes'][0]['primitives'] if document['materials'][p['material']]['name'] == 'Skin')
    primitive, ref_primitive = skin_part(doc), skin_part(ref)
    attr, ref_attr = primitive['attributes'], ref_primitive['attributes']
    assert set(attr) == set(ref_attr)
    assert len(doc['skins']) == len(ref['skins']) == 1
    assert [doc['nodes'][i] for i in doc['skins'][0]['joints']] == [ref['nodes'][i] for i in ref['skins'][0]['joints']]
    assert converter.read_accessor(doc, binary, doc['skins'][0]['inverseBindMatrices']) == converter.read_accessor(ref, ref_binary, ref['skins'][0]['inverseBindMatrices'])
    assert doc['materials'][primitive['material']] == ref['materials'][ref_primitive['material']]
    streams = {name:converter.read_accessor(doc, binary, index) for name,index in attr.items()}
    ref_streams = {name:converter.read_accessor(ref, ref_binary, index) for name,index in ref_attr.items()}
    indices = [row[0] for row in converter.read_accessor(doc, binary, primitive['indices'])]
    ref_indices = [row[0] for row in converter.read_accessor(ref, ref_binary, ref_primitive['indices'])]
    old_count = len(streams['POSITION'])
    # Original UV seams are retained. The source recomputes 135 boundary
    # normals after applying its mask; reusing the existing normal on a shared
    # vertex preserves the existing surface and joins the restored faces.
    def key(data, index):
        return tuple(data['POSITION'][index]+data['TEXCOORD_0'][index])
    lookup = {key(streams, i):i for i in set(indices)}
    def triangle_key(data, face):
        return tuple(sorted(key(data, i) for i in face))
    old_faces = {triangle_key(streams, indices[i:i+3]) for i in range(0,len(indices),3)}
    reference_faces = {triangle_key(ref_streams, ref_indices[i:i+3]) for i in range(0,len(ref_indices),3)}
    assert old_faces <= reference_faces, 'The reference must contain the same original body'
    added, added_reference_vertices = [], []
    for offset in range(0,len(ref_indices),3):
        face = ref_indices[offset:offset+3]
        if triangle_key(ref_streams, face) in old_faces:
            continue
        for ref_index in face:
            vertex_key = key(ref_streams, ref_index)
            if vertex_key not in lookup:
                lookup[vertex_key] = len(streams['POSITION'])
                added_reference_vertices.append(ref_index)
                for name in streams:
                    streams[name].append(ref_streams[name][ref_index])
            added.append(lookup[vertex_key])
    assert len(added) == 1900*3, f'Unexpected restored body triangle count: {len(added)//3}'
    assert len(added_reference_vertices) == 949
    new_count = len(streams['POSITION'])
    replacements = {}
    def replace_accessor(index, rows):
        accessor = doc['accessors'][index]
        assert 'sparse' not in accessor and accessor.get('byteOffset', 0) == 0
        view = doc['bufferViews'][accessor['bufferView']]
        assert 'byteStride' not in view
        code,_ = converter.COMPONENTS[accessor['componentType']]
        flat = [value for row in rows for value in row]
        replacements[accessor['bufferView']] = struct.pack('<'+code*len(flat), *flat)
        accessor['count'] = len(rows)
    for name in attr:
        replace_accessor(attr[name], streams[name])
    replace_accessor(primitive['indices'], [[i] for i in indices+added])
    # Facial morph targets remain valid: these restored trunk vertices lie
    # entirely outside all sparse facial morphs in the matching reference.
    targets = doc['meshes'][0]['primitives'][0].get('targets', [])
    ref_targets = ref['meshes'][0]['primitives'][0].get('targets', [])
    assert len(targets) == len(ref_targets)
    for target, ref_target in zip(targets, ref_targets):
        for semantic,index in target.items():
            accessor = doc['accessors'][index]
            assert 'bufferView' not in accessor, 'This audited model uses sparse facial targets'
            ref_accessor = ref['accessors'][ref_target[semantic]]
            sparse = ref_accessor.get('sparse')
            if sparse:
                index_info = sparse['indices']
                view = ref['bufferViews'][index_info['bufferView']]
                code,size = converter.COMPONENTS[index_info['componentType']]
                start = view.get('byteOffset',0)+index_info.get('byteOffset',0)
                sparse_indices = {struct.unpack_from('<'+code,ref_binary,start+i*size)[0] for i in range(sparse['count'])}
                assert not sparse_indices.intersection(added_reference_vertices), 'Unexpected torso facial displacement'
            accessor['count'] = new_count
    # Repack the buffer views rather than retaining a second copy of all mesh
    # streams in the GLB. All unrelated image/animation data stays byte-identical.
    old_views = [converter.view_bytes(doc,binary,i) for i in range(len(doc['bufferViews']))]
    rebuilt = bytearray()
    for i,view in enumerate(doc['bufferViews']):
        rebuilt.extend(b'\0'*(-len(rebuilt)%4))
        chunk = replacements.get(i,old_views[i])
        view['byteOffset'], view['byteLength'] = len(rebuilt),len(chunk)
        rebuilt.extend(chunk)
    doc['buffers'][0]['byteLength'] = len(rebuilt)
    args.destination.parent.mkdir(parents=True,exist_ok=True)
    result = converter.write_glb(args.destination,doc,rebuilt)
    report = {
        'version':1, 'sourceSha256':hashlib.sha256(source).hexdigest(),
        'referenceSha256':hashlib.sha256(reference).hexdigest(),
        'repairedSha256':hashlib.sha256(result).hexdigest(),
        'originalVertices':old_count, 'vertices':new_count,
        'originalSkinTriangles':len(indices)//3, 'restoredSkinTriangles':len(added)//3,
        'restoredVertices':len(added_reference_vertices),
        'existingFacesUnchanged':True, 'existingPositionsUnchanged':True,
        'skeletonIdenticalToReference':True, 'facialMorphsPreserved':len(targets),
    }
    args.destination.with_suffix('.torso-audit.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps(report,indent=2))


if __name__ == '__main__':
    main()
