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
        console.error(message.text().slice(-1800))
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
    const modes = page.locator('.vf-capture-capsule__mode')
    const openPano = async () => {
      if (!(await modes.last().isVisible())) await page.locator('.vf-capture-capsule__gear').click()
      await modes.filter({ hasText: 'Pano' }).click()
    }
    await openPano()
    const panel = page.locator('.vf-pano-pop:visible')
    assert.equal(await panel.getByRole('button', { name: '3D', exact: true }).getAttribute('aria-pressed'), 'true')
    const stripChoice = panel.getByRole('button', { name: 'Strip', exact: true })
    await stripChoice.click()
    assert.equal(await stripChoice.getAttribute('aria-pressed'), 'true')
    if (name === 'phone') assert((await stripChoice.boundingBox()).height >= 44)

    await page.waitForFunction(() => window.__astroQaImmersive.getStripView() &&
      window.__astroQaImmersive.getPerf().snapshot().keepAwake === '', null, { timeout: 120000 })
    const selectProjection = async p => {
      await panel.locator('.moon-preview-select-trigger').click()
      await panel.getByRole('option', { name: p, exact: true }).click()
      await page.waitForFunction(p => window.__astroQaImmersive.getStripView()?.projection === p, p.toLowerCase())
      await settle(page)
    }
    assert.equal(await page.evaluate(() => window.__astroQaImmersive.getStripView().projection), 'mercator')
    for (const p of ['Mercator', 'Equirectangular', 'Rectilinear', 'Panini', 'Stereographic']) {
      if (p !== 'Mercator') await selectProjection(p)
      await panel.locator('.vf-camera-pop__close').click()
      // Compare at the opening scale: at phone overview scale 25 angular
      // samples can land on one screen-space star sprite.
      const projected = await page.evaluate(async ({ azimuths, altitudes, width, height }) => {
        const { projectSky } = await import('/src/panoProjection.ts')
        const view = window.__astroQaImmersive.getStripView()
        return azimuths.flatMap(az => altitudes.map(alt => {
          const points = []
          for (let dy=-2; dy<=2; dy++) for (let dx=-2; dx<=2; dx++)
            points.push(projectSky(view,width,height,az+dx*0.75,alt+dy*0.75))
          return { az, alt, points }
        }))
      }, { azimuths, altitudes, width, height })
      const shot = PNG.sync.read(await canvas.screenshot(clean))
      let probes = 0
      for (const { az, alt, points } of projected) {
        if (!points.every(q => q.visible && q.x >= 1 && q.x < width-1 && q.y >= 1 && q.y < height-1)) continue
        let i=0
        const actual = rgb(shot, () => { const q = points[i++]; return [q.x-0.5,q.y-0.5] })
        const expected = refs.get([az,alt].join())
        if (actual.some((v,c) => Math.abs(v-expected[c]) > 5+expected[c]*0.15))
          failures.push({ name, projection:p, az, alt, actual, expected })
        probes++
      }
      assert(probes > 0, 'No visible reference direction in ' + p)
      // Frame a broad field at every viewport size, including portrait phones.
      const halfWidth = p === 'Rectilinear' ? Math.tan(62.5*rad)
        : p === 'Panini' ? 2*Math.tan(43.75*rad)
        : p === 'Stereographic' ? 2*Math.tan(65*rad) : 140*rad
      const targetScale = width*rad/(2*halfWidth)
      const scale = await page.evaluate(() => window.__astroQaImmersive.getStripView().pxPerDeg)
      await page.mouse.move(width/2,height/2)
      const steps = Math.max(0, Math.round(Math.log(scale/targetScale)/Math.log(1.12)))
      for (let k=0; k<steps; k++) await page.mouse.wheel(0,100)
      await settle(page)
      if (out) await page.screenshot({path: path.join(out, name + '-' + p.toLowerCase() + '.png')})
      if (p === 'Rectilinear') {
        await page.mouse.move(width/2,height/2)
        for (let i=0; i<25; i++) await page.mouse.wheel(0,-100)
        await page.locator('.pano-resolution-hint').waitFor()
        await page.waitForTimeout(250)
      }
      assert.deepEqual(shaderErrors, [])
      await openPano()
    }
    await selectProjection('Cylindrical')
    await panel.locator('.vf-camera-pop__close').click()
    const readMap = () => page.evaluate(async () =>
      window.__astroQaImmersive.getMapView())
    const aimMap = az => page.evaluate(async yaw =>
      window.__astroQaImmersive.setMapYaw(yaw), az)
    await aimMap(210)
    await page.waitForFunction(() => window.__astroQaImmersive.getStripView().centerAzDeg === 210)
    await page.locator('.moon-preview-bearing-tape__readout').filter({ hasText: /210°/ }).waitFor({ state: 'attached' })

    await page.mouse.move(width / 2, height / 2)
    await page.mouse.down()
    await page.mouse.move(width / 2 + 60, height / 2)
    await page.mouse.up()
    await page.waitForFunction(async () => {
      const map = window.__astroQaImmersive.getMapView()
      const v = window.__astroQaImmersive.getStripView()
      return v.centerAzDeg !== 210 && Math.abs(map.yawDeg - v.centerAzDeg) < 0.1
    })
    assert((await readMap()).cylindrical)
    await aimMap(150)
    await settle(page)
    await page.mouse.move(width / 2, height / 2)
    const initialScale = await page.evaluate(() => window.__astroQaImmersive.getStripView().pxPerDeg)
    const steps = Math.ceil(Math.log(initialScale * 360 / width) / Math.log(1.12))
    for (let i = 0; i < steps; i++) await page.mouse.wheel(0, 100)
    await settle(page)
    const v = await page.evaluate(() => window.__astroQaImmersive.getStripView())
    const scale = v.pxPerDeg / rad
    const target = (height + scale * (Math.tan(72 * rad) + Math.tan(-27 * rad))) / 2
    const offset = target - (height * (0.5 + v.originShift) + scale * v.centerTan)
    await page.mouse.move(width / 2, height * 0.72)
    await page.mouse.down()
    await page.mouse.move(width / 2, height * 0.72 + offset, { steps: 4 })
    await page.mouse.up()
    await settle(page)
    if (out) await page.screenshot({ path: path.join(out, name + '.png') })
    const image = PNG.sync.read(await canvas.screenshot({
      ...clean, path: out ? path.join(out, name + '-canvas.png') : undefined,
    }))
    const view = await page.evaluate(() => window.__astroQaImmersive.getStripView())
    const x = width / 2 + (150 - view.centerAzDeg) * view.pxPerDeg
    const y = height * (0.5 + view.originShift) + view.centerTan * view.pxPerDeg / rad
    const axis = { x, y, x120: x - 30 * view.pxPerDeg, y10: y - Math.tan(10 * rad) * view.pxPerDeg / rad }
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
    await page.mouse.move(width / 2, height / 2)
    for (let i = 0; i < 25; i++) await page.mouse.wheel(0, 100)
    await settle(page)
    const overview = PNG.sync.read(await canvas.screenshot(clean))
    const overviewView = await page.evaluate(() => window.__astroQaImmersive.getStripView())
    const sideMargin = (width - 360 * overviewView.pxPerDeg) / 2
    assert(sideMargin >= width / 5, 'Expected black margins at minimum zoom')
    for (let y = 5; y < height; y += 13) {
      for (let x = 5; x < sideMargin - 2; x += 17) {
        for (const sampleX of [x, width - x - 1]) {
          const pixel = (y * width + sampleX) * 4
          assert(overview.data.subarray(pixel, pixel + 3).every(c => c === 0), 'Repeated image outside the strip')
        }
      }
    }
    for (const mode of ['off', 'dslr', 'timelapse']) {
      if (!(await modes.last().isVisible())) await page.locator('.vf-capture-capsule__gear').click()
      if (mode === 'timelapse') await page.locator('.vf-capture-capsule__timelapse').click()
      else await modes.nth(mode === 'off' ? 0 : 1).click()
      await page.waitForFunction(() => !window.__astroQaImmersive.getStripView() &&
        !new URLSearchParams(location.search).has('strip'))
      assert.equal(await stripChoice.count(), 0)
      await openPano()
      assert.equal(await stripChoice.getAttribute('aria-pressed'), 'true')
      await page.waitForFunction(() => new URLSearchParams(location.search).get('mode') === 'pano' &&
        new URLSearchParams(location.search).get('strip') === '1')
      await panel.locator('.vf-camera-pop__close').click()
    }
    await page.close()
  }
} finally {
  await browser.close()
}
assert.equal(failures.length, 0, 'Panorama pixels differ from the rectilinear camera: ' + JSON.stringify(failures))
