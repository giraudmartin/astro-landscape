import { expect, it } from 'vitest'
import { projectPanoramaOnStrip } from '../panoStripFrames'
import { projections, rad, type StripProjection } from '../panoProjection'
import { planeHeight } from '../panoProjectionMath'
import { panPanoStripView, zoomPanoStripView, stripAltitudeAt } from '../panoStripView'

function plan(projection: StripProjection, pitch = 70, yaw = 173, center = yaw) {
  return {
    stripView: { projection, centerAzDeg: center, pxPerDeg: 3, originShift: 0,
      centerTan: planeHeight(projections.indexOf(projection), pitch * rad) },
    stageW: 1080, stageH: 540, columns: 9, rows: 2, overlapPercent: 40,
    opticalHfovDeg: 2 * Math.atan(12 / 35) / rad,
    opticalVfovDeg: 2 * Math.atan(18 / 35) / rad,
    framingPitchDeg: pitch, framingYawDeg: yaw, showFrames: true, showOverlap: true,
  }
}

it.each(projections)('keeps the 25 adjacent overlaps at high pitch in %s', projection => {
  const { overlaps, tiles } = projectPanoramaOnStrip(plan(projection))
  expect(overlaps).toHaveLength(25)
  expect(tiles.every(t => t.cells.length)).toBe(true)
})

it.each(['mercator', 'equirectangular', 'cylindrical'] as const)(
  'splits a frame and overlap at the seam in %s without filling the centre', projection => {
    const { tiles, overlaps } = projectPanoramaOnStrip(plan(projection, 0, 180, 0))
    const tile = tiles[4]!
    for (const cells of [tile.cells, overlaps.find(o => o.key === 'v-4-0')!.cells]) {
      expect(cells).toHaveLength(2)
      expect(cells.flat().some(p => p.x === 0)).toBe(true)
      expect(cells.flat().some(p => p.x === 1080)).toBe(true)
      expect(cells.every(c => c.every(p => p.x < 100) || c.every(p => p.x > 980))).toBe(true)
    }
    expect(tile.strokes.every(run => run.every(p => Math.abs(p.x - run[0]!.x) < 100))).toBe(true)
  })

it('keeps a partial rectilinear frame when a corner passes behind the eye', () => {
  const { tiles } = projectPanoramaOnStrip(plan('rectilinear', 0, 90, 0))
  expect(tiles[4]!.cells.flat().some(p => p.x === 1080)).toBe(true)
})

it('anchors Mercator zoom after dragging up and remains still at minimum zoom', () => {
  const start = plan('mercator', 0).stripView
  const view = panPanoStripView(start, 0, 210, 540)
  const next = zoomPanoStripView(view, 0.9, 500, 220, 1080, 540)
  expect(stripAltitudeAt(next, 540, 220)).toBeCloseTo(stripAltitudeAt(view, 540, 220), 8)
  const min = zoomPanoStripView(next, 0.01, 540, 270, 1080, 540)
  expect(zoomPanoStripView(min, 0.8, 540, 270, 1080, 540)).toEqual(min)
})

it('stops equirectangular aiming at the poles', () => {
  const view = plan('equirectangular', 0).stripView
  for (const sign of [-1, 1]) {
    expect(panPanoStripView(view, 0, sign * 5000, 540).centerTan).toBe(sign * Math.PI / 2)
  }
})

function contains(poly: { x: number; y: number }[], x: number, y: number) {
  let winding = 0
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!
    if ((a.y > y) === (b.y > y)) continue
    if (a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y) > x) {
      winding += b.y > a.y ? 1 : -1
    }
  }
  return winding !== 0
}

it.each(['stereographic', 'panini', 'rectilinear'] as const)(
  'does not paint the opposite direction in %s', projection => {
    for (const yaw of [179, 180, 181]) {
      const { tiles, overlaps } = projectPanoramaOnStrip(plan(projection, 0, yaw, 0))
      for (const item of [...tiles, ...overlaps]) {
        expect(item.cells.some(c => contains(c, 540, 270))).toBe(false)
      }
    }
  })

it.each([70, -70])('covers the full Mercator limit at pitch %i', pitch => {
  const { tiles, overlaps } = projectPanoramaOnStrip(plan('mercator', pitch))
  const y = pitch > 0 ? 151 : 389
  for (let x = 1; x < 1080; x += 7) {
    expect(tiles.filter(t => t.cells.some(c => contains(c, x, y))).length).toBeGreaterThan(1)
    expect(overlaps.some(t => t.cells.some(c => contains(c, x, y)))).toBe(true)
  }
})
