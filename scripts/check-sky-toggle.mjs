/** Offline regression for sky brightness when switching the Milky Way. */
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from '@playwright/test'
import { build } from 'vite'

const entry = 'sky-toggle-fixture'
const { output } = await build({
  configFile: false,
  logLevel: 'error',
  plugins: [{
    name: entry,
    resolveId: id => id === entry ? id : null,
    load: id => id === entry ? `
      import * as THREE from 'three'
      import { autoAirglow } from '/src/skyLighting.ts'
      window.autoGlow = autoAirglow(1)
      import { createNightSky } from '/src/nightSky.ts'
      import { createAstroSkyDome, updateAstroSkyDome } from '/src/skyDome.ts'
      import { applyStageProjection, setStageProjection } from '/src/stelProjector.ts'
      window.fixture = { THREE, createNightSky, createAstroSkyDome, updateAstroSkyDome,
        applyStageProjection, setStageProjection }
    ` : null,
  }],
  build: { write: false, rollupOptions: { input: entry, output: { format: 'iife' } } },
})
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  await page.route('**/*', route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<body style="margin:0">' })
    if (/^\/sky\/tiles\/(manifest\.json|milkyway(-eye)?\/z\d+\/\d+_\d+\.exr)$/.test(path)) {
      return route.fulfill({ path: 'public' + path })
    }
    return route.abort()
  })
  await page.goto('http://localhost/')
  await page.addScriptTag({ content: output[0].code })
  await mkdir('artifacts/sky-toggle', { recursive: true })
  for (const [width, height] of [[720, 600], [390, 700]]) {
    await page.setViewportSize({ width, height })
    const metrics = await page.evaluate(async ({ width, height }) => {
      const { THREE, createNightSky, createAstroSkyDome, updateAstroSkyDome,
        applyStageProjection, setStageProjection } = window.fixture
      const renderer = new THREE.WebGLRenderer({ logarithmicDepthBuffer: true })
      renderer.setSize(width, height)
      document.body.replaceChildren(renderer.domElement)
      const scene = new THREE.Scene()
      const camera = new THREE.PerspectiveCamera(60, width / height, 0.1, 1e6)
      camera.rotation.x = Math.PI / 2
      setStageProjection('stereographic')
      applyStageProjection(camera, 195)
      const sky = createAstroSkyDome()
      const night = createNightSky({ mobile: width < 500 })
      scene.add(sky.mesh, sky.zodiacalMesh, night.root)
      const update = (showMilkyWay, moonDirection, nakedEye = false) => night.update({
        nakedEye,
        moonDirection, moonStrength: moonDirection ? 1 : 0,
        camera, showMilkyWay, utcMs: Date.UTC(2026, 11, 10, 23, 41),
        lat: 30, lon: 0, elevationM: 567, sunAltitudeDeg: -25, drawingHeight: height,
      })
      for (let i = 0; i < 150; i++) {
        update(true)
        if (night.root.getObjectByName('tile:0/0/0') && night.root.getObjectByName('tile:0/1/0')) break
        await new Promise(resolve => setTimeout(resolve, 50))
      }
      update(true, undefined, true)
      const eyeTiles = night.root.getObjectByName('nasaSkyTiles:milkyway-eye')
      for (let i = 0; i < 100 && eyeTiles.children.length < 2; i++) {
        await new Promise(resolve => setTimeout(resolve, 50))
      }
      if (eyeTiles.children.length !== 2) throw new Error('Missing diffuse Milky Way tiles')
      const gl = renderer.getContext()
      function render(visible, glow, zodiacalAmount, profile = {}, moonDirection) {
        update(visible, moonDirection, profile.nakedEye)
        updateAstroSkyDome(sky, {
          nakedEye: profile.nakedEye,
          sunAltitudeDeg: -25, sunDirection: new THREE.Vector3(0, -0.423, -0.906),
          eyeElevationMslM: 567, eclipticPole: new THREE.Vector3(1, 0, 0),
          ...glow, zodiacalAmount,
        })
        renderer.render(scene, camera)
        const pixels = new Uint8Array(width * height * 4)
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
        return pixels
      }
      // Compare the green-channel increment of each glow, excluding clipped pixels.
      const off = render(false, 0, 0)
      const on = render(true, 0, 0)
      const green = render(false, { airglowGreen: 0.4 }, 0)
      const red = render(false, { airglowRed: 0.4 }, 0)
      const both = render(false, { airglowGreen: 0.4, airglowRed: 0.4 }, 0)
      const gains = pixels => {
        let r = 0, g = 0
        for (let i = 0; i < pixels.length; i += 4) {
          r += pixels[i] - off[i]
          g += pixels[i + 1] - off[i + 1]
        }
        return { r, g }
      }
      const a = gains(green), b = gains(red), c = gains(both)
      if (!(a.g > a.r && b.r > b.g && c.g > a.g && c.r > b.r)) {
        throw new Error('Airglow channels failed to render independently or together')
      }
      // Static sky: a round trip through naked-eye mode must restore every pixel.
      const original = render(true, window.autoGlow, 0.4)
      const eye = render(true, window.autoGlow, 0.4, { ...window.autoGlow, nakedEye: true })
      const restored = render(true, window.autoGlow, 0.4)
      if (!eye.some((v, i) => v !== original[i]) || !restored.every((v, i) => v === original[i])) {
        throw new Error('Naked-eye preview failed to change or restore the sky')
      }
      let galaxy = 0
      for (let i = 1; i < on.length; i += 4) galaxy += Math.abs(on[i] - off[i])
      const check = (ag, zl) => {
        const a = render(false, ag, zl)
        const b = render(true, ag, zl)
        let signal = 0, error = 0
        for (let i = 1; i < a.length; i += 4) {
          if (a[i] >= 254 || b[i] >= 254) continue
          signal += Math.abs(a[i] - off[i])
          error += Math.abs((a[i] - off[i]) - (b[i] - on[i]))
        }
        return { signal, relativeError: error / signal }
      }
      window.captureSky = visible => {
        if (visible === 'before') render(true, { airglowGreen: 0.135, airglowRed: 0.065, airglowWaves: 0.55 }, 0)
        else render(visible, window.autoGlow, 0)
      }
      // Isolate the additive Milky Way tiles from stars and the sky veil.
      // Move the Moon across the zenith, sampling the same right-hand sky patch.
      const band = x => {
        const dir = new THREE.Vector3(x, 0.5, 0).normalize()
        const a = render(false, 0, 0, undefined, dir)
        const b = render(true, 0, 0, undefined, dir)
        let sum = 0
        for (let y = Math.floor(height * 0.35); y < height * 0.65; y++) {
          for (let col = Math.floor(width * 0.75); col < width; col++) {
            const i = (y * width + col) * 4 + 1
            sum += b[i] - a[i]
          }
        }
        return sum
      }
      return { galaxy, nearMoon: band(1), farMoon: band(-1),
        airglow: check(window.autoGlow, 0), zodiacal: check(0, 0.45) }
    }, { width, height })
    console.log(width, metrics, errors)
    for (const visible of ['before', true, false]) {
      await page.evaluate(v => window.captureSky(v), visible)
      await page.screenshot({ path: `artifacts/sky-toggle/${width}-${visible}.png` })
    }
    assert.deepEqual(errors, [])
    assert.ok(metrics.galaxy > 0)
    assert.ok(metrics.farMoon > metrics.nearMoon && metrics.nearMoon > 0)
    for (const glow of [metrics.airglow, metrics.zodiacal]) {
      assert.ok(glow.signal > 0 && glow.relativeError < 0.01)
    }
  }
} finally {
  await browser.close()
}
