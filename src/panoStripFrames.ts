import { adjacentRange, rowOffset } from './panoRows'
import {
  cameraBasis, clipToShot, dot, normalize, opticalOverlapTanPoly, scaleAdd,
  clipPolygonToRect, lockLocalVec, lockLocalDir, opticalFrustumEdgeDirs,
  type Vec3, type Pt2, type LockedPanoTile, type LockedPanoOverlap,
} from './panoOptics'
import { projectFrameEdge } from './panoFrameEdge'
import { projectSky, isCyclic, rad } from './panoProjection'
import type { PanoStripView } from './panoStripView'
import { clampPanoramaCount, panoramaStepDeg, panoramaRowStepDeg, panoramaTopRowPitch } from './panorama'

function dirToAltAz(dir: Vec3): { az: number; alt: number } {
  return {
    az: (Math.atan2(dir.x, -dir.z) * 180) / Math.PI,
    alt: (Math.atan2(dir.y, Math.hypot(dir.x, dir.z)) * 180) / Math.PI,
  }
}

function projectDirToStrip(
  dir: Vec3,
  stripView: PanoStripView,
  stageW: number,
  stageH: number,
): Pt2 | null {
  const n = normalize(dir)
  if (!n) return null
  const { az, alt } = dirToAltAz(n)
  const p = projectSky(stripView, stageW, stageH, az, alt)
  if (!p.visible) return null
  return { x: p.x, y: p.y }
}

function clipRays(dirs: Vec3[], normal: Vec3): Vec3[] {
  const result: Vec3[] = []
  for (let i = 0; i < dirs.length; i++) {
    const a = dirs[i]!, b = dirs[(i + 1) % dirs.length]!
    const da = dot(a, normal), db = dot(b, normal)
    if (da >= 0) result.push(a)
    if ((da >= 0) !== (db >= 0)) {
      const t = da / (da - db)
      result.push(scaleAdd(a, 1 - t, b, t))
    }
  }
  return result
}

// Panini's rear meridian projects to infinity. Clip each half of the
// horizontal field before projecting so the two sides never join across it.
function paniniFill(dirs: Vec3[], view: PanoStripView, w: number, h: number): Pt2[][] {
  const look = cameraBasis(view.centerAzDeg, view.centerTan / rad)
  const half = 2 * Math.atan(w * rad / (4 * view.pxPerDeg))
  const cells: Pt2[][] = []
  for (const sign of [-1, 1]) {
    const side = scaleAdd(look.right, sign, look.forward, 0)
    const limit = scaleAdd(look.forward, Math.sin(half), side, -Math.cos(half))
    const rays = clipRays(clipRays(dirs, side), limit)
    if (rays.length < 3) continue
    const points = rays.map(dir => {
      const { az, alt } = dirToAltAz(dir)
      return projectSky(view, w, h, az, alt)
    })
    cells.push(points)
  }
  return cells
}

/** Unwrap the boundary before clipping. A loop around a pole ends one
 * turn from its start and must close along the corresponding latitude limit. */
function stripFill(dirs: Vec3[], view: PanoStripView, w: number, h: number): Pt2[][] {
  if (view.projection === 'panini') return paniniFill(dirs, view, w, h)
  const cyclic = isCyclic(view.projection)
  const turn = 360 * view.pxPerDeg
  const points: Pt2[] = []
  let vertical = 0
  for (const dir of [...dirs, dirs[0]!]) {
    const { az, alt } = dirToAltAz(dir)
    const p = projectSky(view, w, h, az, alt)
    if (!cyclic && !p.visible) return []
    const prev = points.at(-1)
    const offset = cyclic && prev ? Math.round((prev.x - p.x) / turn) * turn : 0
    points.push({ x: p.x + offset, y: p.y })
    vertical += Math.sin(p.latitude * rad)
  }
  if (!cyclic) {
    // A clockwise sensor boundary reverses winding if it encloses the
    // stereographic antipode. Its image is the exterior of the loop.
    if (view.projection === 'stereographic') {
      let area = 0
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1]!, b = points[i]!
        area += a.x * b.y - a.y * b.x
      }
      if (area < 0) {
        // SVG nonzero fill cancels the inner loop. The closing segment
        // retraces the connector between the two loops.
        points.push({ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h },
          { x: 0, y: h }, { x: 0, y: 0 })
      }
    }
    return [points]
  }
  const start = points[0]!, end = points[points.length - 1]!
  if (Math.abs(end.x - start.x) > turn / 2) {
    const y = vertical > 0 ? Math.min(-1, start.y) : Math.max(h + 1, start.y)
    points.push({ x: end.x, y }, { x: start.x, y })
  }
  const left = Math.max(0, (w - turn) / 2)
  const cells: Pt2[][] = []
  for (const shift of [-turn, 0, turn]) {
    const poly = clipPolygonToRect(points.map(({ x, y }) => ({ x: x + shift, y })),
      left, 0, w - left, h)
    if (poly.length >= 3) cells.push(poly)
  }
  return cells
}

