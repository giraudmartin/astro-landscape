import { PNG } from 'pngjs'
import { test, expect, seedPlanner } from './fixtures.mjs'

test.use({ trace: 'off' })

test('les rideaux auroraux apparaissent dans le ciel du viseur', async ({ page }, info) => {
  await seedPlanner(page)
  await page.goto('/?at=65,18&az=35&pitch=25&fov=90&t=2026-12-11T00:28Z&aurora=steady5,100&lens=14', { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => window.__astroQaImmersive?.isTerrainReady())
  const canvas = page.locator('.immersive__canvas canvas')
  const shot = await canvas.screenshot()
  await info.attach('aurores', { body: shot, contentType: 'image/png' })
  const { data, width, height } = PNG.sync.read(shot)
  let green = 0
  for (let i = 0; i < data.length * .65; i += 4) {
    if (data[i+1] > Math.max(data[i], data[i+2]) + 25) green++
  }

  expect(green).toBeGreaterThan(width * height * .01)
})
