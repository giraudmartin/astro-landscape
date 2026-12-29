import { PNG } from 'pngjs'
import { test, expect, seedPlanner } from './fixtures.mjs'

test('Examiner la Lune dans une fenêtre indépendante', async ({page, isMobile},info) => {
  await seedPlanner(page)
  await page.goto('/?at=48.8566,2.3522&az=180&pitch=45&fov=60&t=2026-03-25T05:00Z&target=body:moon', {waitUntil:'domcontentloaded'})
  await page.waitForFunction(() => !!window.__astroQaApp)
  await page.evaluate(() => window.__astroQaApp.enterImmersive({
    lat: 48.8566, lon: 2.3522, heightM: 35, bearingDeg: 180, pitchDeg: 45,
    date: '2026-03-25', localHour: 6, flatTerrain: true,
  }))
  await page.waitForFunction(() => !!window.__astroQaImmersive)
  await page.evaluate(() => window.__astroQaApp.setPlayheadUtcMs(Date.parse('2026-03-25T05:00Z')))
  const card = page.locator('.celestial-target')
  const trigger = card.getByRole('button', { name: 'Vue télescopique' })
  const illumination = card.locator('.celestial-target__illumination')
  await expect(trigger).toBeVisible()
  await expect(card.locator('.celestial-target__warn')).toBeVisible()
  await expect(illumination).toContainText('43,3')
  await expect(illumination.locator('svg')).toHaveCount(0)
  await expect(card.locator('.celestial-target__type')).toHaveText('Premier croissant')
  await expect(page.locator('.moon-preview-hud-tools .moon-inspect-trigger')).toHaveCount(0)
  await expect(card.locator('.alignment-entry button').last()).toBeInViewport({ ratio: 0.95 })
  await page.screenshot({path:'artifacts/lunar-card-'+info.project.name+'.png'})
  const framing = () => page.evaluate(() => {
    const qa = window.__astroQaImmersive
    return [qa.getStageVfovDeg(),qa.getLook()]
  })
  const sky = async () => {
    const {width,height}=page.viewportSize()
    return PNG.sync.read(await page.screenshot({
      clip: {x:Math.floor(width*.25),y:Math.floor(height*.38),width:40,height:40},
    })).data
  }
  // The sky can stay unchanged for seconds while the pollution profile and
  // Milky Way tiles load. A stable placeholder is not a valid reference.
  await page.waitForFunction(() => window.__astroQaImmersive?.isTerrainReady())
  await expect(page.locator('.immersive__loader')).toBeHidden()
  await expect(page.locator('.immersive__refining--halo')).toHaveCount(0, { timeout: 45000 })
  await expect(page.locator('.moon-preview-hud-tool[aria-busy]')).toHaveAttribute('aria-busy', 'false', { timeout: 45000 })
  let pixels=await sky()
  let stableSamples = 0
  await expect.poll(async () => {
    const next=await sky()
    const delta=next.reduce((sum,c,i)=>sum+Math.abs(c-pixels[i]),0)/next.length
    pixels=next
    stableSamples = delta < .25 ? stableSamples + 1 : 0
    return stableSamples
  }, { intervals: [300, 500, 750] }).toBeGreaterThanOrEqual(4)
  const before = await framing()
  await trigger.click()
  const modal=page.locator('.moon-inspector')
  await expect(modal).toBeVisible()
  await expect(modal.locator('footer')).toContainText(/sous l.horizon/i)
  // The dialog copies a single exposure after decoding the LRO mesh.
  // Wait for that copy instead of repeatedly reading an empty 1024² canvas.
  await expect(modal.getByRole('status')).toHaveCount(0, { timeout: 45000 })
  const litPixels = await modal.locator('canvas').evaluate(canvas=>{
    const data=canvas.getContext('2d').getImageData(0,0,1024,1024).data
    let lit=0
    for(let i=0;i<data.length;i+=16)if(data[i]>125)lit++
    return lit
  })
  expect(litPixels).toBeGreaterThan(10000)
  await page.screenshot({path:'artifacts/inspect-'+info.project.name+'.png'})
  await page.keyboard.press('Escape')
  await expect(modal).toHaveCount(0)
  await expect(trigger).toBeVisible()
  expect(await framing()).toEqual(before)
  const after = await sky()
  const delta = after.reduce((sum,c,i)=>sum+Math.abs(c-pixels[i]),0)/after.length
  expect(delta).toBeLessThan(1)
  await page.evaluate(()=>window.__astroQaApp.setPlayheadUtcMs(Date.parse('2026-03-25T16:00Z')))
  await expect(illumination).toContainText('48,6')
  await expect(card.locator('.celestial-target__type')).toHaveText('Premier quartier')
  await expect(card.locator('.celestial-target__warn')).toHaveCount(0)
  await trigger.click()
  await expect(modal.locator('[role=status]')).toHaveCount(0)
  await expect(modal.locator('footer')).toContainText('16:00:00 UTC')
  if (isMobile) {
    await page.setViewportSize({ width: 740, height: 320 })
    await expect(modal.locator('footer')).toBeInViewport({ ratio: 0.99 })
    await modal.locator('button').tap()
    await expect(card.locator('.celestial-target__grid')).toBeInViewport({ ratio: 0.99 })
    await trigger.tap()
    await expect(modal.locator('footer')).toBeInViewport({ ratio: 0.99 })
  }
})
