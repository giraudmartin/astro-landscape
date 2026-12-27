import { PNG } from 'pngjs'
import { test, expect, openPlanner } from './fixtures.mjs'

// Facing south-east, the shadow arrives from the right and leaves on the left.
// Average two patches above the horizon to avoid stars and trajectory lines.
function contrast(buffer) {
  const { data, width, height } = PNG.sync.read(buffer)
  function greenAt(x) {
    let sum = 0
    for (let y = 0; y < 20; y++) {
      const row = Math.floor(height * 0.62) + y
      for (let i = 0; i < 20; i++) {
        sum += data[4 * (row * width + Math.floor(width * x) + i - 10) + 1]
      }
    }
    return sum / 400
  }
  return greenAt(0.1) - greenAt(0.9)
}

test('Passage de l’ombre à Dallas', async ({ page }, info) => {
  test.setTimeout(180000)
  await openPlanner(page)
  await page.waitForFunction(() => window.__astroQaApp)
  await page.evaluate(() => window.__astroQaApp.enterImmersive({
    lat: 32.78, lon: -96.8, heightM: 2, bearingDeg: 135, pitchDeg: 27,
    date: '2024-04-08', localHour: 13.7, flatTerrain: true,
  }))
  await page.waitForFunction(() => window.__astroQaImmersive?.isTerrainReady())
  await page.evaluate(() => window.__astroQaImmersive.setStageFov(83))
  await page.addStyleTag({ content: 'body * {visibility:hidden!important} .immersive__canvas canvas {visibility:visible!important}' })
  const values = []
  for (const time of ['18:10:00', '18:39:50', '18:40:15', '18:42:37', '18:44:57', '18:45:20', '19:10:00']) {
    await page.evaluate(utc => window.__astroQaApp.setPlayheadUtcMs(utc), Date.parse('2024-04-08T' + time + 'Z'))
    await page.waitForTimeout(650)
    const path = 'artifacts/eclipse/apres-' + info.project.name + '-' + time.replaceAll(':', '') + '.png'
    values.push(contrast(await page.screenshot({ path })))
  }
  const [day, approach, entry, middle, exit, retreat, restored] = values
  expect(Math.max(Math.abs(day), Math.abs(middle), Math.abs(restored))).toBeLessThan(6)
  expect(Math.min(approach, entry)).toBeGreaterThan(3)
  expect(Math.max(exit, retreat)).toBeLessThan(-3)
})
