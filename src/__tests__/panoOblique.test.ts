import { expect, it } from 'vitest'
import { analyzePano, projectionBounds } from '../panoAnalysis'
import { baseProjection, orientedProjection, projectSky, rad, skyAt } from '../panoProjection'
import { fitPanoStripView, panPanoStripView, stripClip, zoomPanoStripView } from '../panoStripView'
import { projectPanoramaOnStrip } from '../panoStripFrames'

const modes = ['mercatorOblique', 'cylindricalOblique', 'equirectangularOblique'] as const

it.each(modes)('aligns the sky with an off-centre editor crop in %s', projection => {
  const view = { ...fitPanoStripView(1000, 800, 173, projection),
    centerTan: 70 * rad, reviewOffsetX: -0.15, originShift: 0.1 }
  const center = projectSky(view, 1000, 800, 173, 70)
  expect(center.x).toBeCloseTo(350)
  expect(center.y).toBeCloseTo(480)
  expect(skyAt(view, 1000, 800, 350, 480).az).toBeCloseTo(173)
})

it.each(modes)('rotates both geographic poles into the image in %s', projection => {
  const view = fitPanoStripView(1080, 800, 173, projection)
  expect(orientedProjection(baseProjection(projection))).toBe(projection)
  for (const sign of [-1, 1]) {
    const tilted = { ...view, centerTan: sign * 70 * rad }
    const pole = projectSky(tilted, 1080, 800, 15, sign * 90)
    expect(pole.visible).toBe(true)
    expect(pole.x).toBeCloseTo(540, 8)
    expect(pole.latitude).toBeCloseTo(sign * 20, 8)
    expect(skyAt(tilted, 1080, 800, pole.x, pole.y).alt).toBeCloseTo(sign * 90, 8)
    expect(stripClip(tilted, 1080, 800)).toEqual(stripClip(view, 1080, 800))
    const atLimit = panPanoStripView(tilted, 0, sign * 5000, 800)
    expect(atLimit.centerTan).toBe(sign * Math.PI / 2)
    const zoom = zoomPanoStripView(atLimit, 0.1, 540, 400, 1080, 800)
    expect(zoom.centerTan).toBe(atLimit.centerTan)
    expect(Number.isFinite(zoom.originShift)).toBe(true)
  }
})

it.each(modes)('clips the rotated seam on both sides of %s', projection => {
  const stripView = { ...fitPanoStripView(1080, 800, 0, projection), pxPerDeg: 3, centerTan: 40 * rad }
  const { tiles } = projectPanoramaOnStrip({ stripView, framingYawDeg: 180, framingPitchDeg: -40,
    opticalHfovDeg: 28, opticalVfovDeg: 42, stageW: 1080, stageH: 800, columns: 1, rows: 1,
    overlapPercent: 40, showFrames: true, showOverlap: false })
  expect(tiles[0]!.cells).toHaveLength(2)
  for (const run of [...tiles[0]!.cells, ...tiles[0]!.strokes]) {
    expect(run.every(p => p.x < 100) || run.every(p => p.x > 980)).toBe(true)
  }
})

it.each(modes)('uses the selected axis rather than moving the sensor in %s', projection => {
  const p = { projection, yaw: 173, pitch: 86, h: 12, v: 16, columns: 1, rows: 1, overlapPercent: 40,
    axis: { yaw: 170, pitch: 75 } }
  const a = analyzePano(p)
  expect(a.view.centerTan).toBeCloseTo(75 * rad)
  expect(a.view.centerAzDeg).toBe(170)
  expect(a.crop.width * a.crop.height).toBeGreaterThan(0)
  expect(projectionBounds(p).clipped).toBe(false)
  const center = projectSky(a.view, a.width, a.height, p.yaw, p.pitch)
  expect(a.counts[Math.floor(center.y) * a.width + Math.floor(center.x)]).toBe(1)
  expect(a.counts[Math.floor(a.height / 2) * a.width + Math.floor(a.width / 2)]).toBe(0)
})

it.each(['mercatorOblique', 'cylindricalOblique'] as const)('moves the cutoff with %s', projection => {
  const view = { ...fitPanoStripView(1080, 800, 173, projection), centerTan: 70 * rad }
  expect(projectSky(view, 1080, 800, 353, 20).visible).toBe(false)
  expect(projectSky(view, 1080, 800, 173, 90).visible).toBe(true)
})
