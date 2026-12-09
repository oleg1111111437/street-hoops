"""Browser integration. Uses exact offline build in Chromium set_content because local navigation may be restricted."""
from pathlib import Path
import os, json, time, base64, subprocess
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--enable-unsafe-swiftshader'])
 page=b.new_page(viewport={'width':1366,'height':900});errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
 page.set_content((root/'Street-Hoops-Offline.html').read_text(),wait_until='domcontentloaded');page.wait_for_function('window.streetHoops?.frames()>3',timeout=20000)
 page.locator('#homeCareer').click();page.locator('[data-create="0"]').click();page.locator('[name="name"]').fill('Jordan Hale');page.locator('[name="nickname"]').fill('JH');page.locator('[name="nationality"]').fill('Spain');page.locator('#careerForm button[type=submit]').click()
 page.wait_for_function('streetHoops.career()?.profile.name==="Jordan Hale"');assert page.evaluate('streetHoops.career().attributes.speed')==60
 out=Path(os.environ.get('SCREENSHOT_DIR','/tmp/v03-shot'));out.mkdir(parents=True,exist_ok=True)
 page.screenshot(path=str(out/'career.png'))
 page.locator('.career-tabs [data-tab="coach"]').click();page.locator('[data-talk="training"]').click();assert page.evaluate('streetHoops.career().commitment')=='training'
 page.locator('.career-tabs [data-tab="training"]').click();page.locator('[data-drill="three"]').click();page.wait_for_function('streetHoops.mode()==="career-drill"');assert page.evaluate('streetHoops.snapshot().players[0].career.speed')<1
 for n in range(5):
  page.wait_for_function('streetHoops.snapshot().phase==="play" && streetHoops.snapshot().ball.owner===0',timeout=30000)
  page.keyboard.down('Space');page.wait_for_function('streetHoops.snapshot().players[0].charge>=.67',timeout=30000);page.keyboard.up('Space');page.wait_for_function(f'streetHoops.snapshot().players[0].stats.shots>={n+1}',timeout=10000)
 page.wait_for_function('streetHoops.drill()?.done===true',timeout=30000);page.wait_for_selector('#careerContinue',timeout=10000)
 print('Drill result',page.evaluate('streetHoops.drill()'),flush=True);assert page.evaluate('streetHoops.drill().passed');assert page.evaluate('streetHoops.career().drillWins')==1;assert page.evaluate('streetHoops.career().trust')==58
 page.screenshot(path=str(out/'drill-result.png'));page.locator('#careerContinue').click();page.locator('.career-tabs [data-tab="attributes"]').click();page.locator('[data-attr="speed"][data-count="5"]').click();assert page.evaluate('streetHoops.career().attributes.speed')==65
 page.locator('.career-tabs [data-tab="home"]').click();page.locator('#careerHub').click();page.wait_for_function('streetHoops.mode()==="neighborhood"');page.wait_for_timeout(800);page.screenshot(path=str(out/'neighborhood.png'))
 # Walk to the pro shop marker. The real movement loop must reach the interaction radius.
 page.keyboard.down('s');page.wait_for_function('streetHoops.snapshot().players[0].z>5.8',timeout=15000);page.keyboard.up('s');page.keyboard.down('a');page.keyboard.down('Shift');page.wait_for_function('streetHoops.snapshot().players[0].x<-7.5',timeout=30000);page.keyboard.up('a');page.keyboard.up('Shift');page.keyboard.down('w');page.wait_for_function('streetHoops.snapshot().players[0].z<5.2',timeout=15000);page.keyboard.up('w');page.wait_for_function('!document.querySelector("#hubEnter").disabled',timeout=5000);page.keyboard.press('e');page.wait_for_selector('.career-tabs [data-tab="agent"].active',timeout=5000)
 page.locator('.career-tabs [data-tab="home"]').click();page.locator('#careerPlay').click();page.wait_for_function('streetHoops.mode()==="career-match"');page.wait_for_function('streetHoops.snapshot().tick>15');page.screenshot(path=str(out/'career-match.png'));page.locator('#exitBtn').click();page.wait_for_selector('#careerContinue');assert page.evaluate('streetHoops.career().losses')==1;page.locator('#careerContinue').click();page.locator('#careerSlots').click();page.locator('[data-load="0"]').click();assert page.evaluate('streetHoops.career().attributes.speed')==65
 # Import a real serialized career file into a different slot.
 save=out/'career-test.json';legacy=page.evaluate('streetHoops.career()');legacy['profile']['characterId']='old-model';save.write_text(json.dumps({'format':'street-hoops-career','career':legacy,'character':{'name':'Legacy model','raw':'ignored'}}));page.locator('#careerSlots').click();page.locator('#careerImport').evaluate('(e)=>e.removeAttribute("hidden")');page.locator('[data-import="1"]').click();page.locator('#careerImport').set_input_files(str(save));page.wait_for_selector('#careerPlay');assert page.evaluate('streetHoops.career().attributes.speed')==65;assert page.evaluate('streetHoops.career().profile.characterId')=='';page.locator('#careerPlay').click();page.wait_for_function('streetHoops.mode()==="career-match"')
 assert not errors,errors
 print('Browser career test passed: player creation, coach objective, real five-shot drill, rewards, upgrade, walkable district, interaction, career match, forfeit, save-slot switching, legacy save migration. Renderer:',page.evaluate('streetHoops.graphics()'),flush=True)
 b.close()
