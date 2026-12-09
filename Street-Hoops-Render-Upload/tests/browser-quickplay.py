"""Hosted-browser quickplay test: two real browser contexts and a live local server."""
from pathlib import Path
import subprocess,os,socket,time,urllib.request
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
with socket.socket() as s:
    s.bind(('127.0.0.1',0));port=s.getsockname()[1]
url=f'http://127.0.0.1:{port}'
server=subprocess.Popen(['node','server.mjs'],cwd=root,env={**os.environ,'HOST':'127.0.0.1','PORT':str(port),'DB_PATH':':memory:'},stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
try:
    for _ in range(50):
        try:
            with urllib.request.urlopen(url+'/health',timeout=.3) as r:assert r.status==200
            break
        except OSError:time.sleep(.1)
    else:raise RuntimeError('server did not start')
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-webgl'])
        a=browser.new_page(viewport={'width':1280,'height':800});b=browser.new_page(viewport={'width':1280,'height':800});errors=[]
        for page in [a,b]:
            page.on('pageerror',lambda e: errors.append(str(e)));page.goto(url,wait_until='domcontentloaded',timeout=8000);page.wait_for_function('window.streetHoops?.frames()>2',timeout=12000)
        a.locator('#homeOnline').click();a.wait_for_function('document.querySelector("#searchStatus")?.textContent==="Waiting for a real opponent"');assert a.locator('#searchClock').is_visible();assert a.evaluate('streetHoops.mode()')=='menu'
        a.locator('#cancelQuick').click();assert not a.locator('#modal').is_visible();a.locator('#homeOnline').click();a.wait_for_function('document.querySelector("#searchStatus")?.textContent==="Waiting for a real opponent"')
        if os.getenv('SCREENSHOT_DIR'):
            out=Path(os.environ['SCREENSHOT_DIR']);out.mkdir(parents=True,exist_ok=True);a.screenshot(path=str(out/'search.png'))
        b.locator('#homeOnline').click()
        for page in [a,b]:
            page.wait_for_function('streetHoops.mode()==="online"',timeout=15000);assert not page.locator('#modal').is_visible();assert page.locator('#matchTitle').inner_text()=='ONLINE 1V1 / FIRST TO 11';assert page.evaluate('streetHoops.snapshot().target')==11
        a.locator('#exitBtn').click();b.wait_for_function('streetHoops.mode()==="menu"');assert b.locator('#retryQuick').is_visible();assert not errors,errors
        browser.close();print('Hosted browser quickplay passed: wait, cancel, automatic match, exit and retry.')
finally:
    server.terminate();server.wait(timeout=5)
