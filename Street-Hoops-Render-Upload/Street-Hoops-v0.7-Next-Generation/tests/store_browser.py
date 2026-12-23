def check_store(page, enabled=True):
    balance=page.evaluate('streetHoops.profile().hc')
    page.locator('[data-nav="store"]').click()
    page.locator('#dailyCoins').wait_for(timeout=5000)
    if not enabled:
        assert page.locator('#videoCoins').count()==0
        assert page.locator('meta[name="street-hoops-ads"]').count()==0
        page.reload()
        page.wait_for_function("window.streetHoops?.profile()?.history.length===1")
        print('PASS Basic hides ad opportunity')
        return
    page.locator('#dailyCoins').click(timeout=5000)
    page.wait_for_function('hc=>streetHoops.profile().hc===hc',arg=balance+100,timeout=5000)
    page.locator('#videoCoins').click(timeout=5000)
    page.wait_for_function('hc=>streetHoops.profile().hc===hc',arg=balance+150,timeout=5000)
    page.reload()
    page.wait_for_function('hc=>window.streetHoops?.profile()?.hc===hc',arg=balance+150)
    page.locator('[data-nav="store"]').click()
    page.locator('#storeRewards').get_by_text('Ad bonus collected',exact=False).wait_for(timeout=5000)
    assert page.locator('#dailyCoins,#videoCoins').count()==0
    page.locator('[data-filter="available"]').click()
    page.reload()
    page.wait_for_function("window.streetHoops?.profile()?.history.length===1")
    print('PASS daily, video, balance reload and claim limits')
