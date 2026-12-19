import { describe, expect, it } from 'vitest'
import { coveredCrop, analyzePano, largestCoveredRect, projectionBounds, type PlanGeometry } from '../panoAnalysis'
import { projections, rad } from '../panoProjection'
import { normalizePanoramaEditor, DEFAULT_PANORAMA_PLAN, geometryKey, skippedShots } from '../panorama'
import { projectPanoramaOnStrip } from '../panoStripFrames'
import { sensorOverlap } from '../panoOptics'

const plan: PlanGeometry = {
  columns: 9, rows: 2, overlapPercent: 40, pitch: 70, yaw: 173, projection: 'mercator',
  h: 2 * Math.atan(12 / 35) / rad, v: 2 * Math.atan(18 / 35) / rad,
}

describe('panorama assembly', () => {
  it('accepts a manual crop only inside the covered cells', () => {
    const plane = { width: 3, height: 2, covered: Uint16Array.from([1,1,1,1,0,1]) }
    const box = { x: 0, y: 0, width: 3, height: 1 }
    expect(coveredCrop(box, plane)).toBe(true)
    expect(coveredCrop({ ...box, height: 2 }, plane)).toBe(false)
    expect(coveredCrop({ ...box, x: 1 }, plane)).toBe(false)
    expect(coveredCrop({ ...box, width: 0 }, plane)).toBe(false)
  })

  it('restores a validated edit and rejects invalid axes or projections', () => {
    const e = { geometry: 'grid', projection: 'mercatorOblique', pitch: 70, yawOffset: -173,
      crop: { x: 5, y: 6, width: 104, height: 130 } }
    expect(normalizePanoramaEditor(e)).toEqual(e)
    expect(normalizePanoramaEditor({ ...e, pitch: 91 })).toBeUndefined()
    expect(normalizePanoramaEditor({ ...e, projection: 'other' })).toBeUndefined()
  })

  it.each(['stereographic', 'rectilinear', 'panini'] as const)('orients %s without moving the shots', projection => {
    const axis = { yaw: 181, pitch: 58 }
    const result = analyzePano({ ...plan, projection, axis })
    expect(result.view.centerAzDeg).toBe(axis.yaw)
    expect(result.view.centerTan).toBeCloseTo(axis.pitch * rad)
    expect(coveredCrop(result.crop, result)).toBe(true)
    expect(plan.yaw).toBe(173)
  })

  it('finds the largest hole-free rectangle, including a flush right edge', () => {
    const mask = Uint16Array.from([1, 0, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1])
    expect(largestCoveredRect(mask, 4)).toEqual({ x: 2, y: 0, width: 2, height: 3 })
    expect(largestCoveredRect(new Uint16Array(6), 3).width).toBe(0)
  })

  it('counts diagonal shots and leaves a single level photo alone', () => {
    const grid = analyzePano({ ...plan, pitch: 0, rows: 2, columns: 2 })
    expect(grid.counts[Math.floor(grid.height / 2) * grid.width + Math.floor(grid.width / 2)]).toBe(4)
    const single = analyzePano({ ...plan, rows: 1, columns: 1, pitch: 0 })
    expect(single.removals).toEqual([])
    expect(single.counts.some(n => n > 1)).toBe(false)
  })

  it.each(projections)('keeps every cell of the usable crop covered in %s', projection => {
    const input = { ...plan, projection }
    const a = analyzePano(input)
    expect(a.crop.width * a.crop.height).toBeGreaterThan(0)
    const b = a.removals.length ? analyzePano(input, a.removals) : a
    expect(b.crop).toEqual(a.crop)
    for (let y = a.crop.y; y < a.crop.y + a.crop.height; y++) {
      const i = y * a.width + a.crop.x
      expect(b.counts.subarray(i, i + a.crop.width).every(n => n > 0)).toBe(true)
    }
  })

  it('keeps the extrema, renumbers shots and disables stale savings after a tilt', () => {
    const a = analyzePano(plan)
    const omitted = a.removals
    expect(omitted).toEqual([1, 2, 3, 5, 6, 7])
    const tilt = projectionBounds(plan).top
    const gap = 4 * plan.h * (1 - plan.overlapPercent / 100)
    expect(sensorOverlap(gap, tilt, 12 / 35, 18 / 35)).toBeGreaterThanOrEqual(0.4)
    const grid = { ...DEFAULT_PANORAMA_PLAN, ...plan }
    const geometry = geometryKey(grid, plan.h, plan.v, plan.pitch)
    const saved = { ...grid, optimization: { geometry, omitted } }
    expect(skippedShots(saved, plan.h, plan.v, 0)).toEqual([])
    expect(skippedShots(saved, plan.h, plan.v, 70)).toEqual(omitted)
    const { tiles } = projectPanoramaOnStrip({ ...plan, omitted, stripView: a.view,
      opticalHfovDeg: plan.h, opticalVfovDeg: plan.v, stageW: a.width, stageH: a.height,
      framingPitchDeg: plan.pitch, framingYawDeg: plan.yaw, showFrames: false, showOverlap: true })
    expect(tiles.map(t => t.index)).toEqual(Array.from({ length: 18 - omitted.length }, (_, i) => i + 1))
  })

  it('does not propose a crop for a telephoto shot entirely above Mercator', () => {
    const a = analyzePano({ ...plan, pitch: 89, h: 2, v: 3, rows: 1, columns: 1 })
    expect(a.crop.width).toBe(0)
    expect(a.counts.some(Boolean)).toBe(false)
  })

  it('warns about clipping only when the field exceeds projection limits', () => {
    for (const pitch of [70, -70]) {
      expect(projectionBounds({ ...plan, pitch })).toMatchObject({ clipped: true })
      expect(projectionBounds({ ...plan, pitch, projection: 'equirectangular' }).clipped).toBe(false)
    }
    expect(projectionBounds({ ...plan, pitch: 0, columns: 2, rows: 1 }).clipped).toBe(false)
  })
})
