import { test, expect, openPlanner } from './fixtures.mjs'

for (const layer of ['aurores', 'bortle']) {
  test(`Légende ${layer} réservée à la carte et restaurée au retour du viseur`, async ({ page, isMobile }) => {
    test.skip(isMobile, 'Parcours bureau avec clic droit sur le globe')
    await openPlanner(page)
    if (layer === 'aurores') {
      await page.locator('.aurora-control__toggle').click()
    } else {
      await page.locator('.pl-heatmap-control__toggle').click()
      await page.locator('.pl-heatmap-control__info').click()
    }
    const legend = page.locator(layer === 'aurores' ? '.aurora-legend' : '.pl-map-legend:not(.aurora-legend)')
    await expect(legend).toHaveClass(/is-open/)
    const { width, height } = page.viewportSize()
    // PL zooms in around the map centre. Keep the marker at that fixed point.
    await page.mouse.click(width / 2, height / 2, { button: 'right' })
    await page.locator('.spot-action-marker__center').click()
    await page.getByRole('button', { name: /Vue ciel/ }).click()
    await expect(page.locator('.immersive__canvas canvas')).toBeVisible()
    await expect(page.locator('.immersive__loader')).toBeHidden({ timeout: 45_000 })
    await expect(page.locator('.pl-map-legend')).toHaveCount(0)
    await page.locator('.moon-timeline-dock__date').click()
    await expect(page.locator('.moon-calendar-popover')).toBeVisible()
    await page.locator('.moon-calendar-popover__close').click()
    await page.locator('.immersive__exit').click()
    await page.getByRole('dialog').getByRole('button', { name: 'Quitter', exact: true }).click()
    await expect(legend).toHaveClass(/is-open/)
    await expect(legend).toBeVisible()
  })
}
