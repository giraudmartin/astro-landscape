import { test, expect, openPlanner } from './fixtures.mjs'

test('échelle réservée à la carte agrandie et unité mémorisée', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Cycle de la mini-carte sur ordinateur')
  await openPlanner(page)
  const scale = page.locator('.maplibregl-ctrl-scale')
  const button = name => page.getByRole('button', { name, exact: true })
  await expect(scale).toHaveCount(0)
  await button('Paramètres').click()
  await page.getByRole('tab', { name: 'Langue et unités' }).click()
  await expect(page.getByRole('radio', { name: /Kilomètres/ })).toBeChecked()
  await page.getByRole('radio', { name: /Miles/ }).check()
  await page.locator('.settings-panel__close').click()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(button('Paramètres')).toBeVisible()
  await page.mouse.click(720, 470, { button: 'right' })
  await page.locator('.spot-action-marker__center').click()
  await button('Vue ciel (sol plat, sans DEM)').click()
  await expect(page.locator('.immersive__loader')).toBeHidden({ timeout: 45000 })
  await button('Afficher la mini-carte').click()
  await expect(page.locator('.map-host.is-docked--mini.is-dock-ready')).toBeVisible()
  await expect(scale).toHaveCount(0)
  await button('Agrandir la carte à gauche').click()
  await expect(scale).toBeVisible()
  await expect(scale).toHaveText(/(mi|ft)$/)
  await expect(scale).toHaveCSS('border-radius', '999px')
  const checkScale = async () => {
    const bar = await scale.evaluate(node => {
      const style = getComputedStyle(node, '::after')
      return {
        color: style.color,
        betweenTicks: parseFloat(style.width) + parseFloat(style.borderLeftWidth),
        expected: parseFloat(node.style.width),
      }
    })
    expect(bar.color).toBe('rgb(125, 222, 168)')
    expect(bar.betweenTicks).toBeCloseTo(bar.expected, 1)
  }
  await checkScale()
  await page.evaluate(() => {
    const map = window.__astroMap
    map.setZoom(map.getZoom() - 0.5)
  })
  await checkScale()
  await button('Réduire la carte').click()
  await expect(scale).toHaveCount(0)
})
