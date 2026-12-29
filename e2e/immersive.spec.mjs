import { PNG } from 'pngjs'
import { test, expect, openPlanner } from './fixtures.mjs'

test.use({trace:'off'})

test('viseur 3D, placement, éclairage, réouverture et suppression du bivouac', async ({ page, isMobile }, info) => {
  await openPlanner(page)
  await page.waitForFunction(() => !!window.__astroQaApp)
  await page.evaluate(() => window.__astroQaApp.enterImmersive({
    lat: 45.921, lon: 6.142, heightM: 450, bearingDeg: 180, pitchDeg: -14,
    date: '2026-07-14', localHour: 13, flatTerrain: true,
  }))
  await page.waitForFunction(() => window.__astroQaImmersive?.isTerrainReady())
  const catalogue = await page.evaluate(async () => (await import('/src/foreground.ts')).catalogue)
  const gallery = async () => {
    await page.locator('.fg-toggle').click()
    await page.locator('.fg-sheet.more').getByText('Objets 3D').click()
    const models = page.locator('.fg-grid [data-object]')
    await expect.poll(() => models.evaluateAll(items =>
      items.map(item => item.dataset.object).sort())).toEqual([...catalogue].sort())
    await expect(models.locator('img')).toHaveCount(catalogue.length)
  }
  await gallery()
  await expect.poll(() => page.locator('.fg-grid img').evaluateAll(images =>
    images.every(img => img.naturalWidth > 0))).toBe(true)
  const library=page.locator('.fg-sheet.library')
  const search=library.getByRole('searchbox')
  await library.screenshot({path:'artifacts/foreground/'+info.project.name+'-library.png'})
  await search.fill('eolienne')
  await expect(library.locator('[data-object]')).toHaveCount(1)
  await expect(library.locator('[data-object=eolienne]')).toContainText('113,00 m')
  await search.fill('namib')
  await expect(library.locator('[data-object]')).toHaveCount(6)
  await search.fill('xyz')
  await expect(library.getByRole('status')).toBeVisible()
  await search.fill('bivouac')
  const model=isMobile?'ringstind':'bivouac'
  const asset=isMobile?'ringstind':'rondane'
  await page.locator('[data-object='+model+']').click()
  const { width, height } = page.viewportSize()
  if (isMobile) await page.touchscreen.tap(width * 0.45, height * 0.57)
  else await page.mouse.click(width * 0.45, height * 0.57)
  const editor = page.locator('.fg-sheet.editing')
  await expect(editor).toContainText('X Y Z')
  const fabric=editor.locator('input[type=color]')
  await expect(editor.locator('input[max="180"]')).toHaveValue('0')
  await editor.screenshot({path:'artifacts/foreground/'+info.project.name+'-editor.png'})
  await editor.getByRole('button',{name:'Toile #e7b642'}).click()
  await expect(fabric).toHaveValue('#e7b642')
  await expect(editor.getByRole('button',{name:'Toile #e7b642'})).toHaveAttribute('aria-pressed','true')
  await editor.locator('input[max="180"]').fill('-150')
  await fabric.fill('#df6525')
  await editor.getByRole('button', { name: 'Allumé' }).click()
  const temperature = editor.locator('input[max="9000"]')
  await temperature.fill('4300')
  await editor.locator('.fg-done').click()
  await expect(editor).toBeHidden()
  const shot = await page.locator('.immersive__canvas canvas').screenshot({path:'artifacts/foreground/'+asset+'.png'})
  await info.attach('viseur', { body: shot, contentType: 'image/png' })
  const { data } = PNG.sync.read(shot)
  let orange=0
  for(let i=0;i<data.length;i+=4){
    if(data[i]>80&&data[i]>data[i+1]*1.35&&data[i]>data[i+2]*1.7)orange++
  }
  expect(orange).toBeGreaterThan(data.length/4*.01)
  const tones = new Set()
  for (let i = 0; i < data.length; i += 4 * 17) {
    tones.add(Math.round((data[i] + data[i + 1] + data[i + 2]) / 3))
  }
  expect(tones.size, 'Le viseur doit avoir plusieurs niveaux de luminosité').toBeGreaterThan(20)
  await gallery()
  await page.locator('.fg-placed button').click()
  await expect(fabric).toHaveValue('#df6525')
  await editor.getByRole('button',{name:'Origine'}).click()
  await expect(fabric).not.toHaveValue('#df6525')
  await expect(temperature).toHaveValue('4300')
  await expect(editor.getByRole('button', { name: 'Allumé' })).toHaveAttribute('aria-pressed', 'true')
  await editor.getByRole('button', { name: 'Supprimer' }).click()
  await gallery()
  await expect(page.locator('.fg-placed button')).toHaveCount(0)
})
