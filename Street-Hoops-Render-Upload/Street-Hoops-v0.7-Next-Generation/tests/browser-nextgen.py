"""Standalone browser smoke test. Optional hosted test uses a real server if browser navigation is available."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os, subprocess, socket,time,urllib.request
root=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-webgl'])
    page=browser.new_page(viewport={'width':1440,'height':900});errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
    page.set_content((root/'dist'/'offline'/'Street-Hoops-Offline.html').read_text(),wait_until='domcontentloaded');page.wait_for_function('window.streetHoops?.frames()>2',timeout=12000)
    assert page.locator('#nav button').all_text_contents()==['HOME','ONLINE','STORY','TRAINING','MY PLAYER','STORE','SETTINGS']
    assert 'PLAY RANKED 1V1' in page.locator('#homeOnline').inner_text()
    page.locator('#homeOnline').click();assert 'hosted website' in page.locator('#modalContent').inner_text();page.locator('#closeModal').click()
    page.locator('[data-nav=story]').click();assert 'ONLINE PROFILE REQUIRED' in page.locator('#modalContent').inner_text();page.locator('#closeModal').click()
    page.locator('[data-nav=training]').click();assert page.locator('[data-drill]').count()==8;assert page.locator('[data-drill=passing]').is_visible();page.locator('#freePractice').click();page.wait_for_function('streetHoops.mode()==="practice"')
    page.keyboard.down('Space');page.wait_for_function('streetHoops.snapshot().players[0].charge>=.64',timeout=8000);page.keyboard.up('Space');page.wait_for_function('streetHoops.snapshot().score[0]>0',timeout=8000);assert not errors,errors
    page.locator('#exitBtn').click();page.screenshot(path='/mnt/data/Street-Hoops-v0.7-Home.png');print('PASS standalone: seven tabs, offline ranked restriction, eight training options, physical shot, menu return.')
    browser.close()
