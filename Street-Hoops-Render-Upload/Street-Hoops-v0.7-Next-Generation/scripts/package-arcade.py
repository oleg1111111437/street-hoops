"""Pack only tested static client files. Never copy a server or credentials."""
import json
import hashlib
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import sys
import re

root = Path(__file__).resolve().parents[1] / 'dist/arcade'
covers = Path(sys.argv[1])
for channel in ('local', 'gamepix', 'yandex', 'poki', 'playgama', 'gamesnacks'):
    source = root / channel
    files = {f.name: f.read_bytes() for f in source.iterdir() if f.is_file()}
    expected = {'index.html','game.js','style.css','model.js'}
    if channel == 'playgama':
        expected.add('playgama-bridge-config.json')
    if set(files) != expected or f'data-portal="{channel}"' not in files['index.html'].decode():
        raise ValueError(f'Unexpected package contents for {channel}')
    if channel == 'gamesnacks':
        listing = sorted(files)
        def image(name, path, width, height):
            files[name] = path.read_bytes()
            return {'src':name,'size':{'width':width,'height':height}}
        icon = image('icon.jpg',covers/'icon.jpg',512,512)
        cfg = {
            'name':'Street Hoops',
            'version':'0.7.0-'+hashlib.sha256(files['game.js']).hexdigest()[:10],
            'genres':['Sports','Arcade'],
            'description':'Play one-on-one street basketball, time your shots, practice crossovers and finish at the rim.',
            'developer':{'name':'Street Hoops','logo':[icon]},
            'marketingAssets':{
                'horizontalBanners':[image('banner.jpg',covers/'banner.jpg',1920,1080)],
                'verticalBanners':[image('portrait.jpg',root/'portrait.jpg',1080,1920)],
                'gameIcons':[icon],
                'screenshots':[image(f'cpu{i}.jpg',root/f'cpu{i}.jpg',1920,1080) for i in range(3)]
            },
            'files':listing,'entrypoint':'index.html','orientation':'ANY'
        }
        files['game.json']=json.dumps(cfg,indent=2).encode()
        if sum(len(files[f]) for f in listing)>=15*1024**2:
            raise ValueError('Initial payload too large')
    out = root/f'Street-Hoops-{channel}.zip'
    with ZipFile(out,'w',compression=ZIP_DEFLATED) as z:
        for name, data in sorted(files.items()):
            if not re.fullmatch('[a-z0-9._-]+',name) or len(data)>=10*1024**2:
                raise ValueError(name)
            z.writestr(name,data)
    with ZipFile(out) as z:
        if z.testzip() is not None:
            raise ValueError(out)
    print(hashlib.sha256(out.read_bytes()).hexdigest(), out.name)
