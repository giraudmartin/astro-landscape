import { test, expect, openPlanner } from './fixtures.mjs'

test.use({ trace: 'off' })

test('la carte de déplacement laisse le pavé accessible et ne revient pas', async ({ page, isMobile }) => {
  await openPlanner(page, { 'onboarding-coach-v1': { seen: ['viewfinder', 'modes', 'marker'] } })
  await page.waitForFunction(() => !!window.__astroQaApp)
  await page.evaluate(() => window.__astroQaApp.enterImmersive({
    lat: 45.921, lon: 6.142, heightM: 450, bearingDeg: 180, pitchDeg: -14,
    date: '2026-07-14', localHour: 13, flatTerrain: true,
  }))
  await page.waitForFunction(() => window.__astroQaImmersive?.isTerrainReady())
  await expect(page.locator('.immersive__loader')).toBeHidden({ timeout: 45000 })
  const toggle = page.locator('.immersive__move-toggle')
  const speed = page.locator('.move-pad__key--speed')
  const note = page.locator('[aria-labelledby="coach-card-title-movement"]')
  await expect(note).toHaveCount(0)
  if (isMobile) await toggle.tap()
  else await page.keyboard.press('ArrowUp')
  await expect(note).toBeInViewport({ ratio: 1 })
  await expect(note).toContainText(isMobile ? 'Touche le bouton' : 'Appuie sur X')
  const card = await note.boundingBox()
  const pad = await page.locator('.move-pad').boundingBox()
  expect(isMobile ? card.y + card.height <= pad.y : card.x + card.width <= pad.x).toBe(true)
  if (isMobile) await speed.tap()
  else await page.keyboard.press('x')
  await expect(speed).toHaveText('×2')
  await note.getByRole('button', { name: 'Compris' }).click()
  if (isMobile) {
    await toggle.tap()
    await toggle.tap()
  }
  await speed.click()
  await expect(speed).toHaveText('×4')
  await expect(note).toHaveCount(0)
})

test('les cartes flottantes se ferment sans fermer leur outil et ne reviennent pas', async ({ page, isMobile }) => {
  await openPlanner(page, {
    'onboarding-coach-v1': { seen: ['viewfinder', 'modes'] },
  })
  await page.waitForFunction(() => !!window.__astroQaApp)
  await page.evaluate(() => window.__astroQaApp.enterImmersive({
    lat: 45.921, lon: 6.142, heightM: 450, bearingDeg: 180, pitchDeg: -14,
    date: '2026-07-14', localHour: 13, flatTerrain: true,
  }))
  await page.waitForFunction(() => window.__astroQaImmersive?.isTerrainReady())
  const gallery = async () => {
    await page.locator('.fg-toggle').click()
    if (await page.locator('.fg-sheet.more').isVisible()) {
      await page.locator('.fg-sheet.more').getByText('Objets 3D').click()
    }
    await expect(page.locator('.fg-sheet.library')).toBeVisible()
  }
  const note = page.locator('.coach-card')
  const acknowledge = async id => {
    await expect(note).toHaveAttribute('aria-labelledby', 'coach-card-title-' + id)
    await expect(note).toBeInViewport({ ratio: 1 })
    if (!isMobile) await expect(note).toHaveClass(/coach-card--arrow-(left|right)/)
    await note.getByRole('button', { name: 'Compris' }).click()
    await expect(note).toHaveCount(0)
    await expect(page.locator('[data-tour-anchor="' + id + '"]')).toBeVisible()
  }
  await gallery()
  await expect(note).toBeInViewport({ ratio: 1 })
  await expect(note).toContainText('3 km')
  await acknowledge('foreground')
  await expect(note).toHaveCount(0)
  await page.locator('.fg-sheet.library .fg-close').click()
  await gallery()
  await expect(note).toHaveCount(0)
  await page.locator('.fg-sheet.library .fg-close').click()
  if (isMobile) await page.locator('[data-tour-anchor="vf-lens"]').first().click()
  await page.locator('[title^="Afficher les tuiles"]').click()
  await expect(note).toContainText('rectangle')
  await acknowledge('panorama')
  await page.locator('.vf-pano-pop .vf-camera-pop__close').click()
  await expect(note).toHaveCount(0)
  if (isMobile && !await page.locator('.vf-capture-capsule__mode').first().isVisible()) {
    await page.locator('[data-tour-anchor="vf-lens"]').first().click()
  }
  await page.getByRole('button', { name: 'Réglages timelapse', exact: true }).click()
  await expect(note).toContainText('intervalle')
  await acknowledge('timelapse')
  await page.locator('.vf-tlapse-pop .vf-camera-pop__close').click()
  if (isMobile) await page.locator('.immersive__canvas canvas').first().click()
  await page.getByRole('button', { name: isMobile ? 'Afficher la carte en haut' : 'Afficher la mini-carte', exact: true }).click()
  if (!isMobile) await page.getByRole('button', { name: 'Agrandir la carte à gauche' }).click()
  await page.locator('.map-dock-toolbar .spot-toggle').click()
  await expect(note).toContainText('astre')
  await acknowledge('alignment')
})