function projectOpticalFrustumMeshOnStrip(
  shotYawDeg: number,
  shotPitchDeg: number,
  tanHalfH: number,
  tanHalfV: number,
  stripView: PanoStripView,
  stageW: number,
  stageH: number,
): Pt2[][] {
  if (stripView.projection === 'rectilinear') {
    return rectilinearFill(stripView, stageW, stageH, tanHalfH, tanHalfV,
      [cameraBasis(shotYawDeg, shotPitchDeg)])
  }
  const outlineDirs = opticalFrustumEdgeDirs(
    shotYawDeg,
    shotPitchDeg,
    tanHalfH,
    tanHalfV,
    48,
  )
  return stripFill(outlineDirs, stripView, stageW, stageH)
}

/** Clip in the viewer's sensor plane so a corner behind the eye never
 * removes the visible portion of a rectilinear frame. */
function rectilinearFill(view: PanoStripView, w: number, h: number, th: number, tv: number,
  shots: ReturnType<typeof cameraBasis>[]): Pt2[][] {
  const look = cameraBasis(view.centerAzDeg, view.centerTan / rad)
  const scale = view.pxPerDeg / rad
  const cy = h * (0.5 + view.originShift)
  const x = w / (2 * scale)
  let poly = [
    { x: -x, y: cy / scale }, { x, y: cy / scale },
    { x, y: (cy - h) / scale }, { x: -x, y: (cy - h) / scale },
  ]
  for (const shot of shots) {
    poly = clipToShot(poly, look, shot, th, tv)
    if (!poly.length) return []
  }
  return [poly.map(p => ({ x: w / 2 + p.x * scale, y: cy - p.y * scale }))]
}

function projectOpticalOverlapOnStrip(
  yawA: number,
  pitchA: number,
  yawB: number,
  pitchB: number,
  tanHalfH: number,
  tanHalfV: number,
  stripView: PanoStripView,
  stageW: number,
  stageH: number,
): Pt2[][] {
  const shotA = cameraBasis(yawA, pitchA)
  const shotB = cameraBasis(yawB, pitchB)
  if (stripView.projection === 'rectilinear') {
    return rectilinearFill(stripView, stageW, stageH, tanHalfH, tanHalfV, [shotA, shotB])
  }
  const tanPoly = opticalOverlapTanPoly(shotA, shotB, tanHalfH, tanHalfV)
  if (tanPoly.length < 3) return []
  const n = 28
  const dirs: Vec3[] = []
  for (let i = 0; i < tanPoly.length; i += 1) {
    const a = tanPoly[i]!
    const b = tanPoly[(i + 1) % tanPoly.length]!
    const count = i === tanPoly.length - 1 ? n : n + 1
    for (let s = 0; s < count; s += 1) {
      const t = s / n
      const dir = normalize(
        lockLocalVec(shotA, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t),
      )
      if (!dir) return []
      dirs.push(dir)
    }
  }
  return stripFill(dirs, stripView, stageW, stageH)
}

