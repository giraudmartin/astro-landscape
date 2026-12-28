import { test, expect, seedPlanner } from './fixtures.mjs'

test('Vue solaire, lumière blanche et contacts à Dallas', async ({page}, info) => {
  await seedPlanner(page)
  await page.goto('/?at=32.78,-96.8&az=10&pitch=20&fov=60&t=2024-04-08T17:00Z&target=body:sun', {waitUntil:'domcontentloaded'})
  await page.waitForFunction(() => !!window.__astroQaApp)
  await page.evaluate(() => window.__astroQaApp.enterImmersive({
    lat:32.78, lon:-96.8, heightM:130, bearingDeg:10, pitchDeg:20,
    date:'2024-04-08', localHour:12, flatTerrain:true,
  }))
  const card = page.locator('.celestial-target')
  const button = card.getByRole('button', {name:'Vue télescopique'})
  await expect(button).toBeVisible()
  await expect(card.locator('.celestial-target__illumination')).toHaveCount(0)
  const modal = page.locator('.moon-inspector')
  for (const [time, min, max] of [['17:00', .55, .65], ['18:10', .12, .5], ['18:42', 0, .001], ['04:00', .55, .65]]) {
    await page.evaluate(time => window.__astroQaApp.setPlayheadUtcMs(Date.parse('2024-04-08T'+time+'Z')), time)
    await button.click()
    await expect(modal.locator('footer')).toContainText(time+':00 UTC')
    await expect(modal.locator('[role=status]')).toHaveCount(0)
    await expect(modal.locator('.solar-totality')).toHaveCount(time === '18:42' ? 1 : 0)
    if (time === '04:00') await expect(modal.locator('footer')).toContainText(/sous l.horizon/i)
    const fraction = await modal.locator('canvas').evaluate(canvas => {
      const data = canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data
      let n = 0
      for (let i=0; i<data.length; i+=4) if (data[i]>100) n++
      return 4*n/data.length
    })
    await modal.screenshot({path:'artifacts/solar-'+info.project.name+'-'+time.replace(':','')+'.png'})
    expect(fraction).toBeGreaterThanOrEqual(min)
    expect(fraction).toBeLessThan(max)
    await page.keyboard.press('Escape')
    await expect(modal).toHaveCount(0)
  }
})
