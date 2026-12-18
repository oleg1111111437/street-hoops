"""Hosted browser regression against a local server with an isolated memory database.

Run npm run build:web first. CHROMIUM_PATH and NODE_BINARY select installed runtimes;
BROWSER_OUTPUT_DIR optionally selects the directory for screenshots and results.
The actual CSP is retained. No production service or data is used.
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
OUTPUT = Path(os.getenv("BROWSER_OUTPUT_DIR", str(ROOT / "dist" / "browser-hosted")))
NODE = os.getenv("NODE_BINARY", "node")
NAVIGATION = ["HOME", "COURTS", "RANKED", "STORY", "TRAINING", "MY PLAYER", "STORE", "SETTINGS"]


def wait_until(page, expression, description, timeout=12000):
    """Poll a function through DevTools without Playwright's CSP-sensitive eval wait."""
    deadline = time.monotonic() + timeout / 1000
    while time.monotonic() < deadline:
        value = page.evaluate(expression)
        if value:
            return value
        page.wait_for_timeout(50)
    raise AssertionError(f"Timed out: {description}")


def assert_first_story_line(page):
    assert page.locator(".story-dialogue figcaption strong").inner_text() == "Maya Brooks"
    assert "I used to have to chase people off this court." in page.locator(
        ".story-dialogue blockquote"
    ).inner_text()
    assert page.locator("#storyPreviousLine").count() == 0
    assert page.locator("#enterStoryCourt").count() == 0


def choose_learn(page):
    page.locator("#storySkipScene").click()
    assert page.locator("[data-choice]").count() == 2
    assert page.locator(".story-scout h3").inner_text() == "Jay Flash Knox"
    assert "FIRST TO 11" in page.locator(".story-match-facts").inner_text()
    page.locator('[data-choice="learn"]').click()
    assert page.locator(".story-decision h3").inner_text() == "EARN EVERY STOP"
    assert "ALTERNATE AFTER A BASKET" in page.locator(".story-rule-confirmation").inner_text()
    assert page.evaluate("() => streetHoops.mode()") == "menu"


def assert_mobile_story_hud(page):
    frame = page.evaluate("() => streetHoops.frames()")
    page.set_viewport_size({"width": 390, "height": 844})
    wait_until(
        page,
        f"() => innerWidth === 390 && streetHoops.frames() > {frame}",
        "mobile story HUD layout",
    )
    boxes = page.evaluate(
        """() => {
            const box = selector => {
                const element = document.querySelector(selector);
                const rect = element.getBoundingClientRect();
                return {left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom,
                    width: rect.width, height: rect.height,
                    clipped: element.scrollHeight > element.clientHeight + 1};
            };
            return {coach: box('#careerHud'), score: box('.scoreboard'),
                health: box('.player-info'), exit: box('#exitBtn'), header: box('header')};
        }"""
    )
    coach = boxes["coach"]
    assert coach["width"] > 0 and coach["height"] > 0, boxes
    assert coach["left"] >= 8 and coach["right"] <= 382, boxes
    assert coach["bottom"] <= 844 and not coach["clipped"], boxes
    for label in ("score", "health", "exit", "header"):
        other = boxes[label]
        intersects = (
            coach["left"] < other["right"] and coach["right"] > other["left"]
            and coach["top"] < other["bottom"] and coach["bottom"] > other["top"]
        )
        assert not intersects, f"Story coach overlaps {label}: {boxes}"
    page.screenshot(path=OUTPUT / "Street-Hoops-Story-Match-Mobile.png")
    # Keep the shot meter in its established place. Advice yields while aiming
    # and during the brief authoritative release card, then comes back in full.
    page.keyboard.down("Space")
    try:
        wait_until(
            page,
            '() => streetHoops.snapshot().players[0].charge > .02 && !document.querySelector("#shotUI").hidden',
            "mobile shot charge and meter",
            timeout=8000,
        )
        assert page.locator("#shotUI").is_visible()
        assert not page.locator("#careerHud").is_visible()
        page.screenshot(path=OUTPUT / "Street-Hoops-Story-Shot-Mobile.png")
    finally:
        page.keyboard.up("Space")
    wait_until(
        page,
        '() => document.querySelector("#shotUI").hidden && !document.querySelector("#careerHud").hidden && getComputedStyle(document.querySelector("#careerHud")).visibility === "visible"',
        "coach advice restored after shot",
        timeout=8000,
    )
    assert page.locator("#careerHud").is_visible()
    boxes["shotMeterFocused"] = True
    boxes["coachRestored"] = True
    (OUTPUT / "story-mobile-layout.json").write_text(json.dumps(boxes, indent=2) + "\n")
    page.set_viewport_size({"width": 1440, "height": 900})


