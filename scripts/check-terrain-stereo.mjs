/** Run with Vite serving the workspace. Set CHROME_CHANNEL=chrome for system Chrome. */
import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL })
try {
  const page = await browser.newPage()
  await page.goto(process.env.TERRAIN_TEST_URL || 'http://localhost:5180/', {
    waitUntil: 'domcontentloaded',
  })
  const results = await page.evaluate(async () => {
    const THREE = await import('/node_modules/three/build/three.module.js')
    const { attachStelProjector, applyStageProjection } = await import('/src/stelProjector.ts')
    const renderer = new THREE.WebGLRenderer({ antialias: false })
    const width = 300
    const height = 160
    const target = new THREE.WebGLRenderTarget(width, height)
    renderer.setRenderTarget(target)
    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(60, width / height, 0.1, 1000)
    applyStageProjection(camera, 105)

    function triangle(vertices, color) {
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
      const material = new THREE.MeshBasicMaterial({ color })
      attachStelProjector(material, { terrainSafe: true })
      const mesh = new THREE.Mesh(geometry, material)
      mesh.frustumCulled = false
      scene.add(mesh)
      return mesh
    }

    // Behind the eye, straddling the antipode, with no vertex at the pole.
    triangle([-4, -1, 12, 4, -1, 12, 0, 2, 12], 0xff0000)
    const visible = triangle([-5, -3, -5, -2, -3, -5, -3, 0, -5], 0x00ff00)
    const reference = new THREE.MeshBasicMaterial({ color: 0x00ff00 })
    attachStelProjector(reference, { discardBow: false })
    const material = visible.material
    const pixels = new Uint8Array(width * height * 4)
    const control = new Uint8Array(pixels.length)
    let stray = 0
    let changed = 0
    let visiblePixels = 0
    for (let frame = 0; frame < 32; frame++) {
      camera.position.x = frame / 50
      camera.rotation.y = frame / 400
      visible.material = material
      renderer.render(scene, camera)
      renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels)
      visible.material = reference
      renderer.render(scene, camera)
      renderer.readRenderTargetPixels(target, 0, 0, width, height, control)
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] > 150) stray++
        if (pixels[i + 1] > 150) visiblePixels++
        if (pixels[i + 1] !== control[i + 1]) changed++
      }
    }
    renderer.dispose()
    return { stray, changed, visiblePixels }
  })
  assert.equal(results.stray, 0, 'Rear terrain crossed the sky')
  assert.equal(results.changed, 0, 'Visible terrain changed')
  assert.ok(results.visiblePixels > 0, 'Empty control triangle')
  console.log(results)
} finally {
  await browser.close()
}