export function projectPanoramaOnStrip(input: {
  stripView: PanoStripView
  stageW: number
  stageH: number
  opticalVfovDeg: number
  opticalHfovDeg: number
  framingYawDeg: number
  framingPitchDeg: number
  columns: number
  rows: number
  sizes?: number[]
  omitted?: number[]
  overlapPercent: number
  dx?: number
  dy?: number
  outlinesOnly?: boolean
  showFrames: boolean
  showOverlap: boolean
}): { tiles: LockedPanoTile[]; overlaps: LockedPanoOverlap[] } {
  const halfHDeg = Math.max(input.opticalHfovDeg, 0.5) / 2
  const halfVDeg = Math.max(input.opticalVfovDeg, 0.5) / 2
  const tanHalfH = Math.tan((halfHDeg * Math.PI) / 180)
  const tanHalfV = Math.tan((halfVDeg * Math.PI) / 180)
  const columns = clampPanoramaCount(input.columns, Number.POSITIVE_INFINITY)
  const rows = clampPanoramaCount(input.rows, Number.POSITIVE_INFINITY)
  const stepYaw = input.dx ?? panoramaStepDeg(input.opticalHfovDeg, input.overlapPercent)
  const stepPitch = input.dy ?? panoramaRowStepDeg(
    input.opticalVfovDeg,
    input.overlapPercent,
    rows,
  )
  const sizes=input.sizes
  const top = input.dy != null ? input.framingPitchDeg + (rows-1)*stepPitch/2 : panoramaTopRowPitch(input.framingPitchDeg, rows, stepPitch)
  const tiles: LockedPanoTile[] = []

  let shotIndex = 0
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < columns; col += 1) {
      const size=sizes?.[row]??columns
      if(col>=size)break
      if (input.omitted?.includes(row * columns + col)) continue
      const index = ++shotIndex
      const cyaw = input.framingYawDeg + rowOffset(col,size,columns,stepYaw)
      const cpitch = top - row * stepPitch
      const shot = cameraBasis(cyaw, cpitch)
      const cells = input.outlinesOnly ? [] : projectOpticalFrustumMeshOnStrip(
        cyaw,
        cpitch,
        tanHalfH,
        tanHalfV,
        input.stripView,
        input.stageW,
        input.stageH,
      )
      const strokes: Pt2[][] = []
      if (input.showFrames) {
        const corners = [
          lockLocalVec(shot, -tanHalfH, tanHalfV),
          lockLocalVec(shot, tanHalfH, tanHalfV),
          lockLocalVec(shot, tanHalfH, -tanHalfV),
          lockLocalVec(shot, -tanHalfH, -tanHalfV),
        ]
        for (let i = 0; i < 4; i += 1) {
          const a = corners[i]!
          const b = corners[(i + 1) % 4]!
          for (const run of projectFrameEdge(
            a,
            b,
            input.stripView,
            input.stageW,
            input.stageH,
          )) {
            if (run.length >= 2) strokes.push(run)
          }
        }
      }
      const center = projectDirToStrip(
        shot.forward,
        input.stripView,
        input.stageW,
        input.stageH,
      )
      const badgeDir =
        lockLocalDir(shot, -tanHalfH * 0.72, tanHalfV * 0.72) ?? shot.forward
      const badge = projectDirToStrip(
        badgeDir,
        input.stripView,
        input.stageW,
        input.stageH,
      )
      tiles.push({
        index,
        col,
        row,
        yaw: cyaw,
        pitch: cpitch,
        cells,
        strokes,
        center,
        badge,
      })
    }
  }

  const overlaps: LockedPanoOverlap[] = []
  if (!input.showOverlap) return { tiles, overlaps }
  const byKey = new Map(tiles.map((t) => [`${t.col},${t.row}`, t]))
  for (const tile of tiles) {
    let next = tile.col + 1
    while (next < columns && input.omitted?.includes(tile.row * columns + next)) next++
    const right = byKey.get(`${next},${tile.row}`)
    if (right) {
      const cells = projectOpticalOverlapOnStrip(
        tile.yaw,
        tile.pitch,
        right.yaw,
        right.pitch,
        tanHalfH,
        tanHalfV,
        input.stripView,
        input.stageW,
        input.stageH,
      )
      if (cells.length > 0) overlaps.push({ key: `h-${tile.col}-${tile.row}`, cells })
    }
    // A tile can straddle several columns of a denser adjacent row.
    const current=sizes?.[tile.row]??columns
    const nextSize=sizes?.[tile.row+1]??columns
    const [first,last]=adjacentRange(tile.col,current,nextSize)
    for(let col=first;col<=last;col++){
      const below = byKey.get(`${col},${tile.row + 1}`)
      if (below) {
        const cells = projectOpticalOverlapOnStrip(
          tile.yaw,
          tile.pitch,
          below.yaw,
          below.pitch,
          tanHalfH,
          tanHalfV,
          input.stripView,
          input.stageW,
          input.stageH,
        )
        if (cells.length > 0) overlaps.push({ key: `v-${tile.col}-${tile.row}` + (col===tile.col?'':'-'+col), cells })
      }
    }
  }
  return { tiles, overlaps }
}