def run_browser(url, node_version):
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.getenv("CHROMIUM_PATH", "/usr/bin/chromium"),
            headless=True,
            args=["--no-sandbox", "--disable-webgl", "--disable-dev-shm-usage"],
        )
        try:
            page = browser.new_page(viewport={"width": 1440, "height": 900})
            page.set_default_timeout(12000)
            errors, story_writes = [], []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on(
                "request",
                lambda request: story_writes.append(request.post_data_json)
                if request.url == url + "/api/story/choice" and request.method == "POST"
                else None,
            )
            response = page.goto(url, wait_until="domcontentloaded", timeout=12000)
            assert response is not None and response.ok
            policy = response.headers.get("content-security-policy", "")
            assert policy and "unsafe-eval" not in policy
            wait_until(page, "() => window.streetHoops?.frames() > 2", "hosted renderer")
            assert page.evaluate("() => streetHoops.graphics()") == "software"
            assert page.locator("#nav button").count() == len(NAVIGATION)
            for label in NAVIGATION:
                assert page.locator("#nav").get_by_role("button", name=label, exact=True).count() == 1
            print(
                f"Environment: Node {node_version}, Chromium {browser.version}, "
                f"Canvas 2D, built web, memory database; output {OUTPUT}",
                flush=True,
            )

            # The opening is available before registration. A choice only opens its response.
            page.locator("[data-nav=story]").click()
            assert page.locator(".story-hub-head h2").inner_text() == "HOME COURT"
            assert page.locator("[data-chapter]").count() == 5
            assert page.locator("[data-chapter]:disabled").count() == 4
            assert page.get_by_role("progressbar").get_attribute("aria-valuenow") == "0"
            page.screenshot(path=OUTPUT / "Street-Hoops-Story-Guest.png")
            page.locator("#storyContinue").click()
            assert_first_story_line(page)
            first_line = page.locator(".story-dialogue blockquote").inner_text()
            page.locator("#storyNextLine").click()
            assert page.locator(".story-dialogue blockquote").inner_text() != first_line
            page.locator("#storyPreviousLine").click()
            assert_first_story_line(page)
            choose_learn(page)
            assert not story_writes
            assert "SIGN IN & PLAY" in page.locator("#enterStoryCourt").inner_text()
            page.locator("#enterStoryCourt").click()
            assert page.locator("#accountForm").is_visible()
            assert page.evaluate("() => streetHoops.profile()") is None
            assert not story_writes
            page.locator("#closeModal").click()
            page.locator("[data-nav=story]").click()
            page.locator('[data-chapter="0"]').click()
            assert_first_story_line(page)
            page.locator("#closeModal").click()

            # Preserve registration, real Ranked 2v2 search and practice while waiting.
            page.locator("[data-nav=online]").click()
            assert page.locator("#rankedTeam").is_visible()
            page.locator("#rankedTeam").click()
            page.locator("#showRegister").click()
            page.locator("#accountName").fill("browser_next")
            page.locator("#accountEmail").fill("browser_next@example.test")
            page.locator("#accountPassword").fill("test-pass-12345")
            page.locator("#register").click()
            wait_until(
                page,
                '() => document.querySelector("#searchFound")?.textContent.includes("1/4")',
                "Ranked 2v2 search after registration",
                timeout=20000,
            )
            page.locator("#queuePractice").click()
            wait_until(page, '() => streetHoops.mode() === "practice"', "queued practice")
            assert page.locator("#queueBanner").is_visible()
            page.locator("#cancelQueue").click()
            wait_until(page, '() => streetHoops.mode() === "menu"', "cancel Ranked search")
            page.screenshot(path=OUTPUT / "Street-Hoops-Online.png")
            page.locator("#closeModal").click()

            # Hold one real save request, close its view and open a fresh scene. Its eventual
            # success may update the profile, but must not launch or overwrite the new view.
            initial_profile = page.evaluate("() => streetHoops.profile()")
            page.locator("[data-nav=story]").click()
            assert "CONTINUE YOUR STORY" in page.locator("#storyContinue").inner_text()
            page.locator('[data-chapter="0"]').click()
            choose_learn(page)
            assert not story_writes
            held_requests = []

            def hold_choice(route):
                held_requests.append(route)

            page.route("**/api/story/choice", hold_choice)
            page.locator("#enterStoryCourt").click()
            deadline = time.monotonic() + 8
            while not held_requests and time.monotonic() < deadline:
                page.wait_for_timeout(50)
            assert len(held_requests) == 1, "One explicit confirmation must create one save request."
            assert page.locator("#enterStoryCourt").is_disabled()
            assert story_writes == [{"index": 0, "choice": "learn"}]
            page.locator("#closeModal").click()
            page.locator("[data-nav=story]").click()
            page.locator("#storyContinue").click()
            assert_first_story_line(page)
            held_requests[0].continue_()
            page.unroute("**/api/story/choice", hold_choice)
            wait_until(
                page,
                '() => streetHoops.profile()?.progress.choices[0] === "learn"',
                "delayed choice persisted by the real server",
            )
            frame = page.evaluate("() => streetHoops.frames()")
            wait_until(page, f"() => streetHoops.frames() > {frame + 2}", "settled delayed response")
            assert page.evaluate("() => streetHoops.mode()") == "menu"
            assert_first_story_line(page)

            # Start through the explicit confirmation, then return and start again.
            # Both sessions are created by the server; no state or result is injected.
            for attempt in range(2):
                choose_learn(page)
                assert len(story_writes) == attempt + 1
                page.locator("#enterStoryCourt").click()
                wait_until(page, '() => streetHoops.mode() === "online"', "authorized story match")
                wait_until(
                    page,
                    '() => !document.querySelector("#introSkip").hidden || streetHoops.snapshot().phase === "play"',
                    "match intro",
                )
                if page.locator("#introSkip").is_visible():
                    page.locator("#introSkip").click()
                wait_until(page, '() => streetHoops.snapshot().phase === "play"', "story play phase")
                state = page.evaluate("() => streetHoops.snapshot()")
                assert state["target"] == 11
                # The v3 snapshot omits makeItTakeIt; the server rules are covered by
                # story-experience.test.mjs. Here verify the real saved approach and UI.
                assert page.evaluate('() => streetHoops.profile().progress.choices[0]') == "learn"
                assert len(state["players"]) == 2
                assert "A LIGHT LEFT ON" in page.locator("#matchTitle").inner_text()
                assert page.locator("#careerHud").is_visible()
                if attempt == 0:
                    page.screenshot(path=OUTPUT / "Street-Hoops-Story-Match.png")
                    assert_mobile_story_hud(page)
                page.locator("#exitBtn").click()
                wait_until(page, '() => streetHoops.mode() === "menu"', "story return")
                page.locator("[data-nav=story]").click()
                assert page.get_by_role("progressbar").get_attribute("aria-valuenow") == "0"
                page.locator('[data-chapter="0"]').click()
                assert_first_story_line(page)

            assert len(story_writes) == 3
            final_profile = page.evaluate("() => streetHoops.profile()")
            assert final_profile["progress"]["cleared"] == initial_profile["progress"]["cleared"]
            assert final_profile["progress"]["xp"] == initial_profile["progress"]["xp"]
            assert final_profile["hc"] == initial_profile["hc"]
            page.locator("#closeModal").click()
            page.locator("[data-nav=player]").click()
            assert page.locator("[data-up]").count() == 22
            page.screenshot(path=OUTPUT / "Street-Hoops-Player.png")
            assert not errors, errors
            (OUTPUT / "hosted-results.json").write_text(
                json.dumps(
                    {
                        "status": "passed",
                        "node": node_version,
                        "chromium": browser.version,
                        "renderer": "Canvas 2D",
                        "checks": [
                            "eight navigation buttons",
                            "guest story first line, next, previous, skip, learn, sign-in guard",
                            "registration and Ranked 2v2 queue",
                            "practice while waiting and cancellation",
                            "choice saved only after explicit entry",
                            "delayed save cannot overwrite a new story view or launch a match",
                            "two real authorized story starts, intro skip and returns",
                            "mobile story coach clears scoreboard, health, header and menu control",
                            "mobile advice yields to the real shot meter and returns after release",
                            "abandoned matches do not grant story progress or rewards",
                            "22 player attributes",
                        ],
                        "diagnostics": page.evaluate("() => streetHoops.diagnostics()"),
                        "pageErrors": errors,
                    },
                    indent=2,
                )
                + "\n"
            )
            print(
                "PASS hosted: guest story, real account, Ranked 2v2 queue, queued practice, "
                "delayed choice response, explicit story start, intro skip, return and repeat, "
                "unchanged rewards on exit, player attributes.",
                flush=True,
            )
        finally:
            browser.close()


