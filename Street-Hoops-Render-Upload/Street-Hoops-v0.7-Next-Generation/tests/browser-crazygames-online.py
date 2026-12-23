"""Browser end-to-end using a local test signing key and SDK double, no live portal."""
from store_browser import check_store
import functools
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import socket
import subprocess
import threading
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SDK = "https://sdk.crazygames.com/crazygames-sdk-v3.js"


def port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def stub(token):
    return """
    window.CrazyGames={SDK:{
      init:async()=>{},ad:{requestAd(kind,e){e.adStarted();e.adFinished()}},
      game:{settings:{},gameplayStart(){},gameplayStop(){},
        addSettingsChangeListener(){},removeSettingsChangeListener(){},
        addJoinRoomListener(fn){window.testJoinRoom=fn;},
        removeJoinRoomListener(){window.testJoinRoom=null;},
        updateRoom(room){window.testRoom=room;},
        leftRoom(){window.testRoom=null;},
        inviteLink(params){return 'https://example.test/preview?room='+params.room;} },
      user:{systemInfo:{device:{type:'desktop'}},isUserAccountAvailable:true,
        getUser:async()=>%s,getUserToken:async()=>%s,
        showAuthPrompt:async()=>null,addAuthListener(){},removeAuthListener(){}}
    }};
    """ % ("({})" if token else "null", json.dumps(token))


def sdk_handler(token):
    def respond(route):
        route.fulfill(content_type="application/javascript",body=stub(token))
    return respond


def main():
    backend, frontend = port(), port()
    env = dict(os.environ, TEST_BACKEND_PORT=str(backend), TEST_CLIENT_PORT=str(frontend),
               CRAZYGAMES_BACKEND_ORIGIN=f"http://127.0.0.1:{backend}")
    enabled = os.environ.get('STREET_TEST_REWARDS') == '1'
    env.update(CRAZYGAMES_FULL_LAUNCH='1' if enabled else '0')
    subprocess.run(["npm", "run", "build:crazygames"], cwd=ROOT, env=env, check=True)
    server = subprocess.Popen(["node", "tests/fixtures/crazygames-local-server.mjs"],
                              cwd=ROOT, env=env, stdout=subprocess.PIPE, text=True)
    http = ThreadingHTTPServer(("127.0.0.1", frontend), functools.partial(
        SimpleHTTPRequestHandler, directory=str(ROOT / "dist/crazygames-online")))
    threading.Thread(target=http.serve_forever, daemon=True).start()
    try:
        tokens = json.loads(server.stdout.readline())["tokens"]
        with sync_playwright() as pw:
            browser = pw.chromium.launch(
                executable_path=os.environ.get("CHROMIUM_PATH", "/usr/bin/chromium"),
                args=["--no-sandbox", "--disable-dev-shm-usage", "--use-gl=angle",
                      "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
            pages, errors = [], []
            for token in [*tokens, None]:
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
                        page.wait_for_function("streetHoops.profile()?.name?.startsWith('cg.')", timeout=10000)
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
                page.locator("#homeOnline").click()
            for page in pages:
                page.wait_for_function("streetHoops.mode()==='online'", timeout=15000)
            # Player 2 leaves; the server records the result for player 1.
            pages[1].locator("#exitBtn").click()
            pages[0].wait_for_function("streetHoops.profile().history.length===1",timeout=15000)
            saved=pages[0].evaluate("streetHoops.profile()")
            pages[0].reload()
            pages[0].wait_for_function("streetHoops.profile()?.history.length===1")
            assert pages[0].evaluate("streetHoops.profile().name")==saved["name"]
            assert pages[0].evaluate("streetHoops.profile().history")==saved["history"]
            # Real UI opens a friendly lobby, friends SDK passes invite to the other page.
            pages[0].bring_to_front()
            check_store(pages[0],enabled)
            pages[0].locator('[data-nav="online"]').click()
            pages[0].locator('#friendOne').click()
            pages[0].wait_for_function("window.testRoom?.isJoinable===true")
            room=pages[0].evaluate("testRoom.inviteParams")
            pages[1].wait_for_function("typeof window.testJoinRoom==='function'")
            pages[1].evaluate("(room)=>window.testJoinRoom(room)",room)
            for page in pages:
                page.wait_for_function("streetHoops.mode()==='online'", timeout=15000)
            pages[1].locator('#exitBtn').click()
            pages[0].wait_for_function("streetHoops.snapshot().phase==='over'",timeout=15000)
            assert pages[0].evaluate("streetHoops.profile().history.length") == 1
            print("PASS friends SDK room update, invite join, match and no extra Ranked history")
            assert not errors, errors
            print("PASS real browser: guests CPU, two platform users Ranked, saved history reload, no page errors")
            browser.close()
    finally:
        http.shutdown()
        server.terminate()
        server.wait(timeout=10)


if __name__ == "__main__":
    main()
