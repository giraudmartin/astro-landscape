import { test, expect, openPlanner } from './fixtures.mjs'

test.beforeEach(async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Disposition tactile en paysage')
  await page.setViewportSize({ width: 884, height: 346 })
  await page.clock.setFixedTime(new Date('2026-08-12T12:00Z'))
  await openPlanner(page)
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
