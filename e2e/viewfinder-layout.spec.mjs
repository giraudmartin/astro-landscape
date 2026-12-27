import { test, expect, openPlanner } from './fixtures.mjs'

test.use({ trace: 'off' })
test.beforeEach(async ({ page, isMobile }, testInfo) => {
  test.skip(isMobile, 'Disposition bureau')
  await page.setViewportSize({ width: 1600, height: 800 })
  const hour = testInfo.tags.includes('@nuit') ? '00' : '12'
  await page.clock.setFixedTime(new Date(`2026-08-12T${hour}:00Z`))
  await openPlanner(page, testInfo.tags.includes('@rail') ? {
    'personal-spots.v1': [{ id: 'andes', name: 'Andes', lat: -22.78, lon: -67.83 }],
  } : {})
  await page.mouse.click(800, 470, { button: 'right' })
  await page.locator('.spot-action-marker__center').click()
  await page.getByRole('button', { name: 'Vue ciel (sol plat, sans DEM)' }).click()
  await expect(page.locator('.immersive__canvas canvas')).toBeVisible()
  await expect(page.locator('.immersive__loader')).toBeHidden({ timeout: 45000 })
  await page.getByRole('button', { name: 'Afficher les courbes d’altitude' }).click()
})

test('enregistrement du timelapse motorisé sans recharger la scène', { tag: '@rail' }, async ({ page }) => {
  const canvas = await page.locator('.immersive__canvas canvas').elementHandle()
  await page.getByRole('button', { name: 'Réglages timelapse', exact: true }).click()
  await page.locator('[aria-label^="Type de support"]').click()
  await page.getByRole('option', { name: /Tête motorisée/ }).click()
  await page.getByRole('button', { name: 'Cadrages', exact: true }).click()
  await page.evaluate(() => {
    const encode = HTMLCanvasElement.prototype.toBlob
    HTMLCanvasElement.prototype.toBlob = function (...args) {
      if (args[1] !== 'image/webp') return encode.apply(this, args)
      window.finishThumb = () => encode.apply(this, args)
    }
  })
  await page.locator('.framings-panel__save').click()
  await page.locator('.framings-form input[name=name]').fill('Rail')
  await page.locator('[data-field=attachId] button').click()
  await page.getByRole('option', { name: /Andes.*km/ }).click()
  expect(await page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })))).toBe(true)
  await page.locator('.framings-form [type=submit]').click()
  await expect(page.locator('.framings-form')).toBeHidden()
  const rows = await page.evaluate(() => JSON.parse(localStorage.getItem('astro-landscape.personal-framings.v1')))
  expect(rows[0].view.timelapse).toMatchObject({ support: 'motorized', motion: { start: {}, end: {} } })
  expect(rows[0].spotId).toBe('andes')
  expect(rows[0].thumbId).toBeNull()
  await page.evaluate(() => window.finishThumb())
  await expect.poll(() => page.evaluate(() =>
    JSON.parse(localStorage.getItem('astro-landscape.personal-framings.v1'))[0].thumbId)).toBeTruthy()
  expect(await canvas.evaluate(node => node.isConnected)).toBe(true)
})

test('les vagues de l’airglow suivent la frise dans les deux sens', { tag: '@nuit' }, async ({ page }) => {
  const timeline = page.locator('.moon-preview-timeline__viewport')
  const phase = () => page.evaluate(() => window.__astroQaImmersive.getPerf().snapshot().airglowTimeSec)
  const start = await phase()
  await timeline.press('Shift+ArrowRight')
  await expect.poll(async () => Math.abs(await phase() - start - 900)).toBeLessThan(30)
  await timeline.press('Shift+ArrowLeft')
  await expect.poll(async () => Math.abs(await phase() - start)).toBeLessThan(30)
})

test('six semaines visibles et réduction temporaire de la frise', async ({ page }) => {
  const dock = page.locator('.moon-timeline-dock')
  const pill = page.locator('.moon-timeline-dock__collapsed-pill')
  await page.setViewportSize({ width: 1920, height: 680 })
  await page.locator('.moon-timeline-dock__date').press('Enter')
  await expect(page.locator('.moon-cal__cell--selected')).toBeFocused()
  const last = page.locator('.moon-cal__cell').filter({ hasText: /^31$/ })
  await expect(pill).toBeVisible()
  await expect(dock).toBeHidden()
  await expect(last).toBeInViewport({ ratio: 1 })
  await page.setViewportSize({ width: 1920, height: 900 })
  await expect(dock).toBeVisible()
  await expect(pill).toBeHidden()
  await page.setViewportSize({ width: 1920, height: 680 })
  await expect(pill).toBeVisible()
  await expect(last).toBeInViewport({ ratio: 1 })
  await last.click()
  await page.keyboard.press('Escape')
  await expect(page.locator('.moon-timeline-dock--advanced')).toBeVisible()
  await expect(page.locator('.moon-timeline-dock__date')).toContainText('31')
})