def main():
    assert (ROOT / "dist" / "web" / "index.html").is_file(), "Run npm run build:web first."
    OUTPUT.mkdir(parents=True, exist_ok=True)
    (OUTPUT / "hosted-results.json").unlink(missing_ok=True)
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]
    url = f"http://127.0.0.1:{port}"
    # Do not let inherited hosting credentials or production flags select a real database.
    environment = {
        key: value
        for key, value in os.environ.items()
        if not key.startswith(("TURSO_", "RENDER", "RESEND_", "MAIL_"))
        and key not in ("PUBLIC_ORIGIN", "PERSISTENT_DATA_DIR")
    }
    environment.update(
        {
            "HOST": "127.0.0.1",
            "PORT": str(port),
            "DB_PATH": ":memory:",
            "DATABASE_PROVIDER": "sqlite",
            "NODE_ENV": "test",
            "STREET_HOOPS_WEB_BUILD": "1",
        }
    )
    node_version = subprocess.check_output([NODE, "--version"], text=True).strip()
    with (OUTPUT / "hosted-server.log").open("w") as log:
        server = subprocess.Popen(
            [NODE, "server.mjs"], cwd=ROOT, env=environment, stdout=log, stderr=subprocess.STDOUT
        )
        try:
            for _ in range(80):
                if server.poll() is not None:
                    raise RuntimeError(f"Local server stopped. See {OUTPUT / 'hosted-server.log'}")
                try:
                    with urllib.request.urlopen(url + "/health", timeout=0.4) as response:
                        assert response.status == 200
                    break
                except OSError:
                    time.sleep(0.1)
            else:
                raise RuntimeError(f"Local server did not start. See {OUTPUT / 'hosted-server.log'}")
            run_browser(url, node_version)
        finally:
            server.terminate()
            try:
                server.wait(timeout=5)
            except subprocess.TimeoutExpired:
                server.kill()
                server.wait(timeout=5)


if __name__ == "__main__":
    main()
