import {test,expect,openPlanner} from './fixtures.mjs'

// Traces can embed response bodies, including private scans.
test.use({trace:'off'})
test('Namib 06 en 3D locale et en vues rendues, sans accès direct au scan', async ({page,request,isMobile},info)=>{
  expect((await request.post('/api/scans/namib06')).status()).toBe(403)
  expect((await request.get('/api/scans/namib06')).status()).toBe(403)
  await openPlanner(page)
  await page.waitForFunction(()=>!!window.__astroQaApp)
  await page.evaluate(()=>window.__astroQaApp.enterImmersive({
    lat:45.921,lon:6.142,heightM:450,bearingDeg:180,pitchDeg:0,
    date:'2026-07-14',localHour:13,flatTerrain:true,
  }))
  await page.waitForFunction(()=>window.__astroQaImmersive?.isTerrainReady())
  const {width,height}=page.viewportSize()
  const editor=page.locator('.fg-sheet.editing')
  let sawSheet=false
  page.on('response',r=>{
    if(r.url().includes('/namib/namib06.webp') && r.ok())sawSheet=true
  })
  const modes=['visitor','views']
  for(const mode of modes){
    if(mode==='views')await page.route('**/api/scans/*',route=>route.fulfill({status:204}))
    await page.locator('.fg-toggle').click()
    if(isMobile)await page.locator('.fg-sheet.more').getByText('Objets 3D').click()
    await expect(page.locator('.fg-sheet input[type=file]')).toHaveCount(0)
    await page.locator('[data-object=namib06]').click()
    const loaded=page.waitForResponse(r=>r.url().endsWith('/api/scans/namib06'))
    const pos=[width*.46,height*.65]
    if(isMobile)await page.touchscreen.tap(...pos)
    else await page.mouse.click(...pos)
    const response=await loaded
    if(mode==='visitor'&&process.env.SADR_TEST_PRIVATE==='1')expect(response.status()).toBe(200)
    expect([200,204]).toContain(response.status())
    if(response.status()===204)await expect.poll(()=>sawSheet).toBe(true)
    else expect(response.headers()['cache-control']).toContain('no-store')
    await expect(editor).toContainText('5.14')
    await editor.locator('input').nth(1).fill('64')
    await editor.locator('input').first().fill('45')
    await page.locator('.fg-done').click()
    await expect(editor).toBeHidden()
    await page.screenshot({path:'artifacts/namib/'+info.project.name+'-'+mode+'.png'})
    if(mode==='visitor'&&response.status()===200)expect(sawSheet).toBe(false)
    await page.locator('.fg-toggle').click()
    if(isMobile)await page.locator('.fg-sheet.more').getByText('Objets 3D').click()
    await page.locator('.fg-placed button').click()
    await expect(editor.locator('input').first()).toHaveValue('45')
    await editor.getByRole('button',{name:'Supprimer'}).click()
  }
})
