// Run against the dev server with node scripts/qa-pano-strip.mjs [URL] [capture directory].
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from '@playwright/test'
import { PNG } from 'pngjs'

const url = process.argv[2] ?? 'http://127.0.0.1:5180'
const out = process.argv[3]
const azimuths = [121, 150, 179]
const altitudes = [70, 40, 15, 2, -5, -25]
const failures = []
const rad = Math.PI / 180

// Compare the same angular patch in both projections. A fixed pixel patch
// would cover different angles, especially at +70° in the cylindrical view.
function rgb(image, project) {
  const values = [[], [], []]
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const [x, y] = project(dx * 0.75 * rad, dy * 0.75 * rad)
      assert(x >= 0 && x < image.width - 1 && y >= 0 && y < image.height - 1, 'Probe outside viewport')
      const i = 4 * (Math.round(y) * image.width + Math.round(x))
      values.forEach((v, c) => v.push(image.data[i + c]))
    }
  }
  return values.map(v => v.sort((a, b) => a - b)[12])
}

async function settle(page) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() =>
    requestAnimationFrame(() => requestAnimationFrame(resolve)))))
}

const browser = await chromium.launch({ channel: 'chromium', headless: true })
try {
  if (out) await mkdir(out, { recursive: true })
  for (const [name, width, height] of [
    ['desktop', 1536, 932], ['phone', 390, 844], ['laptop', 1280, 800], ['tablet', 820, 1024],
  ]) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1,
      locale: 'en', isMobile: name === 'phone', hasTouch: name === 'phone' })
    const shaderErrors = []
    page.on('console', message => {
      if (/Shader Error|VALIDATE_STATUS|GL_INVALID_OPERATION/.test(message.text())) {
        shaderErrors.push(message.text())
      }
    })
    await page.addInitScript(() => {
      for (const key of ['onboarding-intro-seen-v1', 'onboarding-tour-seen-v1',
        'onboarding-immersive-tour-seen-v2', 'onboarding-seeded-v1', 'phone-terrain-low-v1']) {
        localStorage.setItem('astro-landscape.' + key, '1')
      }
      localStorage.setItem('astro-landscape.settings.v1', JSON.stringify({
        locale: 'en', immersive: { terrainQuality: 'low', terrainQualityChosen: true },
      }))
    })
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => window.__astroQaApp)
    await page.evaluate(() => window.__astroQaApp.enterImmersive({
      lat: 45.9813, lon: 6.8878, heightM: 2352, bearingDeg: 150, pitchDeg: 2,
      date: '2025-06-15', localHour: 23.5,
    }))
    await page.waitForFunction(() => window.__astroQaImmersive?.isTerrainReady(), null,
      { timeout: 300000 })
    await page.evaluate(() => window.__astroQaImmersive.setProjection('rectilinear'))
    await settle(page)
    const canvas = page.locator('.immersive__canvas canvas').first()
    const clean = { style: '* { visibility:hidden !important } .immersive__canvas canvas { visibility:visible !important }' }
    // Both cameras now draw the catalogue at display resolution.
    const referenceFov = 80
    const refs = new Map()
    for (const az of azimuths) {
      for (const alt of altitudes) {
        await page.evaluate(([a, h, fov]) => {
          window.__astroQaImmersive.setLook(a, h)
          window.__astroQaImmersive.setStageFov(fov)
        }, [az, alt, referenceFov])
        await settle(page)
        const box = await canvas.boundingBox()
        const f = box.height / (2 * Math.tan(referenceFov * rad / 2))
        const size = 2 * Math.ceil(f * Math.tan(3 * rad)) + 1
        const clip = { x: Math.floor(box.x + (box.width - size) / 2),
          y: Math.floor(box.y + (box.height - size) / 2), width: size, height: size }
        const patch = PNG.sync.read(await page.screenshot({ ...clean, clip }))
        const pitch = alt * rad
        refs.set([az, alt].join(), rgb(patch, (da, dh) => {
          const h = pitch + dh
          const forward = Math.sin(h) * Math.sin(pitch) + Math.cos(h) * Math.cos(da) * Math.cos(pitch)
          const up = Math.sin(h) * Math.cos(pitch) - Math.cos(h) * Math.cos(da) * Math.sin(pitch)
          return [box.x + box.width / 2 - clip.x - 0.5 + f * Math.cos(h) * Math.sin(da) / forward,
            box.y + box.height / 2 - clip.y - 0.5 - f * up / forward]
        }))
      }
    }
    await page.evaluate(() => window.__astroQaImmersive.setLook(150, 2))
    await settle(page)
    await page.getByRole('button', { name: 'Show the panorama strip' }).evaluate(el => el.click())
    await page.waitForFunction(() => document.querySelector('.pano-strip-alt') &&
      window.__astroQaImmersive.getPerf().snapshot().keepAwake === '', null, { timeout: 120000 })
    // Drag up to expose the ground on wide screens. On tall screens the full height fits.
    const offset = await page.evaluate(() => {
      const row = deg => {
        const tick = Array.from(document.querySelectorAll('.pano-strip-alt')).find(e =>
          e.textContent === deg + '°' && e.style.display !== 'none')
        return new DOMMatrix(tick.style.transform).m42
      }
      const tan = deg => Math.tan(deg * Math.PI / 180)
      const scale = (row(40) - row(60)) / (tan(60) - tan(40))
      const horizon = row(40) + scale * tan(40)
      const target = (document.querySelector('.immersive__canvas').clientHeight +
        scale * (tan(72) + tan(-27))) / 2
      return Math.min(0, target - horizon)
    })
    await page.mouse.move(width / 2, height * 0.72)
    await page.mouse.down()
    await page.mouse.move(width / 2, height * 0.72 + offset, { steps: 4 })
    await page.mouse.up()
    await settle(page)
    if (out) await page.screenshot({ path: path.join(out, name + '.png') })
    const image = PNG.sync.read(await canvas.screenshot({
      ...clean, path: out ? path.join(out, name + '-canvas.png') : undefined,
    }))
    // Use the rendered axis ticks as independent registration of the displayed view.
    const axis = await page.evaluate(() => {
      const position = (selector, label) => {
        const el = Array.from(document.querySelectorAll(selector)).find(e =>
          e.textContent === label && e.style.display !== 'none')
        if (!el) throw new Error('Missing axis tick ' + label)
        return new DOMMatrix(el.style.transform)
      }
      return { x: position('.pano-strip-tick', '150°').m41,
        x120: position('.pano-strip-tick', '120°').m41,
        y: position('.pano-strip-alt', '0°').m42,
        y10: position('.pano-strip-alt', '10°').m42 }
    })
    for (const az of azimuths) {
      for (const alt of altitudes) {
        const actual = rgb(image, (da, dh) => [
          axis.x + (az - 150 + da / rad) * (axis.x - axis.x120) / 30 - 0.5,
          axis.y + Math.tan(alt * rad + dh) * (axis.y10 - axis.y) / Math.tan(10 * rad) - 0.5,
        ])
        const expected = refs.get([az, alt].join())
        if (actual.some((v, c) => Math.abs(v - expected[c]) > 4 + expected[c] * 0.12)) {
          failures.push({ name, az, alt, actual, expected })
        }
      }
    }
    // Change the playhead with the strip still open. A frozen master used to
    // keep the night sky indefinitely even though the clock had changed.
    // Probe the lower sky in the centre slice, where the preview starts.
    const probe = { x: axis.x, y: axis.y + Math.tan(30 * rad) * (axis.y10 - axis.y) / Math.tan(10 * rad) }
    const before = image.data[4 * (Math.round(probe.y) * image.width + Math.round(probe.x)) + 1]
    const start = Date.now()
    await page.evaluate(() => window.__astroQaApp.setPlayheadUtcMs(Date.UTC(2025, 5, 15, 12)))
    await page.waitForFunction(() => window.__astroQaImmersive.getPerf().snapshot().keepAwake === 'strip',
      null, { timeout: 5000 })
    await page.waitForFunction(({ x, y, before }) => {
      const canvas = document.querySelector('.immersive__canvas canvas')
      const gl = canvas.getContext('webgl2')
      const pixel = new Uint8Array(4)
      gl.readPixels(Math.floor(x * canvas.width / canvas.clientWidth),
        canvas.height - 1 - Math.floor(y * canvas.height / canvas.clientHeight),
        1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
      return pixel[1] > before + 30
    }, { ...probe, before }, { timeout: 5000, polling: 'raf' })
    console.log(name, 'visible sky response (ms)', Date.now() - start)
    await page.waitForFunction(() => window.__astroQaImmersive.getPerf().snapshot().keepAwake === '',
      null, { timeout: 25000 })
    const daylight = PNG.sync.read(await canvas.screenshot(clean))
    let brighter = 0
    for (let y = 10; y < image.height / 2; y += 12) {
      for (let x = 10; x < image.width; x += 12) {
        const green = 4 * (y * image.width + x) + 1
        if (daylight.data[green] - image.data[green] > 30) brighter++
      }
    }
    assert(brighter > image.width * image.height / 1000, 'Timeline did not relight the open strip')
    assert.deepEqual(shaderErrors, [], 'WebGL shader errors')
    await page.close()
  }
} finally {
  await browser.close()
}
assert.equal(failures.length, 0, 'Panorama pixels differ from the rectilinear camera: ' + JSON.stringify(failures))
