import { test, expect, seedPlanner } from './fixtures.mjs'

test('le viseur attend une demande météo avant de charger les prévisions', async ({ page }) => {
  test.setTimeout(180_000)
  const date = new Date().toISOString().slice(0, 10)
  const calls = []
  const warnings = []
  page.on('console', message => {
    if (/no style added|calculateFogMatrix|exposureSample|milky layer mounted/.test(message.text())) {
      warnings.push(message.text())
    }
  })
  await page.route('https://*.open-meteo.com/**', route => {
    calls.push(route.request().url())
    return route.fulfill({ json: { hourly: {
      time: [date + 'T00:00'], temperature_2m: [10], cloud_cover: [30],
      cloud_cover_low: [10], cloud_cover_mid: [20], cloud_cover_high: [0],
      precipitation: [0], visibility: [10000], wind_speed_10m: [5], weather_code: [1],
    } } })
  })
  await seedPlanner(page)
  await page.goto('/?at=65,18&az=35&pitch=25&fov=90&t=' + date + 'T00:28Z&lens=14', {
    waitUntil: 'domcontentloaded',
  })
  const trigger = page.locator('[data-tour-anchor="vf-weather"]')
  await expect(trigger).toBeVisible({timeout: 30000})
  await expect(page.locator('.immersive__loader')).toBeHidden({timeout: 45000})
  expect(calls).toEqual([])
  await trigger.click()
  await expect(page.locator('.vf-weather-panel__forecast')).toBeVisible()
  expect(calls).toHaveLength(1)
  expect(warnings).toEqual([])
})

test('la carte attend l’ouverture de la fiche météo et charge le relief local', async ({page, isMobile}) => {
  test.skip(isMobile, 'Sélection du repère par clic droit')
  test.setTimeout(180_000)
  const calls = []
  const warnings = []
  await page.route('https://*.open-meteo.com/**', route => {
    calls.push(route.request().url())
    return route.fulfill({ json: { hourly: { time: [] } } })
  })
  page.on('console', message => {
    if (/no style added|calculateFogMatrix/.test(message.text())) warnings.push(message.text())
  })
  await seedPlanner(page)
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => window.__astroMap?.loaded())
  await page.evaluate(() => { window.__astroMap.jumpTo({ center: [2.35, 48.86], zoom: 14 }) })
  await page.waitForFunction(() => window.__astroMap.getTerrain()?.source === 'terrain')
  const {width, height} = page.viewportSize()
  await page.mouse.click(width / 2, height / 2, {button: 'right'})
  await expect(page.locator('.spot-action-marker__center')).toBeVisible()
  expect(calls).toEqual([])
  await page.locator('.weather-card__header').click()
  await expect.poll(() => calls.length).toBeGreaterThan(0)
  await page.evaluate(() => { window.__astroMap.jumpTo({ zoom: 3 }) })
  await page.waitForFunction(() => !window.__astroMap.getTerrain())
  expect(warnings).toEqual([])
})
