import { test, expect, openPlanner } from './fixtures.mjs'

test.use({ trace: 'off' })

for (const lat of [28.6, -33.9]) {
  const pole = lat > 0 ? 'north' : 'south'
  test(`La Voie lactée conserve la même calotte polaire au zoom (${pole})`, async ({ page, isMobile }) => {
    const caps = []
    page.on('request', request => {
      const path = new URL(request.url()).pathname
      if (/milkyway\/(north|south)(-mobile)?\.exr$/.test(path)) caps.push(path.split('/').pop())
    })
    await openPlanner(page)
    await page.waitForFunction(() => !!window.__astroQaApp)
    await page.evaluate(lat => window.__astroQaApp.enterImmersive({
      lat, lon: -17.8, heightM: 2277, bearingDeg: lat > 0 ? 0 : 180, pitchDeg: Math.abs(lat),
      date: '2027-07-05', localHour: 3, flatTerrain: true,
    }), lat)
    await page.waitForFunction(() => window.__astroQaImmersive?.isTerrainReady())
    const layer = page.getByRole('button', { name: 'Voie lactée', exact: true })
    for (const fov of [21, 5]) {
      await page.evaluate(f => window.__astroQaImmersive.setStageFov(f), fov)
      await expect.poll(() => caps.length).toBe(1)
      await expect(layer).toHaveAttribute('aria-busy', 'false', { timeout: 60000 })
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      expect(caps).toEqual([pole + (isMobile ? '-mobile.exr' : '.exr')])
      await page.screenshot({path:`artifacts/cap-${pole}-${isMobile?'mobile-1536':'desktop'}-${fov}.png`})
    }
  })
}
