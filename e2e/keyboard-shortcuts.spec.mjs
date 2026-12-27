import { test, expect, openPlanner } from './fixtures.mjs'

test('les paramètres affichent les raccourcis par contexte', async ({ page, isMobile }) => {
  await openPlanner(page)
  if (isMobile) await page.locator('.mobile-top-drawer__tab').click()
  await page.getByRole('button', { name: 'Paramètres', exact: true }).click()
  await page.getByRole('tab', { name: 'Raccourcis clavier' }).click()
  const panel = page.getByRole('tabpanel', { name: 'Raccourcis clavier' })
  const speed = panel.locator('dl > div').filter({ hasText: 'Changer de vitesse' })
  await expect(speed.locator('kbd')).toHaveText('X')
  await expect(panel).not.toContainText('settings.shortcuts.')
  await expect(panel.getByText('Rétablir la modification')).toBeVisible()
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
})
