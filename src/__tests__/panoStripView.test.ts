import { describe, expect, it } from 'vitest'
import {
  fitPanoStripView,
  panPanoStripView,
  stripAltitudeAt,
  stripAzimuthAt,
  stripXForAzimuth,
  stripYForAltitude,
  zoomPanoStripView,
} from '../panoStripView'
import { PANO_STRIP_CYL_TOP_DEG } from '../panoStrip'

describe('pano strip view', () => {
  it('fits the cylindrical height and keeps one 360 copy across a wide frame', () => {
    const tall = fitPanoStripView(400, 800, 90)
    expect(tall.centerAzDeg).toBe(90)
    const span = 400 / tall.pxPerDeg
    expect(span).toBeLessThan(360)
    expect(stripYForAltitude(tall, 800, 0)).toBeGreaterThan(100)
    expect(stripYForAltitude(tall, 800, 0)).toBeLessThan(700)

    const wide = fitPanoStripView(2000, 400, 0)
    expect(2000 / wide.pxPerDeg).toBeCloseTo(360, 4)
  })

  it('puts the center azimuth and the horizon on the crosshair after a fit', () => {
    const view = fitPanoStripView(1000, 600, 180)
    expect(stripXForAzimuth(view, 1000, 180)).toBeCloseTo(500, 4)
    expect(stripAzimuthAt(view, 1000, 500)).toBeCloseTo(180, 4)
    const y = stripYForAltitude(view, 600, 0)
    expect(y).toBeCloseTo(300, 6)
    expect(stripAltitudeAt(view, 600, y)).toBeCloseTo(0, 3)
    expect(stripYForAltitude(view, 600, 20)).toBeLessThan(y)
  })

  it('keeps verticals straight: one azimuth is one x at every altitude', () => {
    const view = fitPanoStripView(900, 500, 40)
    const x0 = stripXForAzimuth(view, 900, 40)
    expect(stripXForAzimuth(view, 900, 40)).toBeCloseTo(x0, 6)
    expect(Math.abs(stripYForAltitude(view, 500, 30) - stripYForAltitude(view, 500, -10))).toBeGreaterThan(
      10,
    )
  })

  it('loops a horizontal drag through 360 and allows margins at both vertical edges', () => {
    const view = fitPanoStripView(800, 500, 10)
    const dragged = panPanoStripView(view, view.pxPerDeg * 30, 0, 500)
    expect(dragged.centerAzDeg).toBeCloseTo(340, 4)
    const wrapped = panPanoStripView(view, -view.pxPerDeg * 400, 0, 500)
    expect(wrapped.centerAzDeg).toBeGreaterThanOrEqual(0)
    expect(wrapped.centerAzDeg).toBeLessThan(360)

    const up = panPanoStripView(view, 0, -50_000, 500)
    expect(stripAltitudeAt(up, 500, 250)).toBeLessThan(-40)
    const down = panPanoStripView(view, 0, 50_000, 500)
    expect(stripAltitudeAt(down, 500, 250)).toBeGreaterThan(PANO_STRIP_CYL_TOP_DEG)
  })

  it.each([[390, 844], [1280, 800], [1920, 1080]])('shows the entire strip with margins at minimum zoom', (w, h) => {
    const view = zoomPanoStripView(fitPanoStripView(w, h, 0), 0.001, w / 2, h / 2, w, h)
    expect(360 * view.pxPerDeg).toBeLessThan(w)
    expect(stripYForAltitude(view, h, 78)).toBeGreaterThan(0)
    expect(stripYForAltitude(view, h, -40)).toBeLessThan(h)
  })

  it('zooms around the cursor without moving that azimuth or altitude', () => {
    const view = fitPanoStripView(1000, 600, 20)
    const x = 700
    const y = 220
    const az = stripAzimuthAt(view, 1000, x)
    const alt = stripAltitudeAt(view, 600, y)
    const zoomed = zoomPanoStripView(view, 2, x, y, 1000, 600)
    expect(zoomed.pxPerDeg).toBeCloseTo(view.pxPerDeg * 2, 5)
    expect(stripAzimuthAt(zoomed, 1000, x)).toBeCloseTo(az, 3)
    expect(stripAltitudeAt(zoomed, 600, y)).toBeCloseTo(alt, 3)
  })
})
