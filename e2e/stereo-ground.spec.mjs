/** Compare the real WebGL terrain silhouette to independent inverse-projection
 * rays. A flat DEM makes both sky-crossing bands and holes unambiguous. */
import { expect, test } from '@playwright/test'

test('wide stereo keeps the ground continuous and out of the sky', async ({ page, isMobile }) => {
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  await page.route('**/stereo-test', route => route.fulfill({
    contentType: 'text/html', body: '<body></body>',
  }))
  await page.goto('/stereo-test')
  const results = await page.evaluate(async mobile => {
    const { refineTerrainEdges, createAdaptiveRefine } = await import('/src/localTerrainMesh.ts')
    const { attachStelProjector, applyStageProjection } = await import('/src/stelProjector.ts')
    const T = await import('/node_modules/three/build/three.module.js')
    const renderer = new T.WebGLRenderer({ logarithmicDepthBuffer: true })
    renderer.setClearColor(0x0000ff)
    const scene = new T.Scene()
    const camera = new T.PerspectiveCamera(60, 2, 0.1, 450000)
    const mat = new T.MeshBasicMaterial({ color: 0xff0000, side: T.DoubleSide })
    attachStelProjector(mat, { terrainSafe: true })
    const plane = new T.PlaneGeometry(512, 512, 32, 32).rotateX(-Math.PI / 2)
    const data = await refineTerrainEdges(
      plane.attributes.position.array, plane.attributes.uv.array, plane.index.array,
      () => 0, () => false, 60000, { minPhaseDeg: 2.5 },
    )
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.BufferAttribute(data.positions, 3))
    geo.setIndex(new T.BufferAttribute(data.indices, 1))
    geo.setAttribute('uv', new T.BufferAttribute(data.uvs, 2))
    geo.computeVertexNormals()
    const mesh = new T.Mesh(geo, mat)
    mesh.frustumCulled = false
    const render = (w, h, fov) => {
      renderer.setSize(w, h)
      camera.aspect = w / h
      applyStageProjection(camera, fov)
      renderer.render(scene, camera)
      const gl = renderer.getContext()
      const pixels = new Uint8Array(w * h * 4)
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
      if (gl.getError() !== gl.NO_ERROR) throw Error('WebGL readback failed')
      return pixels
    }

    // Before refinement all three vertices can miss the antipode guard
    // while their triangle encloses the pole. It lies outside this viewport.
    const folded = new T.Mesh(new T.BufferGeometry().setFromPoints([
      new T.Vector3(-0.1, -0.1, 1), new T.Vector3(0.1, -0.1, 1), new T.Vector3(0, 0.1, 1),
    ]), mat)
    folded.frustumCulled = false
    scene.add(folded)
    const probe = render(1024, 512, 270)
    if (probe.some((value, i) => i % 4 === 0 && value > 128)) throw Error('Rear triangle leaked')
    scene.remove(folded)
    scene.add(mesh)
    const results = []
    let adaptive
    for (const offset of [0, 0.15, 0.3, 0.5, 0.75, 1, 1.3, 2, 3, 4, 5, 7]) {
      camera.position.set(offset, 1, offset * 0.7)
      if (offset >= 2) {
        adaptive ??= await createAdaptiveRefine(mesh, 256)
        for (let i = 0; i < 16; i++) adaptive.adapt(offset, 1, offset * 0.7)
      }
      const [w, h] = mobile ? [390, 844] : [1024, 512]
      for (const [az, pitch, fov] of [[92, 31.8, mobile ? 270 : 220], [65, 85, 270]]) {
        const a = pitch * Math.PI / 180
        camera.rotation.set(a, -az * Math.PI / 180, 0, 'YXZ')
        const pixels = render(w, h, fov)
        let holes = 0, bands = 0
        const scale = 2 * Math.tan(fov * Math.PI / 720)
        for (let y = 0; y < h; y++) {
          const t = (2 * y + 1 - h) / h * scale
          for (let x = 0; x < w; x++) {
            const s = (2 * x + 1 - w) / h * scale
            const r = s * s + t * t
            const up = (4 * t * Math.cos(a) + (4 - r) * Math.sin(a)) / (4 + r)
            const ground = pixels[4 * (y * w + x)] > 128
            // Exclude the finite plane's horizon and rasterization boundary.
            if (up < -0.02 && !ground) holes++
            if (up > 0.02 && ground) bands++
          }
        }
        results.push({ offset, az, pitch, fov, w, holes, bands })
      }
    }
    return results
  }, isMobile)
  expect(errors).toEqual([])
  expect(results.filter(r => r.bands || r.holes)).toEqual([])
})
