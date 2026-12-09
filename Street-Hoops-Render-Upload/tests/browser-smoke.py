"""Optional browser smoke test; requires Python Playwright and a Chromium executable.
Runs exact offline HTML as local content. No networking required for this test.
"""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright
root = Path(__file__).resolve().parents[1]
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'), headless=True, args=['--no-sandbox','--enable-unsafe-swiftshader'])
    page=browser.new_page(viewport={'width':1280,'height':800})
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.set_content((root/'Street-Hoops-Offline.html').read_text(),wait_until='domcontentloaded')
    page.wait_for_function('window.streetHoops?.frames()>3',timeout=20000)
    page.locator('[data-nav=play]').click()
    for value in ['brooklyn','barcelona','venice','underground','penthouse','arena','winter','nyroof','university','rain','coastal','tokyo']:
        page.locator('#map').select_option(value)
        page.wait_for_timeout(100)
        assert page.locator('#map').input_value()==value
    if os.getenv('SCREENSHOT_DIR'):
        out=Path(os.environ['SCREENSHOT_DIR']);out.mkdir(parents=True,exist_ok=True)
        page.screenshot(path=str(out/'menu.png'))
    page.locator('#practiceBtn').click()
    page.wait_for_function('streetHoops.mode()==="practice"')
    page.keyboard.down('Space')
    page.wait_for_function('streetHoops.snapshot().players[0].charge>=.67',timeout=15000)
    page.keyboard.up('Space')
    page.wait_for_function('streetHoops.snapshot().score[0]>0',timeout=15000)
    assert page.evaluate('streetHoops.snapshot().score[0]')==3
    page.wait_for_function('streetHoops.snapshot().phase==="play"',timeout=10000)
    before=page.evaluate('streetHoops.snapshot().players[0].z')
    page.keyboard.down('w')
    page.wait_for_function(f'streetHoops.snapshot().players[0].z<{before-1}',timeout=10000)
    page.keyboard.up('w')
    if os.getenv('SCREENSHOT_DIR'):page.screenshot(path=str(out/'practice.png'))
    page.locator('#exitBtn').click()
    page.locator('#playAI').click()
    page.wait_for_function('streetHoops.mode()==="ai"')
    page.wait_for_function('streetHoops.snapshot().tick>15')
    assert not errors,errors
    if os.getenv('SCREENSHOT_DIR'):page.screenshot(path=str(out/'ai-match.png'))
    print('Browser smoke test passed: 12 courts, training, timed basket, movement, AI mode.')
    browser.close()
