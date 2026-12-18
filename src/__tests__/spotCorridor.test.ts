import { describe, expect, it, vi } from 'vitest'
import { spotContours, spotCorridor } from '../spotCorridor'
import { objectHorizontalAt } from '../celestialObjects/position'
import type { CelestialObject } from '../celestialObjects/types'

const site = { lat: -39.3, lon: 174.08 }
const box = { tolerance: 0.5, vertical: 0.5, offset: 1 }
const terrain = (x: number, y: number) => x === 0 && y === 0 ? 2100 : 100
const sky = (altitudeDeg: number, azimuthDeg = 0) => () => ({ altitudeDeg, azimuthDeg })
const preview = (alt: number) => spotCorridor(site, site, 2, terrain, sky(alt), box)!

describe('instantaneous spot preview', () => {
  it.each([
    [0, 30000], [20000, 30000], [20001, 40000], [300000, 310000], [300001, undefined],
  ])('applies the advertised search limits at %i m from the terrain center', (distance, expected) => {
    const origin = { lat: 0, lon: 0 }
    const target = { lat: distance / 111320, lon: 0 }
    expect(spotCorridor(origin, target, 1.7, terrain, sky(5), box)?.rangeM).toBe(expected)
  })

  it('reaches a compatible tripod at 80 km without extending incompatible bands', () => {
    const origin = { lat: 0, lon: 0 }
    const peak = { lat: 80000 / 111320, lon: 0 }
    const height = vi.fn((_x: number, y: number) => y > 79999 ? 3750 : 0)
    const position = vi.fn(sky(3.32))
    const far = spotCorridor(origin, peak, 1.7, height, position, box)!
    expect(far.rangeM).toBe(90000)
    expect(far.bands.some(b => b.inner < 80000 && b.outer > 80000 && b.left < 0 && b.right > 0)).toBe(true)
    expect(position).toHaveBeenCalledTimes(2)
    expect(height.mock.calls.length).toBeLessThan(2600)
    const high = spotCorridor(origin, peak, 1.7, height, sky(12), box)!
    expect(high.bands.every(b => b.outer < 30000)).toBe(true)
  })

  it('scans across the width and connects neighbouring limits without stair steps', () => {
    const sample = vi.fn(terrain)
    spotCorridor(site, site, 2, sample, sky(10), box)
    const row = sample.mock.calls.slice(1, 6)
    for (const [x, y] of row) expect(Math.hypot(x, y)).toBeCloseTo(50)
    expect(row[0]![0]).toBeGreaterThan(0)
    expect(row[4]![0]).toBeLessThan(0)
    const [outline] = spotContours([
      { inner: 100, outer: 300, left: -1, right: 0 },
      { inner: 120, outer: 320, left: 0, right: 1 },
    ])
    expect(outline).toContainEqual([100, -0.5])
    expect(outline).toContainEqual([120, 0.5])
    expect(outline!.some(([, angle]) => angle === 0)).toBe(false)
  })

  it('keeps a hole inside a connected contour without drawing internal seams', () => {
    const rings = spotContours([
      { inner: 100, outer: 400, left: 0, right: 1 },
      { inner: 100, outer: 200, left: 1, right: 2 },
      { inner: 300, outer: 400, left: 1, right: 2 },
      { inner: 100, outer: 400, left: 2, right: 3 },
    ])
    expect(rings).toHaveLength(2)
    const hole = rings.find(ring => ring.length === 4)
    expect(hole).toEqual(expect.arrayContaining([[200, 1], [200, 2], [300, 1], [300, 2]]))
  })

  it('looks back from the target and moves closer as the object rises', () => {
    const low = preview(6)
    expect(low.bearing).toBeCloseTo(Math.PI)
    expect(low.bands).toHaveLength(5)
    expect(spotContours(low.bands)).toHaveLength(1)
    expect(low.bands[0]!.inner).toBeGreaterThan(preview(10).bands[0]!.outer)
    expect(preview(0).bands).toEqual([])
  })

  it('does not bridge unknown elevations or invent coverage at the target', () => {
    expect(spotCorridor(site, site, 2, () => NaN, sky(10), box)).toBeNull()
    const sample = (x: number, y: number) => y < -12200 && y > -12800 ? NaN : terrain(x, y)
    const result = spotCorridor(site, site, 2, sample, sky(10), box)!
    expect(result.partial).toBe(true)
    expect(result.bands).toHaveLength(10)
    expect(spotContours(result.bands)).toHaveLength(2)
    expect(result.bands.every(b => b.outer < 12300 || b.inner > 12700)).toBe(true)
  })

  it('wraps north and bounds work even at wide tolerances', () => {
    const sample = vi.fn(terrain)
    const position = vi.fn(sky(9, 0.1)).mockImplementationOnce(sky(9, 359.9))
    const result = spotCorridor(site, site, 2, sample, position, { ...box, tolerance: 5 })!
    expect(result.rangeM).toBe(30000)
    expect(result.turn * result.rangeM).toBeCloseTo(0.2 * Math.PI / 180, 6)
    expect(position).toHaveBeenCalledTimes(2)
    expect(sample.mock.calls.length).toBeLessThan(1800)
  })

  it('tracks M31 with the application ephemeris and a synthetic peak', () => {
    const m31 = { raHours: 0.7123, decDeg: 41.269, catalogIds: {} } as CelestialObject
    const at = (hour: number) => spotCorridor(site, site, 2, terrain,
      (lat, lon, alt) => objectHorizontalAt(m31, lat, lon, alt, Date.UTC(2026, 10, 16, hour)), box)!
    expect(at(9).bands.length).toBeGreaterThan(0)
    expect(at(10).bearing).not.toBe(at(9).bearing)
    expect(at(21).bands).toHaveLength(0)
  })
})
