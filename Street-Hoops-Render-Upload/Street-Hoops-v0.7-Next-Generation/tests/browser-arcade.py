"""Run after building the six arcade bundles. No real ads or user data."""
import os
import threading
import http.server as http
from functools import partial
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1] / "dist/arcade"
server = http.ThreadingHTTPServer(("127.0.0.1", 0), partial(http.SimpleHTTPRequestHandler, directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
mock = """
window.events=[]; window.handlers={};
const note=x=>()=>events.push(x),on=(key,fn)=>handlers[key]=fn;
window.GamePix={events:{on},lifecycle:{loading:note('loading'),loaded:note('loaded'),gameStart:note('start')}};
window.bridge={EVENT_NAME:{AUDIO_STATE_CHANGED:'audio',PAUSE_STATE_CHANGED:'toggle'},initialize:async()=>{},setGameLoadingProgress:()=>{},platform:{language:'es',on,off:()=>{},sendMessage:x=>events.push(x==='game_ready'?'loaded':'start')}};
window.GameSnacks={storage:{getItem:()=>null,setItem:()=>{},removeItem:()=>{}},game:{onPause:f=>on('pause',f),onResume:f=>on('resume',f),firstFrameReady:note('loaded'),ready:note('start')},audio:{isEnabled:()=>true,subscribe:()=>{}}};
window.PokiSDK={init:async()=>{},gameLoadingFinished:note('loaded'),gameplayStart:note('start'),gameplayStop:note('stop')};
window.YaGames={init:async()=>({on,off:()=>{},features:{LoadingAPI:{ready:note('loaded')},GameplayAPI:{start:note('start'),stop:note('stop')}}})}
"""
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    for channel in ['local','poki','gamepix','yandex','playgama','gamesnacks','blocked']:
        p=browser.new_page(viewport={'width':1920 if channel=='local' else 1280,'height':1080 if channel=='local' else 720})
        p.set_default_timeout(40000)
        failed=[]
        p.on('pageerror',lambda e:failed.append(str(e)))
        p.on('websocket',lambda ws:failed.append(ws.url))
        def route(r):
            u=r.request.url
            if u.endswith(('sdk.js','playgama-bridge.js')):
                if channel=='blocked': r.abort()
                else: r.fulfill(body=mock,content_type='application/javascript')
            elif not u.startswith('http://127.0.0.1:') or '/api/' in u or '/health' in u:
                failed.append(u)
                r.abort()
            else: r.continue_()
        if channel=='gamesnacks': p.add_init_script(mock)
        p.route('**/*',route)
        p.goto(f"http://127.0.0.1:{server.server_port}/{'poki' if channel=='blocked' else channel}/")
        p.wait_for_function('window.streetHoops?.frames()>1')
        assert not p.locator('#homeOnline').is_visible()
        assert not p.locator('#homeCareer').is_visible()
        p.locator('#homeQuickPlay').click()
        p.wait_for_function("streetHoops.mode()==='ai' && streetHoops.snapshot().phase==='play'")
        if channel=='local':
            for n,key in enumerate(['w','q','Space']):
                p.keyboard.down(key)
                p.wait_for_timeout(450)
                p.keyboard.up(key)
                p.screenshot(path=str(root/f'cpu{n}.jpg'),quality=92)
        elif channel!='blocked':
            p.wait_for_function("events.includes('start')")
            assert p.evaluate("events.indexOf('loaded')>=0 && events.indexOf('start')>events.indexOf('loaded')")
            if channel=='playgama':
                p.evaluate("handlers.toggle(true)")
                assert p.evaluate("document.body.classList.contains('arcade-paused')")
                p.evaluate("handlers.toggle(false)")
            if channel in ('yandex','gamepix','gamesnacks'):
                prefix='game_api_' if channel=='yandex' else ''
                p.evaluate(f"handlers['{prefix}pause']()")
                t=p.evaluate('streetHoops.snapshot().time')
                p.wait_for_timeout(350)
                assert p.evaluate('streetHoops.snapshot().time')==t
                p.evaluate(f"handlers['{prefix}resume']()")
                p.wait_for_function("t=>streetHoops.snapshot().time>t",arg=t)
        p.locator('#exitBtn').click()
        p.locator('#previewPractice').click()
        p.wait_for_function("streetHoops.mode()==='practice'")
        assert not failed,failed
        print('PASS',channel,p.evaluate('streetHoops.graphics()'))
        if channel=='local':
            p.set_viewport_size({'width':1080,'height':1920})
            p.locator('#exitBtn').click()
            p.screenshot(path=str(root/'portrait.jpg'),quality=94)
        p.close()
    browser.close()
server.shutdown()
