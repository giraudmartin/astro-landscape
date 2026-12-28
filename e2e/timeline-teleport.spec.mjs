import { test, expect, openPlanner } from './fixtures.mjs'

test('la timeline suit le trépied de Nouvelle-Zélande au Kirghizistan à UTC constant', async ({ page }) => {
  await openPlanner(page)
  await page.waitForFunction(() => !!window.__astroQaApp)
  await page.evaluate(() => window.__astroQaApp.enterImmersive({
    lat: -39.4297, lon: 174.3014, heightM: 300, bearingDeg: 180, pitchDeg: 0,
    date: '2026-06-18', localHour: 1, flatTerrain: true,
  }))
  await page.waitForFunction(() => window.__astroQaImmersive?.isTerrainReady())
  await page.evaluate(() => window.__astroQaApp.setPlayheadUtcMs(Date.UTC(2026, 5, 17, 13, 26)))
  const clock = page.locator('.moon-timeline-dock__time-main')
  const date = page.locator('.moon-timeline-dock__date')
  await expect(clock).toHaveText('01:26')
  await expect(date).toHaveText(/18\s*\/\s*06/)
  // Same command as the map dock after confirming a long-distance jump.
  const outcome = await page.evaluate(async () => {
    const { getImmersiveCommands } = await import('/src/immersiveViewBridge.ts')
    return getImmersiveCommands().teleportTo(41.8, 75.15)
  })
  expect(outcome).toBe('loading')
  await expect(clock).toHaveText('19:26')
  await expect(date).toHaveText(/17\s*\/\s*06/)
})
