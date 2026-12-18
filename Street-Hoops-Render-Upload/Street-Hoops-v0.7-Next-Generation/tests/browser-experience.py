"""Local UI acceptance for HOME COURT. Requires Python Playwright and Chromium.

Uses the existing lifecycle fixture to deliver controlled wins/losses through
the real server, database and client. These result-path checks are deliberately
not reported as human playthroughs or as a test of opponent difficulty.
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
OUTPUT = Path(os.environ.get("BROWSER_OUTPUT_DIR", ROOT / "dist/browser-experience"))
OUTPUT.mkdir(parents=True, exist_ok=True)
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    PORT = sock.getsockname()[1]
URL = f"http://127.0.0.1:{PORT}"
env = {key: value for key, value in os.environ.items()
       if not key.startswith(("TURSO_", "RENDER_", "RESEND_"))}
env.update(HOST="127.0.0.1", PORT=str(PORT), DB_PATH=":memory:",
           DATABASE_PROVIDER="sqlite", NODE_ENV="development", RENDER="false",
           STREET_HOOPS_WEB_BUILD="0", PUBLIC_ORIGIN="")
bridge = """
import {fork} from 'node:child_process';
import {createInterface} from 'node:readline';
const child=fork('tests/fixtures/lifecycle-server.mjs',[],{execArgv:[],stdio:['ignore','inherit','inherit','ipc']});
createInterface({input:process.stdin}).on('line',line=>child.send(JSON.parse(line)));
child.on('message',message=>console.log(JSON.stringify({control:message})));
child.on('exit',code=>process.exit(code??0));
process.on('SIGTERM',()=>child.kill('SIGTERM'));
"""
log = (OUTPUT / "server.log").open("w")
server = subprocess.Popen(["node", "--input-type=module", "-e", bridge], cwd=ROOT,
                          env=env, stdin=subprocess.PIPE, stdout=log, stderr=log, text=True)
report = {"node": subprocess.check_output(["node", "--version"], text=True).strip(),
          "renderer": "Canvas 2D", "checks": [], "screens": [],
          "controlledOutcomes": True, "productionAccess": False}


def wait(page, expression, timeout=20):
    """Polling avoids Playwright string evaluation under the game's strict CSP."""
    until = time.monotonic() + timeout
    while time.monotonic() < until:
        if page.evaluate("() => (" + expression + ")"):
            return
        page.wait_for_timeout(60)
    raise AssertionError("Timed out: " + expression)


def screenshot(page, name):
    page.screenshot(path=str(OUTPUT / (name + ".png")))
    report["screens"].append(name + ".png")


def checked(description):
    report["checks"].append(description)
    print("PASS: " + description, flush=True)


def outcome(page, winner):
    assert server.stdin is not None
    server.stdin.write(json.dumps({"type": "finish", "winner": winner}) + "\n")
    server.stdin.flush()
    wait(page, "document.querySelector('.story-result') !== null")


def enter_match(page):
    page.locator("#enterStoryCourt").click()
    wait(page, "streetHoops.mode()==='online'")
    page.locator("#introSkip").click()
    wait(page, "streetHoops.snapshot().phase==='play'")


def no_horizontal_overflow(page):
    value = page.evaluate("""() => ({viewport:innerWidth,
      body:document.body.scrollWidth, document:document.documentElement.scrollWidth})""")
    assert max(value["body"], value["document"]) <= value["viewport"] + 1, value


