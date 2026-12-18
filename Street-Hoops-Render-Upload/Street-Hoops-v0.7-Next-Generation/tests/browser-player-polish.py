"""Exercise the built client: short input, rebinds, release feedback and focus.

Uses a loopback server and an in-memory database. Same-task synthetic key pairs
reproduce the sub-poll input edge; normal holds and shots use browser key input.
This verifies Canvas fallback behavior, not a physical GPU or OS keyboard.
"""
import json
import os
from pathlib import Path
import socket
import subprocess
import time
import urllib.request

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = Path(os.environ.get("BROWSER_OUTPUT_DIR", ROOT / "dist/browser-player-polish"))


def wait(page, expression, timeout=12):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        value = page.evaluate("() => (" + expression + ")")
        if value:
            return value
        page.wait_for_timeout(40)
    raise AssertionError("Timed out: " + expression)


def key_pair(page, code, key):
    page.evaluate("""({code,key}) => {
      for (const type of ['keydown','keyup'])
        window.dispatchEvent(new KeyboardEvent(type,{code,key,bubbles:true}));
    }""", {"code": code, "key": key})


def practice(page):
    page.locator("#homeCPU").click()
    page.locator("#practiceBtn").click()
    wait(page, "streetHoops.mode()==='practice' && streetHoops.snapshot().phase==='play'")


