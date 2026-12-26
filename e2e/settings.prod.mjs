import { test, expect, openPlanner } from './fixtures.mjs'

test('version de production sans outils QA, passage en anglais et persistance', async ({ page }) => {
  await openPlanner(page)
  expect(await page.evaluate(() => [
    typeof window.__astroQaApp, typeof window.__THREE_GAME_TEST_HOOKS__,
  ])).toEqual(['undefined', 'undefined'])
  await page.getByRole('button', { name: 'Paramètres', exact: true }).click()
  await page.getByRole('tab', { name: 'Langue' }).click()
  await page.locator('.settings-panel__lang-wrap button[aria-haspopup]').click()
  await page.locator('[role=option][lang=en]').click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en-US')
  await page.locator('.settings-panel__close').click()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('button', { name: 'My spots', exact: true })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en-US')
})
