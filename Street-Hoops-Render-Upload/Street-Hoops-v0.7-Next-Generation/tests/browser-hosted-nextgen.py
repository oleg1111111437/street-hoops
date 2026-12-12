"""Hosted smoke test; requires Chromium and normal loopback navigation."""
from pathlib import Path
import subprocess,os,socket,time,urllib.request
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
output_dir=Path(os.getenv('BROWSER_OUTPUT_DIR',str(root/'dist'/'browser-hosted')))
output_dir.mkdir(parents=True,exist_ok=True)
with socket.socket() as s:
    s.bind(('127.0.0.1',0));port=s.getsockname()[1]
url=f'http://127.0.0.1:{port}'
server=subprocess.Popen(['node','server.mjs'],cwd=root,env={**os.environ,'HOST':'127.0.0.1','PORT':str(port),'DB_PATH':':memory:'},stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
try:
    for _ in range(60):
        try:
            with urllib.request.urlopen(url+'/health',timeout=.4) as r:assert r.status==200
            break
        except OSError:time.sleep(.1)
    else:raise RuntimeError('server did not start')
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-webgl'])
        a=browser.new_page(viewport={'width':1440,'height':900});errors=[];a.on('pageerror',lambda e: errors.append(str(e)))
        a.goto(url,wait_until='domcontentloaded',timeout=8000);a.wait_for_function('() => window.streetHoops?.frames()>2',timeout=12000)
        assert a.evaluate('() => streetHoops.graphics()')=='software'
        print(f'Environment: Node {subprocess.check_output(["node","--version"],text=True).strip()}, Chromium {browser.version}, Canvas 2D; output {output_dir}',flush=True)
        a.locator('[data-nav=online]').click();assert a.locator('#rankedTeam').is_visible();a.locator('#rankedTeam').click();a.locator('#showRegister').click();a.locator('#accountName').fill('browser_next');a.locator('#accountEmail').fill('browser_next@example.test');a.locator('#accountPassword').fill('test-pass-12345');a.locator('#register').click();a.wait_for_function('() => document.querySelector("#searchFound")?.textContent.includes("1/4")',timeout=20000)
        a.locator('#queuePractice').click();a.wait_for_function('() => streetHoops.mode()==="practice"');assert a.locator('#queueBanner').is_visible();a.locator('#cancelQueue').click();a.wait_for_function('() => streetHoops.mode()==="menu"');a.screenshot(path=output_dir/'Street-Hoops-v0.7-Online.png');a.locator('#closeModal').click();a.locator('[data-nav=story]').click();a.screenshot(path=output_dir/'Street-Hoops-v0.7-Story.png');a.locator('[data-chapter="0"]').click();a.locator('[data-choice="learn"]').click();a.wait_for_function('() => streetHoops.mode()==="online"');a.locator('#introSkip').click();a.wait_for_function('() => streetHoops.snapshot().phase==="play"');a.locator('#exitBtn').click();a.locator('[data-nav=player]').click();assert a.locator('[data-up]').count()==22;a.screenshot(path=output_dir/'Street-Hoops-v0.7-Player.png');assert not errors,errors
        browser.close();print('PASS hosted browser: account, ranked 2v2 queue, practice while waiting, cancel, story start and skip, player attributes.')
finally:
    server.terminate();server.wait(timeout=5)
