// Measure the WebGL star layer in isolation, without terrain or network access.
import { build } from 'vite'
import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'

const bundle = await build({
  configFile: false,
  plugins: [{
    name: 'trail-test',
    resolveId: id => id === 'trail-test' ? id : null,
    load: id => id === 'trail-test' ? `
      import * as THREE from 'three'
      import { createCelestialVectorLayers } from '/src/celestialVectors.ts'
      import { timelapseStarTrailArcRad } from '/src/timelapse.ts'
      Object.assign(window, { THREE, createCelestialVectorLayers, timelapseStarTrailArcRad })
    ` : null,
  }],
  build: { write: false, rolldownOptions: { input: 'trail-test', output: { format: 'iife' } } },
})
const browser = await chromium.launch({ channel: 'chromium', headless: true })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  await page.addScriptTag({ content: bundle.output[0].code })
  const results = await page.evaluate(() => {
    const { THREE, createCelestialVectorLayers, timelapseStarTrailArcRad } = window
    const renderer = new THREE.WebGLRenderer()
    const scene = new THREE.Scene()
    const stars = createCelestialVectorLayers(100)
    scene.add(stars.root)
    stars.setStarsVisible(true)
    stars.setStarGlow(0)
    // Place a single catalogue star at the celestial equator, facing the camera.
    for (const [layer, count] of [[stars.points, 1], [stars.trails, 2]]) {
      layer.geometry.setDrawRange(0, count)
      for (let i = 0; i < count; i++) {
        layer.geometry.attributes.position.setXYZ(i, 0, 0, -100)
      }
    }
    const gl = renderer.getContext()
    const rows = []
    for (const [w,h,fov] of [[1280,720,30],[390,844,30],[1280,720,5]]) {
      stars.setView(fov)
      renderer.setSize(w,h)
      const camera = new THREE.PerspectiveCamera(fov,w/h,1,200)
      const pixels = new Uint8Array(w*h*4)
      function render(seconds, support = 'fixed') {
        stars.setStarTrailArcRad(timelapseStarTrailArcRad(seconds,support),h)
        renderer.render(scene,camera)
        gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
      }
      function span(seconds, support = 'fixed') {
        render(seconds,support)
        // A 15-minute arc distributes the core over up to 550 pixels.
        const threshold = seconds === 900 && support === 'fixed' ? 1 : 20
        let min = w, max = -1
        for (let i = 0; i < pixels.length; i += 4) {
          if (pixels[i + 1] <= threshold) continue
          const x = (i / 4) % w
          min = Math.min(min, x)
          max = Math.max(max, x)
        }
        return max - min + 1
      }
      rows.push({ w, h, fov, tracked: span(900,'equatorial'), short: span(1), medium: span(120), long: span(900) })
    }
    // At 20 mm on full frame compare an isolated magnitude 5.8 star at
    // several pixel phases. A toggle must not promote invisible stars.
    const h = 1784
    renderer.setSize(128,h)
    const fov = 360/Math.PI * Math.atan(12/20)
    const camera = new THREE.PerspectiveCamera(fov,128/h,1,200)
    stars.setStarGlow(1)
    stars.setView(fov,{depth:2})
    const pixels = new Uint8Array(128*h*4)
    const peaks = []
    for (const phase of [0,.15,.3,.5,.75]) {
      for (const [layer,count] of [[stars.points,1],[stars.trails,2]]) {
        const attrs = layer.geometry.attributes
        const offset = phase*120/h
        for(let i=0;i<count;i++) {
          attrs.position.setXYZ(i,offset,0,-100)
          attrs.aMag.setX(i,5.8)
          attrs.aBrightness.setX(i,.5)
          attrs.aHalo.setX(i,.05)
          attrs.aSize.setX(i,3.88)
        }
        for(const attr of Object.values(attrs)) attr.needsUpdate = true
      }
      function peak(seconds) {
        stars.setStarTrailArcRad(timelapseStarTrailArcRad(seconds,'fixed'),h,fov)
        renderer.render(scene,camera)
        gl.readPixels(0,0,128,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
        let value=0
        for(let i=1;i<pixels.length;i+=4) value=Math.max(value,pixels[i])
        return value
      }
      peaks.push({phase,still:peak(0),trail:peak(25)})
    }
    stars.dispose()
    renderer.dispose()
    return {rows,peaks}
  })
  console.table(results.rows)
  console.table(results.peaks)
  assert.deepEqual(errors, [])
  assert(results.peaks.some(p=>p.still>20))
  assert(results.peaks.some(p=>p.still<10))
  for (const p of results.peaks) assert(p.trail <= p.still+1)
  for (const row of results.rows) {
    assert(row.tracked > 0)
    if (row.fov === 30) assert.equal(row.short, row.tracked)
    assert(row.long > row.medium && row.medium > row.short)
    // Independent stereographic projection of both ends of a sidereal arc.
    for (const [seconds, measured] of [[120, row.medium], [900, row.long]]) {
      const angle = seconds * 2 * Math.PI / 86164.0905
      const expected = 2 * row.h * Math.tan(angle / 4) / Math.tan(row.fov * Math.PI / 360)
      assert(Math.abs(measured - expected) <= 1, `${measured}px vs ${expected}px`)
    }
  }
} finally {
  await browser.close()
}