def main():
    assert (ROOT / "dist/web/index.html").exists(), "Build the web client first."
    OUTPUT.mkdir(parents=True, exist_ok=True)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    url = f"http://127.0.0.1:{port}"
    env = {k: v for k, v in os.environ.items()
           if not k.startswith(("TURSO_", "RENDER_", "RESEND_"))}
    env.update(HOST="127.0.0.1", PORT=str(port), DB_PATH=":memory:",
               DATABASE_PROVIDER="sqlite", NODE_ENV="development", RENDER="false",
               STREET_HOOPS_WEB_BUILD="1", PUBLIC_ORIGIN="")
    report = {"checks": [], "productionAccess": False, "renderer": "Canvas 2D",
              "node": subprocess.check_output(["node", "--version"], text=True).strip()}

    def checked(message):
        report["checks"].append(message)
        print("PASS: " + message, flush=True)

    with (OUTPUT / "server.log").open("w") as log:
        server = subprocess.Popen(["node", "server.mjs"], cwd=ROOT, env=env,
                                  stdout=log, stderr=log)
        try:
            for _ in range(100):
                try:
                    with urllib.request.urlopen(url + "/health", timeout=.3) as response:
                        assert response.status == 200
                    break
                except OSError:
                    if server.poll() is not None:
                        raise RuntimeError("Local test server exited; see server.log")
                    time.sleep(.1)
            else:
                raise RuntimeError("Local test server did not start")
            with sync_playwright() as pw:
                browser = pw.chromium.launch(
                    executable_path=os.environ.get("CHROMIUM_PATH", "/usr/bin/chromium"),
                    headless=True, args=["--disable-dev-shm-usage", "--disable-webgl"])
                try:
                    report["chromium"] = browser.version
                    page = browser.new_page(viewport={"width": 1366, "height": 768})
                    errors = []
                    page.on("pageerror", lambda e: errors.append(str(e)))
                    page.goto(url, wait_until="domcontentloaded")
                    wait(page, "window.streetHoops?.frames()>2")
                    assert page.evaluate("() => streetHoops.diagnostics().resolutionPolicy") == "fixed"
                    assert page.evaluate("() => streetHoops.diagnostics().clientBuild.target") == "web"
                    assert page.evaluate("() => streetHoops.diagnostics().clientBuild.pageAssets.match")
                    practice(page)

                    # The complete down/up pair happens before another game poll.
                    key_pair(page, "KeyQ", "q")
                    wait(page, "streetHoops.snapshot().players[0].action==='cross'")
                    wait(page, "streetHoops.snapshot().players[0].action==='idle'")
                    page.wait_for_timeout(250)
                    assert page.evaluate("() => streetHoops.snapshot().players[0].action") == "idle"
                    checked("Same-task Q down/up reaches a single crossover without replay")

                    # The action must not survive a modal transition.
                    page.evaluate("""() => {
                      window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyQ',key:'q'}));
                      document.querySelector('#settingsBtn').click();
                      window.dispatchEvent(new KeyboardEvent('keyup',{code:'KeyQ',key:'q'}));
                    }""")
                    page.keyboard.press("Escape")
                    page.wait_for_timeout(300)
                    assert page.evaluate("() => streetHoops.snapshot().players[0].action") == "idle"
                    checked("Opening a dialog discards an unsampled action")

                    page.keyboard.down("w")
                    wait(page, "streetHoops.snapshot().players[0].prev.z===-1")
                    page.evaluate("() => window.dispatchEvent(new Event('blur'))")
                    wait(page, "streetHoops.snapshot().players[0].prev.z===0")
                    page.keyboard.up("w")
                    page.locator("#court").focus()
                    checked("Focus loss clears held movement")

                    page.locator("#settingsBtn").click()
                    page.locator("#rebind").click()
                    for action, key in [("shoot", "p"), ("boost", "u")]:
                        page.locator(f'[data-key="{action}"]').click()
                        page.keyboard.press(key)
                    page.locator("#bindingBack").click()
                    assert "Hold P" in page.locator("#gameplayControls").inner_text()
                    page.keyboard.press("Escape")
                    wait(page, "document.querySelector('#actionHelp').textContent.includes('P')")
                    assert "SPACE" not in page.locator("#actionHelp").inner_text()
                    checked("Actual rebound shot key appears in Settings and contextual HUD")

                    before = page.evaluate("() => streetHoops.snapshot().players[0].stats.shots")
                    page.keyboard.down("p")
                    try:
                        wait(page, "streetHoops.snapshot().players[0].charge>=.45")
                        meter = page.evaluate("""() => {
                          const p=streetHoops.snapshot().players[0];
                          return {charge:p.charge,percent:parseFloat(document.querySelector('#meterPercent').textContent),
                            width:parseFloat(document.querySelector('#meterFill').style.width),
                            phase:document.querySelector('#shotUI').dataset.phase};
                        }""")
                        assert meter["phase"] == "charge", meter
                        assert abs(meter["percent"] - meter["width"]) <= .51, meter
                        assert 0 <= meter["percent"] <= 100, meter
                        page.screenshot(path=OUTPUT / "Shot-Charging.png")
                    finally:
                        page.keyboard.up("p")
                    wait(page, "document.querySelector('#shotUI').dataset.phase==='release'")
                    shot = page.evaluate("""() => ({feedback:streetHoops.snapshot().feedback,
                      title:document.querySelector('#meterTitle').textContent,
                      hint:document.querySelector('#meterHint').textContent,
                      shots:streetHoops.snapshot().players[0].stats.shots})""")
                    assert shot["feedback"]["player"] == 0, shot
                    assert shot["title"] == shot["feedback"]["label"], shot
                    assert "YOUR RELEASE" in shot["hint"], shot
                    assert shot["shots"] == before + 1, shot
                    page.screenshot(path=OUTPUT / "Shot-Release.png")
                    wait(page, "document.querySelector('#shotUI').hidden")
                    checked("Real P hold/release uses one 0–100 scale and shows authoritative personal feedback")

                    page.locator("#exitBtn").click()
                    page.locator("#homeCPU").click()
                    page.locator("#labBtn").click()
                    wait(page, "streetHoops.mode()==='lab'")
                    key_pair(page, "KeyP", "p")
                    wait(page, "document.querySelector('#shotUI').dataset.phase==='release'")
                    page.locator("#labReset").click()
                    assert page.locator("#shotUI").is_hidden()
                    page.wait_for_timeout(200)
                    reset = page.evaluate("() => streetHoops.snapshot().players[0]")
                    assert reset["stats"]["shots"] == 0 and not reset["charging"], reset
                    checked("Move Lab reset clears release feedback and queued input immediately")
                    page.locator("#exitBtn").click()
                    practice(page)
                    assert page.locator("#shotUI").is_hidden()
                    page.set_viewport_size({"width": 390, "height": 844})
                    page.keyboard.down("p")
                    try:
                        wait(page, "streetHoops.snapshot().players[0].charge>.1")
                        boxes = page.evaluate("""() => {
                          const box=s=>{const r=document.querySelector(s).getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom}};
                          return {meter:box('#shotUI'),score:box('.scoreboard'),health:box('.player-info'),exit:box('#exitBtn'),width:innerWidth,height:innerHeight,scroll:document.documentElement.scrollWidth};
                        }""")
                        meter = boxes["meter"]
                        assert meter["left"] >= 0 and meter["right"] <= boxes["width"], boxes
                        assert meter["top"] >= 0 and meter["bottom"] <= boxes["height"], boxes
                        for label in ("score", "health", "exit"):
                            other = boxes[label]
                            assert not (meter["left"] < other["right"] and meter["right"] > other["left"]
                                        and meter["top"] < other["bottom"] and meter["bottom"] > other["top"]), boxes
                        assert boxes["scroll"] <= boxes["width"] + 1, boxes
                        page.screenshot(path=OUTPUT / "Shot-Mobile.png")
                    finally:
                        page.keyboard.up("p")
                    checked("New match clears old feedback; mobile shot card clears score, health and exit")
                    assert not errors, errors
                    report.update(result="PASS", pageErrors=errors, meter=meter, release=shot,
                                  diagnostics=page.evaluate("() => streetHoops.diagnostics()"))
                    (OUTPUT / "results.json").write_text(json.dumps(report, indent=2) + "\n")
                finally:
                    browser.close()
        finally:
            server.terminate()
            try:
                server.wait(timeout=5)
            except subprocess.TimeoutExpired:
                server.kill()
                server.wait(timeout=5)


if __name__ == "__main__":
    main()
