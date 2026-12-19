"""Local developer preview QA; no requests to a live game or CrazyGames account.

The official script is replaced with a controlled v3 test double. This confirms
browser/UI and lifecycle wiring, not platform certification or real SDK auth.
"""
import functools
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import threading
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist/crazygames-preview"
OUT = Path(os.environ.get("BROWSER_OUTPUT_DIR", ROOT / "dist/browser-crazygames-preview"))
SDK = "https://sdk.crazygames.com/crazygames-sdk-v3.js"


def sdk_stub(device):
    return """
      window.cgEvents=[];
      window.CrazyGames={SDK:{
        init:async()=>window.cgEvents.push('init'),
        user:{systemInfo:{device:{type:'%s'}}},
        game:{settings:{muteAudio:true},
          gameplayStart:()=>window.cgEvents.push('start'),
          gameplayStop:()=>window.cgEvents.push('stop'),
          addSettingsChangeListener:()=>{},
          removeSettingsChangeListener:()=>{}}
      }};
    """ % device


def main():
    assert (DIST / "index.html").exists(), "Build the developer preview first"
    OUT.mkdir(parents=True, exist_ok=True)
    server = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(
        SimpleHTTPRequestHandler, directory=str(DIST)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}/"
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(
                executable_path=os.environ.get("CHROMIUM_PATH", "/usr/bin/chromium"),
                args=["--no-sandbox", "--disable-dev-shm-usage", "--use-gl=angle",
                      "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
                headless=True)
            print("Chromium", browser.version, flush=True)
            # SDK classification wins; unknown SDK device exercises normal-web fallback.
            windows = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36"
            android = "Mozilla/5.0 (Linux; Android 15; Pixel) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36"
            tablet = "Mozilla/5.0 (Linux; Android 15; Tablet) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36"
            ipad = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15"
            cases = [
                (907,510,"desktop",False,False,windows),
                (1216,684,"desktop",True,False,windows),
                (844,390,"mobile",True,True,android),
                (390,844,"mobile",True,True,android),
                (1024,768,"tablet",True,True,tablet),
                (390,844,"unknown",True,False,windows),
                (844,390,"unknown",True,True,android),
                (1024,768,"unknown",True,True,tablet),
                (820,1180,"unknown",True,True,ipad),
                (390,844,"desktop",True,False,android),
            ]
            if os.environ.get("PREVIEW_SMOKE") == "1":
                cases = cases[:1]
            for width, height, device, has_touch, visible, ua in cases:
                ctx = browser.new_context(viewport={"width":width,"height":height},
                    has_touch=has_touch, is_mobile=visible, user_agent=ua)
                page = ctx.new_page()
                if has_touch:
                    ctx.new_cdp_session(page).send("Emulation.setTouchEmulationEnabled",
                        {"enabled": True, "maxTouchPoints": 5})
                errors, unexpected = [], []
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.on("request", lambda r: unexpected.append(r.url)
                        if r.url.startswith(url + "api/") or r.url.endswith("/health") else None)
                ctx.route(SDK, lambda route: route.fulfill(
                    content_type="application/javascript", body=sdk_stub(device)))
                page.goto(url, wait_until="domcontentloaded")
                page.wait_for_function("window.streetHoops?.frames()>2 && cgEvents.includes('init')")
                assert page.evaluate("streetHoops.diagnostics().clientBuild.target") == "crazygames-preview"
                assert page.evaluate("streetHoops.diagnostics().clientBuild.pageAssets.match")
                assert not page.locator("#accountBtn").is_visible()
                assert page.locator("#homeOnline").is_visible()
                assert page.locator('[data-nav="story"]').is_visible()
                page.locator('[data-nav="story"]').click()
                assert page.locator("#storyContinue").is_visible()
                page.locator("#storyContinue").click()
                assert page.locator("#storyNextLine").is_visible()
                page.locator("#closeModal").click()
                page.locator('[data-nav="online"]').click()
                assert page.locator("#previewBack").is_visible()
                page.locator("#previewBack").click()
                page.screenshot(path=OUT / f"home-{device}-{width}x{height}.png")
                page.locator("#previewPractice").click()
                page.wait_for_function("streetHoops.mode()==='practice' && cgEvents.includes('start')")
                assert page.locator("#touchControls").is_visible() == visible, (device, ua,
                    page.evaluate("navigator.maxTouchPoints"))
                print(width,height,device,page.evaluate("streetHoops.graphics()"),flush=True)
                if visible:
                    shot = page.locator('[data-slot=primary]')
                    assert shot.inner_text()=="SHOOT / DUNK"
                    box = page.locator('[data-stick]').bounding_box()
                    assert box
                    x=box["x"]+box["width"]/2; y=box["y"]+box["height"]/2
                    cdp=ctx.new_cdp_session(page)
                    before=page.evaluate("streetHoops.snapshot().players[0].z")
                    cdp.send("Input.dispatchTouchEvent",{"type":"touchStart","touchPoints":[
                        {"x":x,"y":y-30,"id":1}]})
                    page.wait_for_function(f"streetHoops.snapshot().players[0].z < {before - .06}")
                    cdp.send("Input.dispatchTouchEvent",{"type":"touchEnd","touchPoints":[]})
                    page.wait_for_function("streetHoops.snapshot().players[0].prev.z===0")
                else:
                    before=page.evaluate("streetHoops.snapshot().players[0].z")
                    page.keyboard.down("w")
                    page.wait_for_function(f"streetHoops.snapshot().players[0].z < {before - .06}")
                    page.keyboard.up("w")
                page.screenshot(path=OUT / f"play-{device}-{width}x{height}.png")
                page.locator("#exitBtn").click()
                page.wait_for_function("streetHoops.mode()==='menu' && cgEvents.includes('stop')")
                assert not page.locator("#touchControls").is_visible()
                assert not unexpected, unexpected
                assert not errors, errors
                print(f"PASS {width}x{height} {device}, input and SDK lifecycle", flush=True)
                ctx.close()
            browser.close()
    finally:
        server.shutdown()


if __name__ == "__main__":
    main()