test('la mini-carte reste de jour et les directions astro suivent la frise', { tag: '@nuit' }, async ({ page }) => {
  await page.getByRole('button', { name: 'Afficher la mini-carte', exact: true }).click()
  await expect(page.locator('.map-host.is-docked--mini.is-dock-ready')).toBeVisible()
  const lighting = () => page.evaluate(() => {
    // Simulate a delayed globe update after the dock has set its daylight style.
    window.__astroApplySky()
    const map = window.__astroMap
    return [
      map.getPaintProperty('imagery', 'raster-brightness-max'),
      map.getPaintProperty('imagery-base', 'raster-brightness-max'),
      map.getPaintProperty('hillshade', 'hillshade-illumination-anchor'),
      map.getLayoutProperty('astro-night-shade', 'visibility'),
    ]
  })
  const daylight = [1, 1, 'viewport', 'none']
  expect(await lighting()).toEqual(daylight)
  await page.getByRole('button', { name: 'Agrandir la carte à gauche', exact: true }).click()
  const rays = () => page.evaluate(async () => {
    const data = await window.__astroMap.getSource('astro-dock-rays').getData()
    return data.features.map(f => f.geometry.coordinates)
  })
  await expect.poll(rays).not.toEqual([])
  const before = await rays()
  await page.locator('.moon-preview-timeline__viewport').press('Shift+ArrowRight')
  await expect.poll(rays).not.toEqual(before)
  expect(await lighting()).toEqual(daylight)
})

test('réglages devant la mini-carte et la frise, sortie avec Cadrages', async ({ page }) => {
  const button = name => page.getByRole('button', { name, exact: true })
  await button('Afficher la mini-carte').click()
  await page.locator('[title^="Afficher les tuiles"]').click()
  await expect(page.locator('.map-host.is-docked--mini')).toBeVisible()
  await page.locator('.vf-pano-pop__camera').click()
  await page.locator('.vf-camera-pop__orient').click()
  await button('Réglages timelapse').click()
  await page.locator('[aria-label^="Type de support"]').click()
  await page.getByRole('option', { name: /Tête motorisée/ }).click()
  await page.locator('.vf-tlapse-pop__preview').click({ trial: true })
  await page.setViewportSize({ width: 1536, height: 864 })
  await button('Agrandir la carte à gauche').click()
  await button('Cadrages').click()
  await expect(page.locator('.framings-rail')).toBeVisible()
  await button('Plus d’outils').click()
  await expect(page.locator('.fg-sheet.more button')).toHaveCount(3)
  await button('Plus d’outils').click()
  await page.locator('[title^="Afficher le champ"]').click()
  const shutter = page.locator('.photo-shutter')
  await shutter.click({ trial: true })
  await expect.poll(async () => {
    const box = await shutter.boundingBox()
    return box.y + box.height <= (await page.locator('.moon-timeline-dock').boundingBox()).y
  }).toBe(true)
  await page.setViewportSize({ width: 1401, height: 768 })
  await button('Grille azimutale').click()
  await button('Grille RA/Dec').click()
  await expect(page.locator('.sky-grid-value:visible').first()).toBeVisible()
  await page.screenshot({ path: 'artifacts/ui-fix/grille.jpg' })
  for (const width of [1366, 1280]) {
    await page.setViewportSize({ width, height: 768 })
    await page.locator('.immersive__exit').click({ trial: true })
    await expect.poll(() => page.evaluate(() => {
      const bar = document.querySelector('.immersive__top-bar').getBoundingClientRect()
      const compass = document.querySelector('.moon-preview-bearing-tape').getBoundingClientRect()
      return compass.top > bar.bottom && [...document.querySelectorAll('.sky-grid-value:not([hidden])')]
        .every(el => {
          const box = el.getBoundingClientRect()
          return box.top > compass.bottom || box.right < compass.left || box.left > compass.right
        })
    })).toBe(true)
  }
  await page.setViewportSize({ width: 1401, height: 768 })
  await page.locator('[title^="Afficher les tuiles"]').click()
  await page.locator('.vf-pano-pop__camera').click()
  await page.locator('.vf-camera-pop__orient').click()
  await page.setViewportSize({ width: 1920, height: 1080 })
  await expect(page.locator('.framings-rail')).toBeVisible()
  await page.locator('.immersive__exit').click()
  await expect(page.locator('.spot-save-card__cancel')).toBeVisible()
})
