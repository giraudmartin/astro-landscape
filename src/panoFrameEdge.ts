import { projectSky, projections } from './panoProjection'
import type { PanoStripView } from './panoStripView'

type Direction = { x: number; y: number; z: number }
type Point = { x: number; y: number }

/** A straight sensor edge interpolates unnormalized rays on the sensor plane. */
export function projectFrameEdge(a: Direction, b: Direction, view: PanoStripView, width: number, height: number) {
  function sample(t: number) {
    const x = a.x + t * (b.x - a.x), y = a.y + t * (b.y - a.y), z = a.z + t * (b.z - a.z)
    const alt = Math.atan2(y, Math.hypot(x, z)) * 180 / Math.PI
    const p = projectSky(view, width, height, Math.atan2(x, -z) * 180 / Math.PI, alt)
    return { ...p, alt, visible: p.visible && p.x >= -1 && p.x <= width + 1 && p.y >= -1 && p.y <= height + 1 }
  }
  const nearPole = Math.max(sample(0).alt, sample(0.5).alt, sample(1).alt) > 65
  const steps = nearPole ? 128 : 40
  const seam = projections.indexOf(view.projection) < 3 ? 180 * view.pxPerDeg : Infinity
  const runs: Point[][] = []
  let current: Point[] | null = null
  type Sample = ReturnType<typeof sample>
  function segment(t: number, end: number, p: Sample, q: Sample, depth: number) {
    const mid = (t + end) / 2
    const m = sample(mid)
    const split = Math.abs(q.x - p.x) > seam || p.visible !== q.visible || m.visible !== p.visible
    const ax = m.x-p.x, ay = m.y-p.y, bx = q.x-m.x, by = q.y-m.y
    const bend = Math.atan2(Math.abs(ax*by-ay*bx), ax*bx+ay*by)
    if (depth < 12 && (split || (m.visible && bend > Math.PI / 240 && Math.hypot(ax,ay) > 0.02))) {
      segment(t,mid,p,m,depth+1)
      segment(mid,end,m,q,depth+1)
    } else if (p.visible && q.visible && !split) {
      if (!current) { current = [p]; runs.push(current) }
      current.push(q)
    } else current = null
  }
  let p = sample(0)
  for (let i=1; i<=steps; i++) {
    const q = sample(i/steps)
    segment((i-1)/steps,i/steps,p,q,0)
    p = q
  }
  return runs
}
