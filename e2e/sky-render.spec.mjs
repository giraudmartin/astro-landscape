import { test, expect } from './fixtures.mjs'

test('chaque couche du ciel contribue au rendu WebGL', async ({ page, isMobile }, info) => {
  await page.route('**/sky-test', route => route.fulfill({ contentType: 'text/html', body: '<body></body>' }))
  await page.goto('/sky-test')
  const pixels = await page.evaluate(async mobile => {
    const { measureSky } = await import('/e2e/measureSky.mjs')
    return measureSky(mobile)
  }, isMobile)
  await info.attach('pixels modifiés', { body: JSON.stringify(pixels, null, 2), contentType: 'application/json' })
  // Both aspect ratios use 144,000 pixels. Diffuse layers cover large areas,
  // whereas a disc or a trajectory can occupy only a few hundred pixels.
  for (const [layer, count] of Object.entries(pixels)) {
    const minimum = layer.startsWith('immersive') ? 50 : layer.includes('/') ? 10000 : 150
    expect.soft(count, layer).toBeGreaterThan(minimum)
  }
})
