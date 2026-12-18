import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { angleGap, landscapeAlignment, landscapeDirection, landscapeEyeRay, landscapeOffset, pickLandscape } from '../landscapeTarget'
import { getStageProjection, setStageProjection, stelProjectEye, STAGE_PROJECTIONS } from '../stelProjector'

describe('landscape targets', () => {
  it('requires both horizontal and vertical alignment, including across north', () => {
    const target = { az: 359.98, alt: 8.29 }
    const compare = (azimuthDeg: number, altitudeDeg: number) =>
      landscapeAlignment({ azimuthDeg, altitudeDeg }, target)
    expect(compare(0.02, 8.35).aligned).toBe(true)
    expect(compare(0.02, 9.06).aligned).toBe(true)
    expect(compare(0.02, 7.9).aligned).toBe(true)
    expect(compare(0.2, 9.3).aligned).toBe(true)
    expect(compare(0.2, 7.28).aligned).toBe(true)
    expect(compare(0.49, 8.29).aligned).toBe(false)
    expect(compare(0.02, 10.3).aligned).toBe(false)
    expect(compare(0.02, 6.28).aligned).toBe(false)
    expect(compare(0.02, 7.9).deltaAlt).toBeCloseTo(-0.39)
  })

  it('samples both dragged positions and preserves eye clearance within loaded terrain', () => {
    const at = (north: number) => ({ lat: north / 111320, lon: 0 })
    const eye = new Vector3(0, 2, 0)
    const ground = (_x: number, north: number) => north >= 900 ? 102 : 50
    const aim = (to: number, from?: number) => landscapeDirection(
      at(0), at(to), eye, ground, 2000, from == null ? undefined : at(from), 2)
    expect(aim(1000)?.alt).toBeCloseTo(Math.atan(0.1) * 180 / Math.PI)
    expect(aim(1000, 750)?.alt).toBeCloseTo(Math.atan(0.2) * 180 / Math.PI)
    expect(aim(1000, 1000)).toBeUndefined()
    expect(aim(2500)).toBeUndefined()
    expect(aim(1000, 2500)).toBeUndefined()
    expect(eye.toArray()).toEqual([0, 2, 0])
  })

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

  it('replays a 3D click against the first narrow ridge after detail loads at 20 km', () => {
    const eye = new Vector3(0, 0, 0)
    const dir = new Vector3(1, 0.13, 0).normalize()
    const coarse = (east: number) => 0.13 * east + (east - 20299)
    const detailed = (east: number) => Math.max(coarse(east),
      0.13 * east + 2 - Math.abs(east - 20216))
    const initial = pickLandscape(eye, dir, coarse, 30000)!
    expect(initial.x).toBeCloseTo(20299, 2)
    const front = pickLandscape(eye, dir, detailed, 30000, { east: initial.x, north: 0 })!
    expect(front.x).toBeCloseTo(20214, 2)
    expect(front.clone().normalize().dot(dir)).toBeCloseTo(1, 10)
  })

  it('wraps the azimuth gap and crosses the antimeridian by the short route', () => {
    expect(angleGap(359.98, 0.02)).toBeCloseTo(0.04)
    const offset = landscapeOffset({ lat: 60, lon: 179.99 }, { lat: 60, lon: -179.99 })
    expect(offset.east).toBeCloseTo(1113.2)
  })
})
