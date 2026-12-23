/** Offline WebGL regressions for terrain refinement and near-plane clipping. */
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from '@playwright/test'
import { build } from 'vite'

const entry = 'terrain-clip-fixture'
const { output } = await build({
  logLevel: 'error',
  plugins: [{
    name: entry,
    resolveId: id => id === entry ? id : null,
    load: id => id === entry ? `
      import * as THREE from 'three'
      import * as projector from '/src/stelProjector.ts'
      import { RENDER_DIAG_DEFAULTS } from '/src/renderDiagnostic.ts'
      import { createAdaptiveRefine } from '/src/localTerrainMesh.ts'
      window.fixture = { THREE, projector, createAdaptiveRefine, defaults: RENDER_DIAG_DEFAULTS }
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
  await page.addScriptTag({ content: output[0].code })
  await mkdir('artifacts/terrain', { recursive: true })
  // Render once before the first split, as happens while a pan delays refinement.
  const adaptive = await page.evaluate(async () => {
    const { THREE, projector, defaults, createAdaptiveRefine } = window.fixture
    const width = 940, height = 942
    const renderer = new THREE.WebGLRenderer({ logarithmicDepthBuffer: true })
    renderer.setSize(width, height)
    renderer.setClearColor(0x353336)
    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(60, width / height, defaults.cameraNearM, defaults.cameraFarM)
    camera.position.y = 1.7
    camera.rotation.set(-31.3 * Math.PI / 180, -201.3 * Math.PI / 180, 0, 'YXZ')
    projector.applyStageProjection(camera, 123.7)
    // Isolate one foreground cell in the reported 26.72902, 5.31497 view.
    const grid = new THREE.PlaneGeometry(0.8, 0.8, 1, 1)
      .rotateX(-Math.PI / 2).translate(-0.4, 0, 3)
    const material = new THREE.MeshBasicMaterial({ color: 0x806327 })
    projector.attachStelProjector(material, { terrainSafe: true })
    const mesh = new THREE.Mesh(grid, material)
    mesh.frustumCulled = false
    scene.add(mesh)
    const refine = await createAdaptiveRefine(mesh, 20)
    const gl = renderer.getContext()
    // Sample the interior only. Subdivision can move the projected edges.
    const pixels = new Uint8Array(32 * 16 * 4)
    const draw = () => {
      renderer.render(scene, camera)
      gl.readPixels(375, 468, 32, 16, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
      let holes = 0
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] < 100) holes++
      }
      return holes
    }
    const before = draw()
    let worst = 0, added = 0, png
    for (let i = 0; i < 32; i++) {
      const pending = refine.adapt(0, 1.7, 0)
      added += refine.lastAdded()
      const holes = draw()
      if (!png || holes > worst) png = renderer.domElement.toDataURL()
      worst = Math.max(worst, holes)
      if (!pending) break
    }
    refine.dispose()
    renderer.dispose()
    return { before, worst, added, png }
  })
  const { png, ...metrics } = adaptive
  console.log(metrics)
  await writeFile('artifacts/terrain/adaptive.png', Buffer.from(png.split(',')[1], 'base64'))
  assert.ok(metrics.added > 0)
  assert.equal(metrics.before, 0)
  assert.equal(metrics.worst, 0)

  // Cross coarse cells at the maximum walking step (40 m/s, 100 ms).
  // On flat ground the two sample bands must stay entirely below / above the horizon.
  const walk = await page.evaluate(async () => {
    const { THREE, projector, defaults, createAdaptiveRefine } = window.fixture
    const renderer = new THREE.WebGLRenderer({ logarithmicDepthBuffer: true })
    renderer.setSize(940, 942)
    renderer.setClearColor(0x353336)
    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(60, 940 / 942, defaults.cameraNearM, defaults.cameraFarM)
    projector.applyStageProjection(camera, 123.7)
    const grid = new THREE.PlaneGeometry(600, 600, 26, 26).rotateX(-Math.PI / 2)
    const material = new THREE.MeshBasicMaterial({ color: 0x806327 })
    projector.attachStelProjector(material, { terrainSafe: true })
    const mesh = new THREE.Mesh(grid, material)
    mesh.frustumCulled = false
    scene.add(mesh)
    // Keep the horizon inside the gap between the two pixel probes.
    const refine = await createAdaptiveRefine(mesh, 300,
      (x, north) => 0.3 * Math.sin(x / 20) * Math.cos(north / 18))
    const gl = renderer.getContext()
    const pixels = new Uint8Array(900 * 500 * 4)
    const check = (pitch, y, expectGround) => {
      camera.rotation.set(pitch * Math.PI / 180, -201.3 * Math.PI / 180, 0, 'YXZ')
      renderer.render(scene, camera)
      gl.readPixels(20, y, 900, 500, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
      let wrong = 0
      for (let i = 0; i < pixels.length; i += 4) {
        if ((pixels[i] > 100) !== expectGround) wrong++
      }
      return wrong
    }
    let holes = 0, stray = 0
    for (let i = 0; i < 32; i++) {
      const x = -i * 1.5, z = i * 3.7
      const ground = refine.surfaceY(x, -z)
      if (!Number.isFinite(ground)) throw new Error('Missing ground under tripod')
      camera.position.set(x, ground + 1.7, z)
      refine.adapt(x, camera.position.y, z)
      if (Math.abs(refine.surfaceY(x, -z) - ground) > 0.0001) throw new Error('Ground moved under tripod')
      holes = Math.max(holes, check(-31.3, 10, true))
      stray = Math.max(stray, check(20, 390, false))
    }
    const patch = mesh.children.find(child => child.name === 'local-terrain-patch')
    const positions = patch.geometry.getAttribute('position')
    if (!positions.array.some((v, i) => i % 3 === 1 && Math.abs(v) > 0.001)) {
      throw new Error('No relief transition exercised')
    }
    refine.dispose()
    renderer.dispose()
    return { holes, stray }
  })
  console.log(walk)
  assert.deepEqual(walk, { holes: 0, stray: 0 })

  for (const [width, height] of [[800, 450], [360, 640]]) {
    const frames = await page.evaluate(({ width, height }) => {
      const { THREE, projector, defaults } = window.fixture
      const renderer = new THREE.WebGLRenderer({ logarithmicDepthBuffer: true })
      renderer.setSize(width, height)
      renderer.setClearColor(0x64caff)
      const scene = new THREE.Scene()
      const camera = new THREE.PerspectiveCamera(60, width / height, defaults.cameraNearM, defaults.cameraFarM)
      camera.position.y = 1
      camera.rotation.x = -Math.PI / 3
      // Local origin, facing north. A 3:1 rise capped 35 cm below the eye
      // as in localTerrainMesh's foreground vertex shader.
      const grid = new THREE.PlaneGeometry(10, 10, 200, 200).rotateX(-Math.PI / 2)
      const pos = grid.attributes.position
      for (let i = 0; i < pos.count; i++) {
        pos.setY(i, Math.min(0.65, Math.max(0, -3 * pos.getZ(i))))
      }
      // A 10 cm checkerboard makes continuity visible in the captures.
      const map = new THREE.DataTexture(new Uint8Array([
        148, 97, 60, 255, 188, 143, 101, 255,
        188, 143, 101, 255, 148, 97, 60, 255,
      ]), 2, 2)
      map.colorSpace = THREE.SRGBColorSpace
      map.wrapS = map.wrapT = THREE.RepeatWrapping
      map.repeat.set(50, 50)
      map.needsUpdate = true
      const material = new THREE.MeshBasicMaterial({ map })
      projector.attachStelProjector(material, { terrainSafe: true })
      const mesh = new THREE.Mesh(grid, material)
      mesh.frustumCulled = false
      scene.add(mesh)
      const gl = renderer.getContext()
      const pixels = new Uint8Array(width * height * 4)
      const results = []
      for (const mode of ['stereographic', 'rectilinear', 'equirectangular']) {
        projector.setStageProjection(mode)
        for (const near of [0.5, defaults.cameraNearM]) {
          camera.near = near
          projector.applyStageProjection(camera, 60)
          renderer.render(scene, camera)
          gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
          let holes = 0
          let ground = 0
          for (let i = 0; i < pixels.length; i += 4) {
            if (pixels[i + 2] > 200) holes++
            if (pixels[i] > 130) ground++
          }
          if (ground + holes !== width * height || !ground) throw Error('Invalid terrain frame')
          results.push({ mode, near, holes, png: renderer.domElement.toDataURL() })
        }
      }
      renderer.dispose()
      return results
    }, { width, height })
    for (const [i, { mode, near, holes, png }] of frames.entries()) {
      console.log({ width, mode, near, holes })
      const name = mode + '-' + width + (i % 2 ? '-current' : '-control')
      await writeFile('artifacts/terrain/' + name + '.png', Buffer.from(png.split(',')[1], 'base64'))
    }
    assert.deepEqual(errors, [])
    for (const [i, frame] of frames.entries()) {
      if (i % 2) assert.equal(frame.holes, 0, frame.mode)
      else assert.ok(frame.holes > 0, 'Control must expose the sky')
    }
  }
} finally {
  await browser.close()
}
