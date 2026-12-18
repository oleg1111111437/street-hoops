"""Exercise the built offline HTML, including the guest story and a physical shot.

Build with npm run build:offline first. CHROMIUM_PATH selects the installed browser;
BROWSER_OUTPUT_DIR optionally selects the directory for screenshots and results.
"""

import json
import os
from pathlib import Path
import time

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = Path(os.getenv("BROWSER_OUTPUT_DIR", str(ROOT / "dist" / "browser-offline")))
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


def main():
    artifact = ROOT / "dist" / "offline" / "Street-Hoops-Offline.html"
    assert artifact.is_file(), "Run npm run build:offline before the browser check."
    OUTPUT.mkdir(parents=True, exist_ok=True)
    (OUTPUT / "offline-results.json").unlink(missing_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.getenv("CHROMIUM_PATH", "/usr/bin/chromium"),
            headless=True,
            args=["--no-sandbox", "--disable-webgl", "--disable-dev-shm-usage"],
        )
        try:
            page = browser.new_page(viewport={"width": 1440, "height": 900})
            page.set_default_timeout(12000)
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.goto(artifact.as_uri(), wait_until="domcontentloaded", timeout=12000)
            wait_until(page, "() => window.streetHoops?.frames() > 2", "offline renderer")
            assert page.evaluate("() => streetHoops.graphics()") == "software"
            assert page.locator("#nav button").count() == len(NAVIGATION)
            for label in NAVIGATION:
                assert page.locator("#nav").get_by_role("button", name=label, exact=True).count() == 1
            assert "PLAY RANKED 1V1" in page.locator("#homeOnline").inner_text()

            # Ranked still explains that a hosted server is required.
            page.locator("#homeOnline").click()
            assert "hosted website" in page.locator("#modalContent").inner_text()
            page.locator("#closeModal").click()

            # Guests can read the story, its scene, rival and both match approaches.
            page.locator("[data-nav=story]").click()
            assert page.locator(".story-hub-head h2").inner_text() == "HOME COURT"
            assert page.locator("[data-chapter]").count() == 5
            assert page.locator("[data-chapter]:disabled").count() == 4
            assert page.get_by_role("progressbar").get_attribute("aria-valuenow") == "0"
            page.locator("#storyContinue").click()
            assert_first_story_line(page)
            first_line = page.locator(".story-dialogue blockquote").inner_text()
            page.locator("#storyNextLine").click()
            assert page.locator(".story-dialogue blockquote").inner_text() != first_line
            page.locator("#storyPreviousLine").click()
            assert_first_story_line(page)
            page.locator("#storySkipScene").click()
            assert page.locator("[data-choice]").count() == 2
            assert page.locator(".story-scout h3").inner_text() == "Jay Flash Knox"
            assert "FIRST TO 11" in page.locator(".story-match-facts").inner_text()
            page.locator('[data-choice="learn"]').click()
            assert page.locator(".story-decision h3").inner_text() == "EARN EVERY STOP"
            assert "ALTERNATE AFTER A BASKET" in page.locator(".story-rule-confirmation").inner_text()
            assert page.evaluate("() => streetHoops.mode()") == "menu"
            assert "SIGN IN & PLAY" in page.locator("#enterStoryCourt").inner_text()
            page.screenshot(path=OUTPUT / "Street-Hoops-Offline-Story.png")

            # Starting the account-backed match is the explicit point of restriction.
            page.locator("#enterStoryCourt").click()
            assert "ONLINE PROFILE REQUIRED" in page.locator("#modalContent").inner_text()
            assert page.evaluate("() => streetHoops.mode()") == "menu"
            page.locator("#closeModal").click()
            page.locator("[data-nav=story]").click()
            page.locator('[data-chapter="0"]').click()
            assert_first_story_line(page)
            page.locator("#closeModal").click()

            # Keep the existing eight drills and physical practice-shot regression.
            page.locator("[data-nav=training]").click()
            assert page.locator("[data-drill]").count() == 8
            assert page.locator("[data-drill=passing]").is_visible()
            page.locator("#freePractice").click()
            wait_until(page, '() => streetHoops.mode() === "practice"', "free practice")
            page.keyboard.down("Space")
            try:
                wait_until(
                    page,
                    "() => streetHoops.snapshot().players[0].charge >= .64",
                    "shot charge",
                    timeout=8000,
                )
            finally:
                page.keyboard.up("Space")
            wait_until(
                page,
                "() => streetHoops.snapshot().score[0] > 0",
                "physical practice basket",
                timeout=8000,
            )
            page.locator("#exitBtn").click()
            wait_until(page, '() => streetHoops.mode() === "menu"', "practice return")
            assert page.locator("#homeOnline").is_visible()
            assert not errors, errors
            page.screenshot(path=OUTPUT / "Street-Hoops-Offline-Home.png")
            (OUTPUT / "offline-results.json").write_text(
                json.dumps(
                    {
                        "status": "passed",
                        "chromium": browser.version,
                        "renderer": "Canvas 2D",
                        "checks": [
                            "eight navigation buttons",
                            "offline ranked restriction",
                            "guest story scene, skip, learn, explicit entry restriction",
                            "closed story reopens at its first line",
                            "eight training options",
                            "physical practice basket and menu return",
                        ],
                        "diagnostics": page.evaluate("() => streetHoops.diagnostics()"),
                        "pageErrors": errors,
                    },
                    indent=2,
                )
                + "\n"
            )
            print(
                f"PASS standalone / Chromium {browser.version} / Canvas 2D: "
                "eight tabs, guest story, explicit account restriction, repeat, "
                f"eight drills, physical shot, menu return. Output: {OUTPUT}",
                flush=True,
            )
        finally:
            browser.close()


if __name__ == "__main__":
    main()