try:
    for _ in range(100):
        try:
            with urllib.request.urlopen(URL + "/health", timeout=.3) as response:
                assert response.status == 200
            break
        except OSError:
            if server.poll() is not None:
                raise RuntimeError("Local fixture exited; see server.log")
            time.sleep(.1)
    else:
        raise RuntimeError("Local fixture did not start")

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get("CHROMIUM_PATH", "/usr/bin/chromium"),
            headless=True, args=["--disable-dev-shm-usage", "--disable-webgl"])
        report["chromium"] = browser.version
        page = browser.new_page(viewport={"width": 1366, "height": 768}, device_scale_factor=1)
        page.add_init_script("localStorage.setItem('sh-settings',JSON.stringify({quality:'high',adaptive:false,reducedMotion:true,volume:0}))")
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(URL, wait_until="domcontentloaded")
        wait(page, "window.streetHoops?.frames()>3")

        # Native Space activation must open the menu instead of charging a shot.
        page.locator("#homeCareer").focus()
        page.keyboard.press("Space")
        wait(page, "document.querySelector('#storyContinue') !== null")
        assert page.locator("#menu").get_attribute("inert") is not None
        page.keyboard.press("Tab")
        assert page.locator("#closeModal").evaluate("element=>element===document.activeElement")
        page.keyboard.press("Shift+Tab")
        assert page.evaluate("() => document.activeElement.matches('button[data-chapter=\"0\"]')")
        page.keyboard.press("Tab")
        assert page.locator("#closeModal").evaluate("element=>element===document.activeElement")
        page.keyboard.press("Escape")
        assert page.locator("#homeCareer").evaluate("element=>element===document.activeElement")
        assert page.locator("#menu").get_attribute("inert") is None
        checked("Space opens Story; Tab/Shift+Tab trapped; Escape restores opener")

        # A denied clipboard must keep the manually selectable report focused.
        page.evaluate("""() => Object.defineProperty(navigator,'clipboard',{
          configurable:true,value:{writeText:async()=>{throw new Error('Denied in local test')}}
        })""")
        page.locator("#settingsBtn").click()
        page.locator("#copyDiagnostics").click()
        wait(page, "document.querySelector('#reportText') !== null")
        selection = page.locator("#reportText").evaluate("""element=>({
          focused:element===document.activeElement,start:element.selectionStart,
          end:element.selectionEnd,length:element.value.length})""")
        assert selection["focused"] and selection["start"] == 0, selection
        assert selection["end"] == selection["length"] and selection["length"] > 200, selection
        page.keyboard.press("Escape")
        checked("Clipboard-denied fallback preserves textarea focus and full report selection")

        # The complete catalogue still selects the same value as the native form.
        page.locator("#homeCPU").click()
        cards = page.locator("[data-court]")
        assert cards.count() == 12
        court_ids = cards.evaluate_all("items=>items.map(item=>item.dataset.court)")
        for court_id in court_ids:
            page.locator('[data-court="' + court_id + '"]').click()
            assert page.locator("#map").input_value() == court_id
            assert page.locator('[data-court="' + court_id + '"]').get_attribute("aria-pressed") == "true"
            assert page.locator('[data-court][aria-pressed="true"]').count() == 1
        page.locator("#map").select_option("brooklyn")
        assert page.locator('[data-court="brooklyn"]').get_attribute("aria-pressed") == "true"
        page.locator("#practiceBtn").click()
        wait(page, "streetHoops.mode()==='practice'")
        before_z = page.evaluate("() => streetHoops.snapshot().players[0].z")
        page.keyboard.down("w")
        page.wait_for_timeout(500)
        page.keyboard.up("w")
        after_z = page.evaluate("() => streetHoops.snapshot().players[0].z")
        assert after_z < before_z - .1, (before_z, after_z)
        page.locator("#exitBtn").click()
        checked("All 12 courts select; native selector syncs; keyboard movement after menu works")

        page.locator("#homeCPU").click()
        page.locator("#labBtn").click()
        wait(page, "streetHoops.mode()==='lab'")
        page.locator("#labPanel .moves button").first.click()
        wait(page, "streetHoops.snapshot().players[0].action!=='idle'", 5)
        page.locator("#labReset").click()
        before_z = page.evaluate("() => streetHoops.snapshot().players[0].z")
        page.keyboard.down("w")
        page.wait_for_timeout(500)
        page.keyboard.up("w")
        after_z = page.evaluate("() => streetHoops.snapshot().players[0].z")
        assert after_z < before_z - .1, ("Move Lab reset lost keyboard input", before_z, after_z)
        page.locator("#exitBtn").click()
        checked("Move Lab button animates a skill; reset returns keyboard control to court")

        # Capture both top and scrolled actions on the smallest viewport.
        for width, height in ((1366, 768), (1920, 1080), (390, 844)):
            page.set_viewport_size({"width": width, "height": height})
            page.locator('[data-nav="home"]').click()
            no_horizontal_overflow(page)
            screenshot(page, f"home-{width}")
            if width > 700:
                rect = page.locator("#quickBtn").bounding_box()
                assert rect and rect["y"] + rect["height"] <= height, rect
            else:
                page.locator("#quickBtn").scroll_into_view_if_needed()
                screenshot(page, "home-mobile-actions")
            page.locator('[data-nav="play"]').click()
            assert page.locator(".menu-inner").evaluate("element=>element.scrollTop") == 0
            no_horizontal_overflow(page)
            screenshot(page, f"courts-{width}")
            if width == 390:
                page.locator('[data-court="coastal"]').focus()
                page.keyboard.press("Enter")
                assert page.locator("#map").input_value() == "coastal"
                page.locator("#practiceBtn").scroll_into_view_if_needed()
                screenshot(page, "courts-mobile-actions")
                page.locator('[data-nav="story"]').click()
                no_horizontal_overflow(page)
                bounds = page.evaluate("""() => {
                  const panel=document.querySelector('#modal .panel');
                  const panelBox=panel.getBoundingClientRect();
                  const feature=document.querySelector('.story-feature').getBoundingClientRect();
                  const art=document.querySelector('.story-court-art').getBoundingClientRect();
                  return {panelWidth:panel.clientWidth,panelScroll:panel.scrollWidth,
                    panelLeft:panelBox.left,panelRight:panelBox.right,viewport:innerWidth,
                    featureRight:feature.right,artRight:art.right};
                }""")
                assert bounds["panelScroll"] <= bounds["panelWidth"] + 1, bounds
                assert bounds["artRight"] <= bounds["featureRight"] + 1, bounds
                assert bounds["panelLeft"] >= 8 and bounds["panelRight"] <= bounds["viewport"] - 8, bounds
                screenshot(page, "story-hub-mobile")
                page.locator("#storyContinue").click()
                screenshot(page, "story-dialogue-mobile")
                page.locator("#storySkipScene").click()
                screenshot(page, "story-brief-mobile")
                page.locator("#closeModal").click()
        checked("1366x768, 1920x1080, 390x844 layouts; no horizontal page overflow; mobile gallery keyboard and story art bounds")

        # Sign in through the new Story handoff, preserving the selected approach.
        page.set_viewport_size({"width": 1366, "height": 900})
        page.locator('[data-nav="home"]').click()
        page.locator("#homeCareer").click()
        page.locator("#storyContinue").click()
        page.locator("#storySkipScene").click()
        page.locator('[data-choice="challenge"]').click()
        page.locator("#enterStoryCourt").click()
        page.locator("#showRegister").click()
        page.locator("#accountName").fill("experience_review")
        page.locator("#accountEmail").fill("experience_review@example.test")
        page.locator("#accountPassword").fill("local-test-pass-934")
        page.locator("#register").click()
        wait(page, "document.querySelector('#enterStoryCourt') !== null && streetHoops.profile() !== null")
        assert "SCORER KEEPS THE BALL" in page.locator(".story-rule-confirmation").inner_text()
        enter_match(page)
        # v3 snapshots intentionally omit this rule; inspect the saved choice.
        # Authoritative rule selection is covered in story-experience.test.mjs.
        assert page.evaluate("() => streetHoops.profile().progress.choices[0]") == "challenge"
        page.set_viewport_size({"width": 390, "height": 844})
        screenshot(page, "story-hud-mobile")
        page.set_viewport_size({"width": 1366, "height": 900})
        screenshot(page, "story-in-match")

        # A controlled defeat must not clear the chapter or show a next-chapter action.
        outcome(page, 1)
        assert page.locator(".story-result h2").inner_text() == "NOT THE LAST WORD."
        assert page.evaluate("() => streetHoops.profile().progress.cleared") == []
        assert "TRY THIS CHAPTER AGAIN" in page.locator("#soloNext").inner_text()
        screenshot(page, "story-defeat")
        checked("Guest story handoff survives registration; controlled defeat shows retry without clearing chapter")
        page.locator("#soloNext").click()
        assert page.locator('[data-choice="challenge"]').is_visible()

        # Complete each existing chapter through real settlement, inspecting the UI.
        for index in range(5):
            if index > 0:
                assert page.locator("#storySkipScene").is_visible()
                page.locator("#storySkipScene").click()
            approach = "challenge" if index == 0 else "learn"
            page.locator('[data-choice="' + approach + '"]').click()
            enter_match(page)
            outcome(page, 0)
            assert page.evaluate("() => streetHoops.profile().progress.cleared.length") == index + 1
            print(f"PASS: controlled chapter {index + 1} settlement and result UI", flush=True)
            if index == 0:
                screenshot(page, "story-victory")
            if index == 4:
                assert page.locator(".story-result h2").inner_text() == "HOME, AT LAST."
                screenshot(page, "story-finale")
            page.locator("#soloNext").click()
        assert page.locator('.story-route [data-status="complete"]').count() == 5
        page.locator(".story-journal summary").click()
        assert page.locator(".story-journal article").count() == 5
        screenshot(page, "story-journal")
        earned = page.evaluate("() => ({hc:streetHoops.profile().hc,xp:streetHoops.profile().progress.xp,choices:streetHoops.profile().progress.choices})")
        page.reload(wait_until="domcontentloaded")
        wait(page, "streetHoops.profile()?.progress.cleared.length===5")
        assert page.locator("#homeStoryMeta").inner_text() == "5 / 5 COMPLETE"
        assert page.locator("#homeStoryAction").inner_text() == "REVISIT YOUR STORY"
        page.locator("#homeCareer").click()
        page.locator('[data-chapter="0"]').click()
        page.locator("#storySkipScene").click()
        assert page.locator("[data-choice]").count() == 0
        page.locator("#replayStory").click()
        assert "SCORER KEEPS THE BALL" in page.locator(".story-rule-confirmation").inner_text()
        enter_match(page)
        assert page.evaluate("() => streetHoops.profile().progress.choices[0]") == "challenge"
        outcome(page, 0)
        assert page.locator(".story-result h2").inner_text() == "ONE MORE RUN."
        after_replay = page.evaluate("() => ({hc:streetHoops.profile().hc,xp:streetHoops.profile().progress.xp,choices:streetHoops.profile().progress.choices})")
        assert after_replay == earned, (earned, after_replay)
        screenshot(page, "story-replay")
        checked("Controlled defeat, wins in all five chapters, finale, journal, reload persistence, immutable replay with no extra rewards")
        assert not errors, errors
        report["errors"] = errors
        report["result"] = "PASS"
        browser.close()
        print(json.dumps(report, indent=2), flush=True)
finally:
    (OUTPUT / "results.json").write_text(json.dumps(report, indent=2) + "\n")
    server.terminate()
    try:
        server.wait(timeout=5)
    except subprocess.TimeoutExpired:
        server.kill()
        server.wait()
    log.close()
