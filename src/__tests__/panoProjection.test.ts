import { describe, it, expect } from 'vitest'
import { projectSky, skyAt, projections } from '../panoProjection'
import { fitPanoStripView, zoomPanoStripView } from '../panoStripView'

describe('panorama projections', () => {
  it.each(projections)('round trips the sky in %s with a tilted centre', projection => {
    const view = { ...fitPanoStripView(960, 600, 350, projection), centerTan: 0.21 }
    for (const az of [318, 350, 387]) for (const alt of [-29, 0, 27, 66]) {
      const point = projectSky(view,960,600,az,alt)
      expect(point.visible).toBe(true)
      const back = skyAt(view,960,600,point.x,point.y)
      expect(back.az).toBeCloseTo(az, 8)
      expect(back.alt).toBeCloseTo(alt, 8)
    }
  })
  it('preserves local circles at 60 degrees in Mercator', () => {
    const view = fitPanoStripView(960, 600, 90)
    const p = projectSky(view,960,600,90,60)
    const east = projectSky(view,960,600,90 + 0.01 / Math.cos(Math.PI / 3),60)
    const north = projectSky(view,960,600,90,60.01)
    expect((east.x-p.x)/(p.y-north.y)).toBeCloseTo(1,3)
  })
})

it.each(projections)('places the level overview horizon one third from the bottom in %s', projection => {
  const view = fitPanoStripView(960,600,90,projection)
  const overview = zoomPanoStripView(view,0.001,480,300,960,600)
  expect(projectSky(overview,960,600,90,0).y).toBeCloseTo(400,4)
})
