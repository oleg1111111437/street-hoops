"""Browser end-to-end using a local test signing key and SDK double, no live portal."""
from store_browser import check_store
import functools
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import socket
import sys
import subprocess
import threading
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
team = sys.argv[2:] == ["team"]
provider = sys.argv[1]
assert provider in ('gamepix', 'poki','gamepush','playgama')
SDK = 'https://bridge.playgama.com/v2/stable/playgama-bridge.js' if provider=='playgama' else 'https://gamepush.com/sdk/game-score.js*' if provider=='gamepush' else 'https://integration.gamepix.com/sdk/v3/gamepix.sdk.js' if provider=='gamepix' else 'https://game-cdn.poki.com/scripts/v2/poki-sdk.js'
prefix = 'pg.' if provider=='playgama' else 'gs.' if provider=='gamepush' else 'gp.' if provider=='gamepix' else 'pk.'
def port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def stub(token):
    return """
    const token=%s;
    window.bridge={EVENT_NAME:{REWARDED_STATE_CHANGED:'reward',AUDIO_STATE_CHANGED:'audio',PAUSE_STATE_CHANGED:'pause'},
      advertisement:{isRewardedSupported:true,on(k,fn){this.callback=fn},off(){this.callback=null},
      showRewarded(){for(const state of ['opened','rewarded','closed'])this.callback?.(state)}},
      initialize:async()=>{},setGameLoadingProgress(){},platform:{on(){},off(){},sendMessage(){}},
      storage:{get:async keys=>{if(!token)throw Error('Storage unavailable');return keys.map(k=>sessionStorage.getItem(k))},
      set:async(keys,vals)=>keys.forEach((k,i)=>sessionStorage.setItem(k,vals[i]))},
      leaderboards:{type:'in_game',setScore:async(k,v)=>sessionStorage.setItem('test_'+k,String(v))}};

    setTimeout(()=>window.onGPInit?.({ads:{isRewardedAvailable:true,showRewardedVideo:async()=>true},player:{id:123,isLoggedIn:!!token,authToken:token,ready:Promise.resolve(),on(){},off(){}}}),300);
    window.GamePix={
       user:{getUser:async()=>({success:!!token,token})},
       lifecycle:{loading(){},loaded:async()=>{},gameStart(){}},
       events:{on(){},off(){}},
       multiplayer:{addJoinRoomListener(fn){window.testJoinRoom=fn;},removeJoinRoomListener(){},
       updateRoom(room){window.testRoom=room;},leftRoom(){window.testRoom=null;},
       inviteLink(params){return 'https://example.test/preview?room='+params.room;}}
    };
    window.PokiSDK={init:async()=>{},gameLoadingFinished(){},gameplayStart(){},gameplayStop(){},getToken:async()=>token};
    """ % json.dumps(token)


def sdk_handler(token):
    def respond(route):
        route.fulfill(content_type="application/javascript",body=stub(token))
    return respond


