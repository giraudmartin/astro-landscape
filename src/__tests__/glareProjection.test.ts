import { expect, it } from 'vitest'
import { Mesh, PerspectiveCamera, PlaneGeometry, Vector3 } from 'three'
import { createSunDisc } from '../sunDisc'
import { sampleMoonSkyAt } from '../skySamples'
import { getStageProjection, setStageProjection, stelProjectEye, STAGE_PROJECTIONS } from '../stelProjector'

it('compresses the vertical solar diameter at sunset without changing the angular radius', () => {
  const at = (time: string) => sampleMoonSkyAt({
    latitude: 48.8566, longitude: 2.3522, elevationMeters: 35,
    utcMs: Date.parse('2026-03-25T' + time + 'Z'),
  })
  const high = at('12:00')
  const low = at('18:05')
  expect(high.sunVerticalScale).toBe(1)
  expect(low.sunVerticalScale).toBeLessThan(.95)
  expect(low.sunVerticalScale).toBeGreaterThan(.78)
  expect(low.sunRadiusDeg).toBeCloseTo(high.sunRadiusDeg, 3)
})

it('keeps the projected halo on the Sun away from the centre of the frame', () => {
  const previous = getStageProjection()
  const sun = createSunDisc()
  const camera = new PerspectiveCamera(65, 1.5)
  const halo = sun.root.children[0].children.find(child =>
    child instanceof Mesh && child.material.uniforms.uExtent
  ) as Mesh<PlaneGeometry>
  const project = (v: Vector3) => {
    const p = stelProjectEye({ x: v.x, y: v.y, z: -v.z }, 65, 1.5)!
    return new Vector3(p.ndcX * 900, p.ndcY * 600, 0)
  }
  try {
    sun.setAltitudeDeg(40)
    sun.root.scale.setScalar(Math.tan(.266 * Math.PI / 180))
    for (const { id } of STAGE_PROJECTIONS) {
      setStageProjection(id)
      for (const x of [-.7, 0, .7]) {
        sun.root.position.set(x, .35, -1).normalize()
        sun.faceCamera(camera, true, new Vector3(), 1, 50, 1)
        sun.root.updateMatrixWorld(true)
        // The middle UV lies on the centre cell's diagonal or on a grid vertex.
        const n = halo.geometry.parameters.widthSegments
        const a = Math.floor(n / 2)
        const b = n - a
        const at = (i: number, j: number) => project(new Vector3()
          .fromBufferAttribute(halo.geometry.attributes.position, i * (n + 1) + j)
          .applyMatrix4(halo.matrixWorld))
        const centre = at(a, b).lerp(at(b, a), .5)
        expect(centre.distanceTo(project(sun.root.position)), id).toBeLessThan(.1)
      }
    }
  } finally {
    sun.dispose()
    setStageProjection(previous)
  }
})
