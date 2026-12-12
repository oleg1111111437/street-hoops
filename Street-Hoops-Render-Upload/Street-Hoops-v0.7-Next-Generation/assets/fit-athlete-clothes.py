#!/usr/bin/env python3
"""Fit the repaired athlete's sleeveless chest and tuck its jersey into shorts.

This authoring pass is deliberately local: chest skin inside the jersey gets
a smooth torso-weight transition, leaving the upper arms free. The lower
jersey is clipped through the middle of the existing waistband and tucked
inward over its final 30 mm. It does not enlarge the shirt or remove body
faces, and it does not touch the shoes, skeleton, animation clips or physics.

Requires convert-athlete.py alongside this script; Python standard library.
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
    parser.add_argument('--hem-y', type=float, default=1.202)
    parser.add_argument('--tuck', type=float, default=.012)
    args = parser.parse_args()
    assert args.source.resolve() != args.destination.resolve()
    assert 1.195 <= args.hem_y <= 1.210 and 0 <= args.tuck <= .02
    spec = importlib.util.spec_from_file_location('converter', Path(__file__).with_name('convert-athlete.py'))
    converter = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(converter)
    doc, binary, source = converter.load_glb(args.source)
    primitives = doc['meshes'][0]['primitives']
    attributes = primitives[0]['attributes']
    assert all(p['attributes'] == attributes for p in primitives)
    data = {name:converter.read_accessor(doc,binary,index) for name,index in attributes.items()}
    source_count = len(data['POSITION'])
    bone_names = [doc['nodes'][i]['name'] for i in doc['skins'][0]['joints']]
    bone_lookup = {name:i for i,name in enumerate(bone_names)}
    skin = next(p for p in primitives if doc['materials'][p['material']]['name'] == 'Skin')
    jersey = next(p for p in primitives if doc['materials'][p['material']]['name'] == 'Basketball jersey')
    skin_indices = {row[0] for row in converter.read_accessor(doc,binary,skin['indices'])}
    shirt_indices = [row[0] for row in converter.read_accessor(doc,binary,jersey['indices'])]
    skin_changes = 0
    before_arm_max, after_arm_max = 0.0, 0.0
    for index in sorted(skin_indices):
        x,y,_ = data['POSITION'][index]
        # The closed chest ends before the arm root (x~0.207 m); fade out
        # across the shoulder so exposed upper-arm tissue keeps its rotation.
        torso = (1-smoothstep(.19,.25,abs(x))) * (1-smoothstep(1.59,1.71,y))
        if y < 1.40 or torso <= 0:
            continue
        original = {j:w for j,w in zip(data['JOINTS_0'][index],data['WEIGHTS_0'][index]) if w>0}
        moved = sum(original.get(bone_lookup[name],0) for name in ('LeftArm','RightArm'))*torso
        if moved < 1e-8:
            continue
        before_arm = sum(original.get(bone_lookup[name],0) for name in ('LeftArm','RightArm'))
        before_arm_max = max(before_arm_max,before_arm)
        for name in ('LeftArm','RightArm'):
            j=bone_lookup[name]
            if j in original:
                original[j] *= 1-torso
        original[bone_lookup['Spine2']] = original.get(bone_lookup['Spine2'],0)+moved
        ranked=sorted(((j,w) for j,w in original.items() if w>0),key=lambda row:-row[1])[:4]
        total=sum(w for _,w in ranked)
        data['JOINTS_0'][index]=[j for j,_ in ranked]+[0]*(4-len(ranked))
        data['WEIGHTS_0'][index]=[w/total for _,w in ranked]+[0.0]*(4-len(ranked))
        after_arm_max=max(after_arm_max,sum(w for j,w in zip(data['JOINTS_0'][index],data['WEIGHTS_0'][index]) if bone_names[j] in ('LeftArm','RightArm')))
        skin_changes += 1
    intersections = {}
    def intersect(first,second):
        key=tuple(sorted((first,second)))
        if key in intersections:
            return intersections[key]
        a,b=data['POSITION'][first],data['POSITION'][second]
        t=(args.hem_y-a[1])/(b[1]-a[1])
        assert 0<=t<=1
        index=len(data['POSITION'])
        for semantic in ('POSITION','NORMAL','TEXCOORD_0'):
            row=[u+(v-u)*t for u,v in zip(data[semantic][first],data[semantic][second])]
            if semantic=='POSITION':row[1]=args.hem_y
            if semantic=='NORMAL':
                norm=math.sqrt(sum(v*v for v in row));row=[v/norm for v in row]
            data[semantic].append(row)
        weights={}
        for endpoint,mix in ((first,1-t),(second,t)):
            for joint,weight in zip(data['JOINTS_0'][endpoint],data['WEIGHTS_0'][endpoint]):
                weights[joint]=weights.get(joint,0)+weight*mix
        ranked=sorted(((j,w) for j,w in weights.items() if w>0),key=lambda row:-row[1])[:4]
        total=sum(w for _,w in ranked)
        data['JOINTS_0'].append([j for j,_ in ranked]+[0]*(4-len(ranked)))
        data['WEIGHTS_0'].append([w/total for _,w in ranked]+[0.0]*(4-len(ranked)))
        intersections[key]=index
        return index
    clipped=[]
    for offset in range(0,len(shirt_indices),3):
        face=shirt_indices[offset:offset+3]
        polygon=[]
        for current,following in zip(face,face[1:]+face[:1]):
            current_inside=data['POSITION'][current][1]>=args.hem_y
            next_inside=data['POSITION'][following][1]>=args.hem_y
            if current_inside:polygon.append(current)
            if current_inside != next_inside:polygon.append(intersect(current,following))
        for i in range(1,len(polygon)-1):
            clipped.extend((polygon[0],polygon[i],polygon[i+1]))
    tucked=0
    for index in set(clipped):
        position=data['POSITION'][index]
        factor=1-smoothstep(args.hem_y,args.hem_y+.030,position[1])
        if factor<=0:continue
        x,z=position[0],position[2]-.045
        radial=math.hypot(x,z)
        ratio=max(.5,(radial-args.tuck*factor)/radial)
        position[0]=x*ratio;position[2]=.045+z*ratio
        tucked+=1
    replacements={}
    def replace(index,rows):
        accessor=doc['accessors'][index]
        assert 'sparse' not in accessor and accessor.get('byteOffset',0)==0
        view=doc['bufferViews'][accessor['bufferView']]
        assert 'byteStride' not in view
        code,_=converter.COMPONENTS[accessor['componentType']]
        flat=[v for row in rows for v in row]
        replacements[accessor['bufferView']]=struct.pack('<'+code*len(flat),*flat)
        accessor['count']=len(rows)
    for semantic,index in attributes.items():replace(index,data[semantic])
    replace(jersey['indices'],[[i] for i in clipped])
    count=len(data['POSITION'])
    for target in primitives[0].get('targets',[]):
        for accessor_index in target.values():
            accessor=doc['accessors'][accessor_index]
            assert 'bufferView' not in accessor
            # Only garment vertices were added, and all facial morphs are zero
            # there. Sparse facial indices remain unchanged.
            if 'sparse' in accessor:
                sparse=accessor['sparse'];info=sparse['indices'];view=doc['bufferViews'][info['bufferView']]
                code,size=converter.COMPONENTS[info['componentType']]
                start=view.get('byteOffset',0)+info.get('byteOffset',0)
                sparse_indices={struct.unpack_from('<'+code,binary,start+i*size)[0] for i in range(sparse['count'])}
                assert not sparse_indices.intersection(shirt_indices)
            accessor['count']=count
    old_views=[converter.view_bytes(doc,binary,i) for i in range(len(doc['bufferViews']))]
    rebuilt=bytearray()
    for i,view in enumerate(doc['bufferViews']):
        rebuilt.extend(b'\0'*(-len(rebuilt)%4));chunk=replacements.get(i,old_views[i])
        view['byteOffset'],view['byteLength']=len(rebuilt),len(chunk);rebuilt.extend(chunk)
    doc['buffers'][0]['byteLength']=len(rebuilt)
    args.destination.parent.mkdir(parents=True,exist_ok=True)
    result=converter.write_glb(args.destination,doc,rebuilt)
    report={'version':1,'sourceSha256':hashlib.sha256(source).hexdigest(),'fittedSha256':hashlib.sha256(result).hexdigest(),
            'sourceVertices':source_count,'vertices':count,'chestSkinVerticesReweighted':skin_changes,
            'beforeChestArmWeightMax':before_arm_max,'afterChestArmWeightMax':after_arm_max,
            'jerseyTrianglesBefore':len(shirt_indices)//3,'jerseyTrianglesAfter':len(clipped)//3,
            'jerseyHemY':args.hem_y,'tuckMetres':args.tuck,'tuckedVertices':tucked,
            'bodyFacesRemoved':0,'shoeChanges':0,'skeletonChanges':0,'clipChanges':0}
    args.destination.with_suffix('.fit-audit.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps(report,indent=2))


if __name__=='__main__':main()