def main():
    backend, frontend = port(), port()
    env = dict(os.environ, TEST_BACKEND_PORT=str(backend), TEST_CLIENT_PORT=str(frontend),
               TEST_PROVIDER=provider, GAMEPUSH_PROJECT_ID='123', GAMEPUSH_PUBLIC_TOKEN='test-only', PORTAL_BACKEND_ORIGIN=f"http://127.0.0.1:{backend}")
    rewards = os.environ.get('STREET_TEST_REWARDS') == '1'
    if rewards:
        env.update(PORTAL_ADS=provider)
    subprocess.run(["node","build-offline.mjs","portal-online",provider], cwd=ROOT, env=env, check=True)
    server = subprocess.Popen(["node", "tests/fixtures/partners-local-server.mjs"],
                              cwd=ROOT, env=env, stdout=subprocess.PIPE, text=True)
    http = ThreadingHTTPServer(("127.0.0.1", frontend), functools.partial(
        SimpleHTTPRequestHandler, directory=str(ROOT / "dist/portal-online" / provider)))
    threading.Thread(target=http.serve_forever, daemon=True).start()
    try:
        tokens = json.loads(server.stdout.readline())["tokens"]
        with sync_playwright() as pw:
            browser = pw.chromium.launch(
                executable_path=os.environ.get("CHROMIUM_PATH", "/usr/bin/chromium"),
                args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-webgl"])
            pages, errors = [], []
            for token in [*tokens[:4 if team else 2], None]:
                context = browser.new_context(viewport={"width":1216, "height":684})
                context.route(SDK, sdk_handler(token))
                page = context.new_page()
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.on("response", lambda r: print("API", r.status, r.url, flush=True) if "/api/" in r.url else None)
                page.on("requestfailed", lambda r: print("request failed",r.url,r.failure,flush=True))
                page.goto(f"http://127.0.0.1:{frontend}/")
                page.wait_for_function("window.streetHoops?.frames()>2")
                if token:
                    try:
                        page.wait_for_function("window.streetHoops?.profile()?.name?.startsWith('%s')" % prefix, timeout=10000)
                    except Exception:
                        print("DIAG", page.evaluate("({target:streetHoops.diagnostics().clientBuild.target, toast:document.querySelector('#toast')?.textContent, sdk:!!window.CrazyGames, profile:!!streetHoops.profile()})"),errors,flush=True)
                        raise
                    assert not page.locator("#touchControls").is_visible()
                    pages.append(page)
                else:
                    page.locator("#homeQuickPlay").click()
                    page.wait_for_function("streetHoops.mode()==='ai'")
                    assert page.evaluate("streetHoops.profile()") is None
                    context.close()
            for page in pages:
                page.locator("#homeOnlineTeam" if team else "#homeOnline").click()
            for page in pages:
                page.wait_for_function("streetHoops.mode()==='online'", timeout=40000)
            # Player 2 leaves; the server records the result for player 1.
            pages[1].locator("#exitBtn").click()
            if provider=='playgama':
                board='ranked_team' if team else 'ranked_solo'
                pages[0].wait_for_function("key=>sessionStorage.getItem('test_'+key)!==null",arg=board,timeout=20000)
                assert pages[0].evaluate("key=>Number(sessionStorage.getItem('test_'+key))",board)==pages[0].evaluate("streetHoops.profile()"+(".team" if team else "")+".rp")
            if team:
                pages[0].wait_for_function("streetHoops.profile().team.history.length===1",timeout=40000)
                pages[0].reload()
                pages[0].wait_for_function("window.streetHoops?.profile()?.team.history.length===1")
                assert not errors,errors
                print("PASS", provider, "Ranked 2v2 and team history reload")
                browser.close()
                return
            pages[0].wait_for_function("streetHoops.profile().history.length===1",timeout=40000)
            saved=pages[0].evaluate("streetHoops.profile()")
            pages[0].reload()
            pages[0].wait_for_function("window.streetHoops?.profile()?.history.length===1")
            assert pages[0].evaluate("streetHoops.profile().name")==saved["name"]
            assert pages[0].evaluate("streetHoops.profile().history")==saved["history"]
            page=pages[0]
            page.bring_to_front()
            if rewards:
                check_store(page)
            for item in ['#homeCareer','#storyContinue','#storySkipScene','[data-choice="challenge"]','#enterStoryCourt']:
                page.locator(item).click(timeout=6000)
            page.wait_for_function("streetHoops.mode()==='online' && streetHoops.profile().progress.choices[0]==='challenge'",timeout=40000)
            page.locator('#exitBtn').click()
            page.reload()
            page.wait_for_function("window.streetHoops?.profile()?.progress.choices[0]==='challenge'")
            assert not errors,errors
            print('PASS',provider,'guest CPU, authenticated Ranked 1v1, match history reload and Story chapter start + choice reload')
            browser.close()
    finally:
        http.shutdown()
        server.terminate()
        server.wait(timeout=10)


if __name__ == "__main__":
    main()
