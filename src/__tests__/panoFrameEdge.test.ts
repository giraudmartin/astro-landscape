import { expect, it } from 'vitest'
import { projectFrameEdge } from '../panoFrameEdge'
import { projections } from '../panoProjection'
import { fitPanoStripView } from '../panoStripView'

it.each(projections)('keeps projected sensor edges smooth in %s', projection => {
  const view = { ...fitPanoStripView(1000,800,0,projection), pxPerDeg: 2, centerTan: 0.6 }
  for (const altitude of [0,45,72]) {
    const y = Math.tan(altitude*Math.PI/180)
    const runs = projectFrameEdge({x:-0.8,y,z:-1}, {x:0.8,y,z:-1}, view,1000,800)
    expect(runs.length).toBeGreaterThan(0)
    for (const points of runs) for (let i=2;i<points.length;i++) {
      const [a,b,c] = points.slice(i-2,i+1)
      const ax=b!.x-a!.x, ay=b!.y-a!.y, bx=c!.x-b!.x, by=c!.y-b!.y
      expect(Math.atan2(Math.abs(ax*by-ay*bx), ax*bx+ay*by)*180/Math.PI).toBeLessThan(3)
    }
  }
})
it('splits a frame edge at the longitude seam', () => {
  const view = { ...fitPanoStripView(1000,800,0), pxPerDeg: 2 }
  const runs=projectFrameEdge({x:0.2,y:0,z:1},{x:-0.2,y:0,z:1},view,1000,800)
  expect(runs).toHaveLength(2)
  expect(runs.every(run => Math.abs(run[0]!.x-run.at(-1)!.x)<30)).toBe(true)
})
