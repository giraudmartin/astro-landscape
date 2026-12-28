import { test, expect, openPlanner } from './fixtures.mjs'

test.beforeEach(async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Disposition tactile')
  await page.setViewportSize({ width: 884, height: 346 })
  await page.clock.setFixedTime(new Date('2026-08-12T12:00Z'))
  await openPlanner(page)
})

test('la LED reste visible et la grande mini-carte ne bloque pas le panneau Ciel', async ({ page }) => {
  await page.setViewportSize({ width: 426, height: 828 })
  await page.waitForFunction(() => !!window.__astroQaApp)
  await page.evaluate(() => window.__astroQaApp.enterImmersive({
    lat: 45.921, lon: 6.142, heightM: 450, bearingDeg: 155, pitchDeg: 43,
    date: '2026-07-14', localHour: 1, flatTerrain: true,
  }))
  await page.waitForFunction(() => window.__astroQaImmersive?.isTerrainReady())
  const pill = page.locator('.vf-capture-capsule__bar--pill')
  const led = pill.locator('.moon-preview-dock__rec')
  await expect(led).toBeVisible()
  await expect(led).toHaveCSS('background-color', 'rgb(255, 45, 45)')
  await expect(pill.locator('.vf-capture-capsule__lens')).toBeVisible()
  await page.locator('.immersive__map-dock-btn').tap()
  await expect(page.locator('html')).toHaveClass(/map-dock-half/)
  await page.locator('[data-tour-anchor="vf-scene"]').tap()
  await page.getByRole('menuitem', { name: /^Ciel/ }).tap()
  const green = page.getByRole('slider', { name: /Lueur verte/ })
  await expect(green).toBeVisible()
  const box = await green.boundingBox()
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
  await expect(green).toHaveValue('0.5')
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 360, height: 800 })
  await expect(led).toBeVisible()
  await expect(pill.locator('.vf-capture-capsule__lens')).toBeHidden()
  await pill.tap()
  await expect(page.locator('.vf-capture-capsule.is-expanded')).toBeVisible()
})

test('les six semaines du mois sont accessibles sans défilement', async ({ page }) => {
  await page.getByRole('button', { name: 'Afficher les courbes d’altitude' }).tap()
  await page.locator('.moon-timeline-dock__date').tap()
  const days = page.locator('.moon-cal__cell')
  await expect(days.filter({ hasText: /^31$/ })).toBeInViewport({ ratio: 1 })
  await expect(days.filter({ hasText: /^1$/ })).toBeInViewport({ ratio: 1 })
  await days.filter({ hasText: /^31$/ }).tap()
  await page.keyboard.press('Escape')
  await expect(page.locator('.moon-timeline-dock--advanced')).toBeVisible()
  await expect(page.locator('.moon-timeline-dock__date')).toContainText('31')
})

test('la pollution lumineuse reste tactile avec la frise ouverte', async ({ page }) => {
  const toggle = page.locator('.pl-heatmap-control__toggle')
  await toggle.tap()
  await page.locator('.pl-heatmap-control__info').tap()
  const legend = page.locator('.pl-map-legend:not(.aurora-legend)')
  await expect(legend).toHaveClass(/is-open/)
  await toggle.tap()
  await expect(legend).toBeHidden()
})
