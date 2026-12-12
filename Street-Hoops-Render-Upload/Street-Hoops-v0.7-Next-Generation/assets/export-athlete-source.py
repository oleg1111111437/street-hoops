#!/usr/bin/env python3
"""Recreate the two source GLBs with the audited, pinned Ara CLI.

No npm install is performed and no runtime project dependency is added.
The helper verifies the official npm tarball's pinned SHA512, extracts only
ordinary files/directories, checks the package identity, and invokes its
bundled CLI. That CLI pins and verifies its own 74 MB data archive by SHA256.
Use a work directory outside the tracked application source tree.
"""

import argparse
import base64
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import subprocess
import sys
import tarfile
import urllib.request

URL='https://registry.npmjs.org/ara3d/-/ara3d-0.28.0.tgz'
INTEGRITY='4BGh6pJYVp3Si2ieTQmZclFGAAIeBaln6ezZCXOdh3rsw8O9Dj5cqGUB6eKaISME5sP4Q2aOQ658rz3BTEBBrA=='
GIT_HEAD='fefb2e77be8b9d60e09229896247f347c3ece270'
DATA_SHA256='148b8dc2f63977d4f9264d190b672499e2fa9a75ba4dd8ffa1cc68de5fdcfe5d'
EXPECTED={
    'main':'ab23d4ddf6f358b728034551fbf58d62cf405bd20e0437e02cea676e8381b81f',
    'torso':'a56eaea6e8e8ee8d4db884425a6ca9979e41b92bb8b522b9bb14475b7aed5df0',
}


def main():
    root=Path(__file__).resolve().parent
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--params',type=Path,default=root/'athlete.params.json')
    parser.add_argument('--torso-params',type=Path,default=root/'athlete-torso.params.json')
    parser.add_argument('--work',type=Path,required=True)
    parser.add_argument('--archive',type=Path,help='Optional previously downloaded npm tgz, still SHA512-verified')
    parser.add_argument('--cache',type=Path,help='Optional existing Ara data cache')
    parser.add_argument('--node',default='node')
    parser.add_argument('--build',action='store_true',help='Also run normalization, fitting, texture budget and low LOD authoring')
    parser.add_argument('--blender',default='blender')
    args=parser.parse_args()
    work=args.work.resolve();work.mkdir(parents=True,exist_ok=True)
    archive=args.archive.resolve() if args.archive else work/'ara3d-0.28.0.tgz'
    if not archive.exists():
        if args.archive:raise FileNotFoundError(archive)
        request=urllib.request.Request(URL,headers={'User-Agent':'Street-Hoops-asset-authoring/1'})
        with urllib.request.urlopen(request,timeout=60) as response:
            data=response.read(12_000_001)
        if len(data)>12_000_000:raise ValueError('Unexpected CLI archive size')
        temporary=archive.with_suffix('.download');temporary.write_bytes(data);temporary.replace(archive)
    digest=base64.b64encode(hashlib.sha512(archive.read_bytes()).digest()).decode()
    if digest!=INTEGRITY:raise ValueError('Ara CLI tarball SHA512 does not match the pinned official package')
    toolchain=work/'toolchain';toolchain.mkdir(exist_ok=True)
    with tarfile.open(archive,'r:gz') as package:
        for member in package.getmembers():
            path=PurePosixPath(member.name)
            if path.is_absolute() or '..' in path.parts or not path.parts or path.parts[0]!='package':
                raise ValueError(f'Unexpected package path {member.name}')
            destination=toolchain.joinpath(*path.parts)
            if member.isdir():destination.mkdir(parents=True,exist_ok=True)
            elif member.isfile():
                destination.parent.mkdir(parents=True,exist_ok=True)
                with package.extractfile(member) as source:destination.write_bytes(source.read())
            else:raise ValueError(f'Unexpected non-regular package entry {member.name}')
    package_root=toolchain/'package'
    metadata=json.loads((package_root/'package.json').read_text())
    assert metadata['name']=='ara3d' and metadata['version']=='0.28.0'
    assert not metadata.get('scripts') and not metadata.get('dependencies')
    cli=package_root/'dist/cli.js'
    # Validate that this exact bundled CLI contains the audited fixed data hash.
    assert DATA_SHA256 in cli.read_text()
    environment=os.environ.copy()
    environment['ARA3D_CACHE']=str(args.cache.resolve() if args.cache else work/'cache')
    versions={'node':subprocess.check_output([args.node,'--version'],text=True).strip()}
    results={}
    for label,params,clips,filename in [
        ('main',args.params,'idle,walk,run,walk_back,strafe_left,strafe_right','Street_Hoops_Athlete.glb'),
        ('torso',args.torso_params,'idle','Street_Hoops_Torso_Reference.glb'),
    ]:
        destination=work/label;destination.mkdir(exist_ok=True)
        subprocess.run([args.node,str(cli),'export','--params',str(params.resolve()),
                        '--animations',clips,'--detail','medium','--formats','glb',
                        '--out',str(destination)],env=environment,check=True)
        output=destination/filename
        checksum=hashlib.sha256(output.read_bytes()).hexdigest()
        if checksum!=EXPECTED[label]:
            raise ValueError(f'{label} GLB differs from the verified source: {checksum}')
        results[label]={'file':str(output.relative_to(work)),'sha256':checksum,'bytes':output.stat().st_size}
    manifest={'generator':'ara3d','version':'0.28.0','gitHead':GIT_HEAD,
              'tarballUrl':URL,'tarballIntegrity':'sha512-'+INTEGRITY,
              'dataSha256':DATA_SHA256,'toolVersions':versions,'exports':results}
    (work/'source-export-audit.json').write_text(json.dumps(manifest,indent=2)+'\n')
    if args.build:
        def python(script,*arguments):
            subprocess.run([sys.executable,str(root/script),*(str(value) for value in arguments)],check=True)
        python('convert-athlete.py',work/'main/Street_Hoops_Athlete.glb',work/'normalized-main','--height','1.95')
        python('convert-athlete.py',work/'torso/Street_Hoops_Torso_Reference.glb',work/'normalized-torso','--height','1.95')
        python('correct-athlete-skinning.py',work/'normalized-main/Street-Hoops-Athlete-195cm.glb',work/'corrected.glb')
        python('restore-athlete-torso.py',work/'corrected.glb',work/'normalized-torso/Street-Hoops-Athlete-195cm.glb',work/'repaired.glb')
        python('fit-athlete-clothes.py',work/'repaired.glb',work/'fitted.glb','--hem-y','1.202','--tuck','0.012')
        python('convert-athlete.py',work/'fitted.glb',work/'final/high','--height','1.95')
        python('optimize-athlete-textures.py',work/'final/high/athlete-data.js',work/'final/athlete.js')
        subprocess.run([args.blender,'-b','-t','4','--python',str(root/'build-athlete-lod.py'),'--',
                        '--source',str(work/'fitted.glb'),'--runtime',str(work/'final/high/athlete-data.js'),
                        '--out',str(work/'final/low')],check=True)
        manifest['runtimeModules']={name:{'file':str(path.relative_to(work)),
            'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),'bytes':path.stat().st_size}
            for name,path in [('high',work/'final/athlete.js'),('low',work/'final/low/athlete-low.js')]}
        (work/'authoring-manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
    print(json.dumps(manifest,indent=2))


if __name__=='__main__':main()
