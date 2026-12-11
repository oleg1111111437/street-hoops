"""Measure actual frame counts and fixed simulation ticks at a 4K viewport.
Compare a separately supplied v0.3 HTML file with this version; both use Chromium's software fallback in the restricted environment.
"""
from pathlib import Path
import os,time,json
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
results=[]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-webgl'])
 for version,file in [('v0.3',Path(os.environ['BASELINE_HTML'])),('v0.4',root/'dist'/'offline'/'Street-Hoops-Offline.html')]:
  page=b.new_page(viewport={'width':3840,'height':2160},device_scale_factor=1);errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
  page.set_content(file.read_text(),wait_until='domcontentloaded');page.wait_for_function('window.streetHoops?.frames()>3',timeout=20000)
  if version=='v0.4':page.locator('[data-nav=play]').click()
  page.locator('#practiceBtn').click();page.wait_for_function('streetHoops.mode()==="practice"');page.wait_for_timeout(2500)
  t=time.monotonic();start=page.evaluate('({frames:streetHoops.frames(),tick:streetHoops.snapshot().tick})');page.wait_for_timeout(5000);end=page.evaluate('({frames:streetHoops.frames(),tick:streetHoops.snapshot().tick,graphics:streetHoops.graphics(),resolution:[document.querySelector("#court").width,document.querySelector("#court").height]})');elapsed=time.monotonic()-t;results.append({'version':version,'renderer':end['graphics'],'resolution':end['resolution'],'render_fps':round((end['frames']-start['frames'])/elapsed,2),'simulation_hz':round((end['tick']-start['tick'])/elapsed,2),'errors':errors});page.close()
 b.close()
print(json.dumps(results,indent=2))
