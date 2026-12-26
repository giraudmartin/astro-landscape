import {test,expect,openPlanner} from './fixtures.mjs'
import {PNG} from 'pngjs'

test.use({trace:'off'})
test('personnage, poses, frontale et duplication',async({page,isMobile})=>{
  await openPlanner(page)
  test.setTimeout(150_000)
  await page.waitForFunction(()=>!!window.__astroQaApp)
  await page.evaluate(flatTerrain=>window.__astroQaApp.enterImmersive({
    lat:45.921,lon:6.142,heightM:450,bearingDeg:180,pitchDeg:-10,
    date:'2026-07-14',localHour:1,flatTerrain,
  }),isMobile)
  await page.waitForFunction(()=>window.__astroQaImmersive?.isTerrainReady())
  const gallery=async()=>{
    await page.locator('.fg-toggle').click()
    if(isMobile)await page.locator('.fg-sheet.more').getByText('Objets 3D').click()
  }
  await gallery()
  await page.locator('[data-object=human]').click()
  const {width,height}=page.viewportSize()
  const loaded=page.waitForResponse(r=>r.url().endsWith('/api/scans/human'))
  await page.mouse.click(width*.45,height*.63)
  expect((await loaded).status()).toBe(200)
  await expect(page.locator('.fg-sheet.editing [role=alert]')).toHaveCount(0)
  const editor=page.locator('.fg-sheet.editing')
  const button=name=>editor.getByRole('button',{name,exact:true})
  const save=()=>editor.locator('.fg-done').click()
  const shot=async label=>PNG.sync.read(await page.locator('.immersive__canvas canvas').screenshot({
    path:'artifacts/human/'+(isMobile?'mobile':'desktop')+'-'+label+'.png'})).data
  await expect(editor.locator('.fg-poses button')).toHaveCount(8)
  for(const [pose,label,yaw] of [['Photographe','photographer','90'],['Réglage','adjusting','-90']]){
    await button(pose).click()
    await editor.locator('input[max="180"]').fill(yaw)
    await save()
    await shot(label)
    await gallery()
    await page.locator('.fg-placed button').click()
    await expect(button(pose)).toHaveAttribute('aria-pressed','true')
  }
  await button('Debout').click()
  await button('Ciel').click()
  await button('Blanc').click()
  await save()
  await shot('stargazing')
  await gallery()
  await page.locator('.fg-placed button').click()
  await button('Éteint').click()
  await button('Assis').click()
  await button('Bassin').click()
  await button('Pointer').click()
  await button('Sommet').click()
  await page.screenshot({path:'artifacts/human/poses-'+isMobile+'.png'})
  await editor.locator('input[max="180"]').fill('60')
  await editor.locator('input[max="240"]').fill('185')
  await save()
  const off=await shot('off')
  await gallery()
  await page.locator('.fg-placed button').click()
  await button('Rouge').click()
  await editor.locator('input[max="60"]').fill('-31')
  await page.screenshot({path:'artifacts/human/editor-'+isMobile+'.png'})
  await save()
  const on=await shot('red')
  let red=0
  for(let i=0;i<on.length;i+=4)if(on[i]>off[i]+20&&on[i]>on[i+1]+15)red++
  expect(red).toBeGreaterThan(30)
  await gallery()
  await page.locator('.fg-placed button').click()
  await button('Dupliquer').click()
  await page.mouse.click(width*.29,height*.6)
  await expect(button('Rouge')).toHaveAttribute('aria-pressed','true')
  await button('Blanc').click()
  await button('Bras en V').click()
  await editor.locator('input[max="180"]').fill('-129')
  await editor.locator('input[max="60"]').fill('7')
  await save()
  const pair=await shot('pair')
  let white=0
  for(let i=0;i<on.length;i+=4)if(pair[i]>on[i]+24&&pair[i+1]>on[i+1]+24)white++
  expect(white).toBeGreaterThan(30)
  await gallery()
  await page.locator('.fg-placed button').first().click()
  await expect(button('Sommet')).toHaveAttribute('aria-pressed','true')
  await expect(button('Rouge')).toHaveAttribute('aria-pressed','true')
})
