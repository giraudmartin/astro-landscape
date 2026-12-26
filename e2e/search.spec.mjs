import { test, expect, openPlanner } from './fixtures.mjs'

test('recherche indisponible, reprise au clavier et historique après rechargement', async ({ page }) => {
  await page.route('https://photon.komoot.io/api/**', route => {
    const query = new URL(route.request().url()).searchParams.get('q')
    if (query === 'Annecy') return route.fulfill({ status: 503 })
    return route.fulfill({ json: { features: [{
      type: 'Feature', geometry: { type: 'Point', coordinates: [6.15, 45.9] },
      properties: { name: 'Veyrier', country: 'France', type: 'city' },
    }] } })
  })
  await openPlanner(page)
  const search = page.getByRole('button', { name: 'Rechercher un lieu' })
  const input = page.locator('.map-address-search__input')
  await search.click()
  await input.fill('Annecy')
  await expect(page.getByText('Erreur de recherche', { exact: true })).toBeVisible()
  await input.fill('Veyrier')
  const result = page.getByRole('option', { name: /Veyrier/ })
  await expect(result).toBeVisible()
  await input.press('ArrowDown')
  await expect(result).toHaveAttribute('aria-selected', 'true')
  await input.press('Enter')
  await expect(input).toBeHidden()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await search.click()
  await expect(page.locator('.map-address-search__section-label')).toHaveText('Récents')
  await expect(result).toBeVisible()
})

const framing = {
  id: 'framing', name: 'Voie lactée', lat: 47, lon: 6, spotId: 'gone', spotName: 'Ancien',
  peakUtc: '2026-10-11T19:00:47.000Z', peakLocal: '2026-10-11T21:00:47', localDate: '2026-10-11',
  view: { frameMode: 'dslr', bearingDeg: 220, pitchDeg: 5, focalMm: 35 },
}

test('un cadrage orphelin devient une prise planifiée liée à un nouveau spot', async ({ page }) => {
  await openPlanner(page, { 'personal-framings.v1': [framing] })
  await page.locator('.framings-control button').click()
  await page.locator('.framings-item__edit:not(.library-preview)').click()
  async function choose(field, name) {
    const group = page.locator('[data-field="' + field + '"]')
    await group.locator('button[aria-haspopup]').click()
    await group.getByRole('option', { name, exact: true }).click()
  }
  await choose('attachId', 'Créer un spot ici')
  await page.locator('[name=newSpotName]').fill('Belvédère')
  await choose('status', 'Planifié')
  await page.locator('.framings-form button[type=submit]').click()
  await expect(page.locator('.framings-form')).toBeHidden()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.locator('.my-spots-control__toggle').click()
  await page.locator('.my-spots-row').filter({ hasText: 'Belvédère' }).locator('.spot-framing-count').click()
  await expect(page.locator('.framings-item')).toHaveCount(1)
  await expect(page.locator('.framings-item')).toContainText('Voie lactée')
  await expect(page.locator('.framings-item__planning')).toContainText('Planifié')
})

test('navigation depuis la carte vers un cadrage et retour à la carte', async ({ page, isMobile }) => {
  await openPlanner(page, { 'personal-framings.v1': [framing] })
  const library = page.locator('.framings-control button')
  await library.click()
  await page.locator('.framings-item__row').filter({ hasText: framing.name }).click()
  const canvas = page.locator('.immersive__canvas canvas')
  await expect(canvas).toBeVisible()
  await expect(page.locator('.immersive__loader')).toBeHidden({ timeout: 45_000 })
  await expect(page.locator('.framings-rail')).toBeVisible({ visible: !isMobile })
  await expect(page.locator('[data-frame-lock]')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.moon-timeline-dock__datetime')).toContainText('21:00')
  await page.locator('.immersive__exit').click()
  const quit = page.getByRole('dialog').getByRole('button', { name: 'Quitter', exact: true })
  await expect(quit).toHaveClass(/spot-save-card__delete--solid/)
  await quit.click()
  await expect(canvas).toBeHidden()
  await expect(library).toBeVisible()
  await library.click()
  await expect(page.locator('.framings-item__name')).toHaveText(framing.name)
})
