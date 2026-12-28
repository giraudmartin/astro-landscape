import { expect, it, vi } from 'vitest'
import { CustomBlending, LineSegments, Mesh, OneMinusSrcAlphaFactor, PerspectiveCamera, ShaderMaterial } from 'three'
import { createSkyBodies } from '../skyBodies'
import { cloneMoonTopoModel } from '../celestialRender'

vi.mock('../celestialRender', async importOriginal => ({
  ...await importOriginal<typeof import('../celestialRender')>(),
  cloneMoonTopoModel: vi.fn(() => new Promise(() => {})),
}))

it('defers lunar relief until the Moon approaches the horizon and requests it once', () => {
  vi.mocked(cloneMoonTopoModel).mockClear()
  const bodies = createSkyBodies()
  const site = { lat: 45.921, lon: 6.142, elevationM: 450, camera: new PerspectiveCamera() }
  try {
    bodies.update({ ...site, utcMs: Date.UTC(2026, 6, 13, 23) })
    expect(cloneMoonTopoModel).not.toHaveBeenCalled()
    for (const hour of [10, 11, 12]) {
      bodies.update({ ...site, utcMs: Date.UTC(2026, 6, 14, hour) })
    }
    expect(cloneMoonTopoModel).toHaveBeenCalledOnce()
  } finally {
    bodies.dispose()
  }
})

it('blocks stars over the entire night crescent while the relief is loading', () => {
  const bodies = createSkyBodies()
  try {
    for (const classicMoon of [false, true]) {
      bodies.update({
        utcMs: Date.UTC(2026, 10, 12, 18, 20), lat: -24.6, lon: 15.8,
        elevationM: 0, camera: new PerspectiveCamera(), classicMoon, moonGlare: false, moonlightStrength: .004,
      })
      const globe = bodies.root.getObjectByName('pendingMoonGlobe')
      expect(globe?.visible).toBe(true)
      const mesh = globe?.getObjectByProperty('isMesh', true) as Mesh
      expect(mesh.renderOrder).toBeGreaterThan(19)
      expect(mesh.renderOrder).toBeLessThan(20)
      const material = mesh.material as ShaderMaterial
      expect(material.depthWrite).toBe(true)
      if (!classicMoon) {
        // The unlit part preserves foreground air. Depth still blocks stars.
        expect(material.blending).toBe(CustomBlending)
        expect(material.blendDst).toBe(OneMinusSrcAlphaFactor)
      }
      expect(material.uniforms.uNightOpacity.value).toBe(1)
      expect(material.fragmentShader).toContain('#include <logdepthbuf_fragment>')
    }
  } finally {
    bodies.dispose()
  }
})

it('shows the exact paths immediately when revisiting dates and switching sites', () => {
  const camera = new PerspectiveCamera()
  const start = Date.UTC(2026, 10, 19, 12)
  const live = createSkyBodies()
  try {
    for (const [day, lat] of [[0, 28], [1, 28], [0, 28], [0, 37], [0, 28]] as const) {
      const frame = { utcMs: start + day * 86400000, lat, lon: -17, elevationM: 1200, camera }
      const fresh = createSkyBodies()
      try {
        live.update(frame)
        fresh.update(frame)
        for (const name of ['solarTrajectory', 'lunarTrajectory']) {
          const actual = live.root.getObjectByName(name) as LineSegments
          const expected = fresh.root.getObjectByName(name) as LineSegments
          expect(actual.visible).toBe(expected.visible)
          expect(actual.geometry.getAttribute('position').array)
            .toEqual(expected.geometry.getAttribute('position').array)
        }
      } finally {
        fresh.dispose()
      }
    }
  } finally {
    live.dispose()
  }
})
