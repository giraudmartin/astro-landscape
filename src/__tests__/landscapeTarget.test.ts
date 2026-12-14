import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { angleGap, landscapeEyeRay, landscapeOffset, pickLandscape } from '../landscapeTarget'
import { getStageProjection, setStageProjection, stelProjectEye, STAGE_PROJECTIONS } from '../stelProjector'

describe('landscape targets', () => {
  it.each(STAGE_PROJECTIONS)('round trips a pointer in $id', ({ id }) => {
    const previous = getStageProjection()
    try {
      setStageProjection(id)
      const ray = landscapeEyeRay(-0.45, 0.26, 72, 1.6)!
      const p = stelProjectEye({ x: ray.x, y: ray.y, z: -ray.z }, 72, 1.6)
      expect(p?.ndcX).toBeCloseTo(-0.45, 8)
      expect(p?.ndcY).toBeCloseTo(0.26, 8)
    } finally { setStageProjection(previous) }
  })

  it('picks the near ridge before the summit behind it, and ignores sky', () => {
    const eye = new Vector3(0, 2, 0)
    const ground = (_x: number, north: number) => north >= 1500 ? 500 : Math.max(0, 12 - Math.abs(north - 500))
    const hit = pickLandscape(eye, new Vector3(0, 0, -1), ground, 3000)
    expect(hit?.z).toBeCloseTo(-490, 3)
    expect(pickLandscape(eye, new Vector3(0, 1, -1).normalize(), ground, 3000)).toBeNull()
  })

  it('wraps the azimuth gap and crosses the antimeridian by the short route', () => {
    expect(angleGap(359.98, 0.02)).toBeCloseTo(0.04)
    const offset = landscapeOffset({ lat: 60, lon: 179.99 }, { lat: 60, lon: -179.99 })
    expect(offset.east).toBeCloseTo(1113.2)
  })
})
