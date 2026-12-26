import { expect, test } from '@playwright/test'

test('satellite auto softens vivid terrain without changing neutral pixels or recompiling', async ({ page }) => {
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  await page.route('**/satellite-test', route => route.fulfill({ contentType: 'text/html', body: '<body></body>' }))
  await page.goto('/satellite-test')
  const result = await page.evaluate(async () => {
    const { attachSatelliteCorrection, sampleSatellite } = await import('/src/satelliteCorrection.ts')
    const T = await import('/node_modules/three/build/three.module.js')
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1024
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#888888'
    ctx.fillRect(0, 0, 1024, 1024)
    const neutral = sampleSatellite(canvas).saturation
    ctx.fillStyle = '#29ec32'
    ctx.fillRect(0, 0, 512, 1024)
    const start = performance.now()
    const amount = 1 - sampleSatellite(canvas).saturation
    const sampleMs = performance.now() - start
    const renderer = new T.WebGLRenderer()
    renderer.setSize(2, 1)
    const scene = new T.Scene()
    const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 3)
    camera.position.z = 1
    const map = new T.CanvasTexture(canvas)
    // Keep the two swatches separate even on the 2 × 1 render target.
    map.generateMipmaps = false
    map.minFilter = T.NearestFilter
    map.colorSpace = T.SRGBColorSpace
    const material = new T.MeshBasicMaterial({ map })
    attachSatelliteCorrection(material)
    scene.add(new T.Mesh(new T.PlaneGeometry(2, 2), material))
    function render(value) {
      material.userData.satelliteCorrection.value = value
      renderer.render(scene, camera)
      const gl = renderer.getContext()
      const pixels = new Uint8Array(8)
      gl.readPixels(0, 0, 2, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
      return [...pixels]
    }
    const before = render(0), after = render(amount), off = render(0)
    return { before, after, off, neutral, amount, sampleMs, programs: renderer.info.programs.length }
  })
  console.log(result)
  expect(errors).toEqual([])
  expect(result.neutral).toBe(1)
  expect(result.amount).toBeCloseTo(0.12)
  expect(result.after[0]).toBeGreaterThan(result.before[0])
  expect(result.after[1]).toBeLessThan(result.before[1])
  expect(result.after.slice(4)).toEqual(result.before.slice(4))
  expect(result.off).toEqual(result.before)
  expect(result.programs).toBe(1)
})


import { test as plannerTest, seedPlanner } from './fixtures.mjs'

plannerTest('Auto locks landscape controls and restores the manual settings', async ({page}) => {
  await seedPlanner(page)
  await page.goto('/?at=45.9701,6.8866&h=18&az=178&pitch=-10&fov=85&t=2026-09-22T17:56Z', { waitUntil: 'commit' })
  await page.locator('[data-tour-anchor=vf-scene]:visible').first().click({timeout:60000})
  await page.getByRole('menuitem').filter({hasText:'Paysage'}).click()
  const auto = page.getByRole('checkbox', {name:'Correction automatique'})
  const adjustments = page.locator('.vf-landscape-adjustments')
  const sliders = adjustments.getByRole('slider')
  const reset = adjustments.getByRole('button')
  await expect(auto).toBeChecked()
  await expect(sliders).toHaveCount(5)
  for (const slider of await sliders.all()) await expect(slider).toBeDisabled()
  await expect(reset).toBeDisabled()
  await auto.uncheck()
  await sliders.first().fill('0.64')
  await sliders.last().fill('-0.55')
  await auto.check()
  await expect(sliders.first()).toBeDisabled()
  await auto.uncheck()
  await expect(sliders.first()).toHaveValue('0.64')
  await expect(sliders.last()).toHaveValue('-0.55')
  await reset.click()
  await expect(sliders.first()).toHaveValue('1')
  await expect(sliders.last()).toHaveValue('0')
})
