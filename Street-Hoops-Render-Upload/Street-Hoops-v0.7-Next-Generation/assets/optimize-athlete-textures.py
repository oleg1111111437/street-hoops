#!/usr/bin/env python3
"""Make an optional runtime resource variant; preserve the high source GLB.

Pillow is an authoring dependency only. Skin stays at 2048px, textile and shoe
maps stay at 512px. Small face/eye/mouth maps are limited to sensible budgets.
The shader/material/texture order and six animations remain unchanged.
"""

import argparse
import base64
import gzip
import io
import json
from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('source', nargs='?', type=Path, default=root / 'runtime/athlete-data.js')
parser.add_argument('destination', nargs='?', type=Path, default=root / 'lod/athlete-optimized.js')
arguments = parser.parse_args()
path = arguments.source
text = path.read_text()
asset = json.loads(text[text.index('{'):text.rindex(';')])
limits = {
    'look_u70kam.png': 512,
    'eyes_blackbrown.png': 256,
    'teeth_teeth_base.png': 256,
    'tongue_tongue01.jpg': 128,
}
changes = []
for texture in asset['textures']:
    if texture['name'] not in limits:
        continue
    original = base64.b64decode(texture['data'])
    image = Image.open(io.BytesIO(original))
    original_size = image.size
    image = image.convert('RGBA' if 'A' in image.getbands() or 'transparency' in image.info else 'RGB')
    image.thumbnail((limits[texture['name']], limits[texture['name']]), Image.Resampling.LANCZOS)
    output = io.BytesIO()
    if texture['mimeType'] == 'image/jpeg':
        image.convert('RGB').save(output, format='JPEG', quality=92, optimize=True)
    else:
        image.save(output, format='PNG', optimize=True)
    optimized = output.getvalue()
    texture['data'] = base64.b64encode(optimized).decode()
    changes.append({'name': texture['name'], 'originalSize': original_size,
                    'runtimeSize': image.size, 'originalBytes': len(original),
                    'runtimeBytes': len(optimized)})
output = '// Generated resource variant; source high GLB remains unchanged.\nexport const athleteAsset = '
output += json.dumps(asset, separators=(',', ':')) + ';\n'
dest = arguments.destination
dest.parent.mkdir(parents=True, exist_ok=True)
dest.write_text(output)
report = {'originalBytes': path.stat().st_size, 'optimizedBytes': dest.stat().st_size,
          'originalGzipBytes': len(gzip.compress(path.read_bytes(), mtime=0)),
          'optimizedGzipBytes': len(gzip.compress(dest.read_bytes(), mtime=0)),
          'textureChanges': changes}
(dest.parent / 'texture-audit.json').write_text(json.dumps(report, indent=2) + '\n')
print(json.dumps(report, indent=2))
