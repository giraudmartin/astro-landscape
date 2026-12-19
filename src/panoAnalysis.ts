import { shotList, shotCount, wrapAz, seamAt, type Composition, type ShotGrid } from './panoComposition'
import { isOblique, bottomAltitude, maxField, projections, rad, skyAt, topAltitude, type StripProjection } from './panoProjection'
import { sensorOverlap } from './panoOptics'
import { forward, planeHeight } from './panoProjectionMath'
import type { PanoStripView } from './panoStripView'
import { panoramaCoverageDeg, panoramaRowStepDeg, panoramaStepDeg, panoramaTopRowPitch } from './panorama'

import { rowOffset, type GridType } from './panoRows'
export type PlanGeometry = {
  gridType?: GridType
  sizes?: number[]
  columns: number; rows: number; overlapPercent: number
  h: number; v: number; pitch: number; yaw: number; projection: StripProjection
  axis?: { yaw: number; pitch: number }
  custom?: { recipe: Composition; grids: ShotGrid[] }
}
export type Box = { x: number; y: number; width: number; height: number }
export type ReviewMode = 'shots' | 'projection' | 'optimize' | 'coverage' | 'crop' | 'preview'

export function projectionBounds(p: PlanGeometry) {
  const step = panoramaRowStepDeg(p.v, p.overlapPercent, p.rows)
  const top = panoramaTopRowPitch(p.pitch, p.rows, step)
  const target = p.custom?.recipe.target
  const high = target?.high ?? top + p.v / 2
  const low = target?.low ?? top - step * (p.rows - 1) - p.v / 2
  const span = target?.span ?? panoramaCoverageDeg(p.h, p.columns, p.overlapPercent)
  const rotated = isOblique(p.projection) ? rotatedBounds(p, top, step) : null
  const clipped = rotated
    ? rotated.latitude > topAltitude(p.projection) * rad && topAltitude(p.projection) < 90
    : (high > topAltitude(p.projection) && topAltitude(p.projection) < 90) ||
      (low < bottomAltitude(p.projection) && bottomAltitude(p.projection) > -90) ||
      span > maxField(p.projection)
  return { clipped, top, step, span, rotated }
}

// Bound each sensor by its corner cone in the rotated coordinate system.
// The two rows of the sky at the projection limits need not be near the zenith.
function rotatedBounds(p: PlanGeometry, top: number, step: number) {
  const axis = p.axis ?? p
  const radius = Math.atan(Math.hypot(Math.tan(p.h * rad / 2), Math.tan(p.v * rad / 2)))
  const dx = panoramaStepDeg(p.h, p.overlapPercent)
  let halfW = 0, latitude = 0
  if (p.custom) {
    for (const { grid, az, alt } of shotList(p.custom.grids)) {
      const cone = Math.atan(Math.hypot(Math.tan(grid.h*rad/2),Math.tan(grid.v*rad/2)))
      const x = Math.abs(forward(7,(az-axis.yaw)*rad,alt*rad,axis.pitch*rad,true))
      const y = Math.abs(forward(7,(az-axis.yaw)*rad,alt*rad,axis.pitch*rad,false))
      const spread = y+cone >= Math.PI/2 ? Math.PI : Math.asin(Math.sin(cone)/Math.cos(y))
      halfW = Math.min(Math.PI,Math.max(halfW,x+spread))
      latitude = Math.max(latitude,y+cone)
    }
    return { halfW, latitude:Math.min(Math.PI/2,latitude), axis }
  }
  for (let row = 0; row < p.rows; row++) {
    const lat = (top - row * step) * rad
    const rowSize=p.sizes?.[row]??p.columns
    for (let col = 0; col < rowSize; col++) {
      const lon = (p.yaw - axis.yaw + rowOffset(col,rowSize,p.columns,dx)) * rad
      const x = Math.abs(forward(7, lon, lat, axis.pitch * rad, true))
      const y = Math.abs(forward(7, lon, lat, axis.pitch * rad, false))
      const spread = y + radius >= Math.PI / 2 ? Math.PI : Math.asin(Math.sin(radius) / Math.cos(y))
      halfW = Math.min(Math.PI, Math.max(halfW, x + spread))
      latitude = Math.max(latitude, y + radius)
    }
  }
  return { halfW, latitude, axis }
}

// Largest rectangle of non-zero cells, using the histogram at each scan line.
export function largestCoveredRect(mask: Uint16Array, width: number): Box {
  if (width <= 0) return { x: 0, y: 0, width: 0, height: 0 }
  const heights = new Int32Array(width + 1)
  const stack = new Int32Array(width + 1)
  let best = { x: 0, y: 0, width: 0, height: 0 }
  for (let y = 0; y * width < mask.length; y++) {
    let n = 0
    for (let x = 0; x <= width; x++) {
      heights[x] = x < width && mask[y * width + x] ? heights[x]! + 1 : 0
      while (n && heights[stack[n - 1]!]! > heights[x]!) {
        const height = heights[stack[--n]!]!
        const left = n ? stack[n - 1]! + 1 : 0
        if ((x - left) * height > best.width * best.height) {
          best = { x: left, y: y + 1 - height, width: x - left, height }
        }
      }
      stack[n++] = x
    }
  }
  return best
}

function analysisPlane(p: PlanGeometry, preview:boolean) {
  const { top, step, span, rotated, clipped } = projectionBounds(p)
  const mode = projections.indexOf(p.projection)
  const bottom = top - (p.rows - 1) * step
  const radius = Math.atan(Math.hypot(Math.tan(p.h * rad / 2), Math.tan(p.v * rad / 2)))
  const extreme = Math.max(Math.abs(top), Math.abs(bottom)) * rad
  let halfW: number, upper: number, lower: number
  const axis = p.axis ?? p
  const pitch = axis.pitch * rad
  const target = p.custom?.recipe.target
  const offset = mode >= 3 && mode < 6 && p.axis
    ? Math.acos(Math.max(-1, Math.min(1, Math.sin(pitch) * Math.sin(p.pitch * rad) +
        Math.cos(pitch) * Math.cos(p.pitch * rad) * Math.cos((p.yaw - axis.yaw) * rad)))) : 0
  if (rotated) {
    halfW = rotated.halfW
    upper = planeHeight(mode - 6, Math.min(topAltitude(p.projection) * rad, rotated.latitude))
    lower = -upper
  } else if (mode < 3 && target) {
    halfW = target.span * rad / 2
    upper = planeHeight(mode, Math.min(topAltitude(p.projection), target.high) * rad)
    lower = planeHeight(mode, Math.max(bottomAltitude(p.projection), target.low) * rad)
  } else if (mode < 3) {
    const spread = extreme + radius >= Math.PI / 2 ? Math.PI :
      Math.asin(Math.sin(radius) / Math.cos(extreme))
    halfW = Math.min(Math.PI, (span - p.h) * rad / 2 + spread)
    upper = planeHeight(mode, Math.min(topAltitude(p.projection) * rad, top * rad + radius))
    lower = planeHeight(mode, Math.max(bottomAltitude(p.projection) * rad, bottom * rad - radius))
  } else {
    // Limit perspective projections at the same field as the interactive camera.
    const limit = maxField(p.projection) * rad / 2
    const reach = target ? offset + (span + target.high - target.low)*rad/2 : offset + radius + (span - p.h) * rad / 2 + Math.max(Math.abs(top - p.pitch), Math.abs(bottom - p.pitch)) * rad
    halfW = forward(mode, Math.min(limit, reach), 0, 0, true)
    upper = mode === 4 ? Math.min(5, 2 * Math.tan(Math.min(1.45, reach))) : halfW
    lower = -upper
  }
  // Bound work for long telephoto sequences. The analysis is independent of
  // viewport size, zoom, and the navigation centre of a locked panorama.
  const resolution = Math.max(160, Math.min(preview?240:640, Math.floor(Math.sqrt(18000000 / Math.max(1,p.custom ? shotCount(p.custom.grids) : p.rows * p.columns)))))
  const scale = resolution / Math.max(2 * halfW, upper - lower, 0.00001)
  const width = Math.max(1, Math.floor(2 * halfW * scale))
  const height = Math.max(1, Math.floor((upper - lower) * scale))
  const view: PanoStripView = {
    projection: p.projection, centerAzDeg: mode < 3 ? p.yaw : axis.yaw, pxPerDeg: scale * rad,
    centerTan: rotated ? rotated.axis.pitch * rad : mode < 3 ? (upper + lower) / 2 : pitch, originShift: 0,
  }
  return { width, height, view, scale, mode, clipped: clipped || offset * 2 / rad + span > maxField(p.projection), outside: upper <= lower }
}

export function coveredCrop(box: Box | undefined, plane: { width: number; height: number; covered: Uint16Array }) {
  if (!box || box.x < 0 || box.y < 0 || box.width < 1 || box.height < 1 ||
      box.x + box.width > plane.width || box.y + box.height > plane.height) return false
  for (let y = box.y; y < box.y + box.height; y++) {
    for (let x = box.x; x < box.x + box.width; x++) {
      if (!plane.covered[y * plane.width + x]) return false
    }
  }
  return true
}

export function analyzePano(p: PlanGeometry, omitted: number[] = [], preview=false) {
  const { width, height, view, scale, mode, clipped, outside } = analysisPlane(p,preview)
  const size = width * height
  const counts = new Uint16Array(size)
  if (outside) {
    const empty = { x: 0, y: 0, width: 0, height: 0 }
    return { view, width, height, clipped, bounds: empty, crop: empty, counts, covered: counts, removals: [] as number[] }
  }
  const safe = new Uint16Array(size)
  const rays = new Float64Array(size * 3)
  const custom = p.custom
  const allowed = custom ? new Uint8Array(size) : null
  for (let i = 0; i < size; i++) {
    const { az, alt } = skyAt(view, width, height, i % width + 0.5, Math.floor(i / width) + 0.5)
    if (custom && allowed) {
      const c = custom.recipe
      const t = c.target
      if (Math.abs(wrapAz(az-t.yaw+180)-180) > t.span/2 || alt<t.low || alt>t.high) continue
      const seam = seamAt(c,az)
      allowed[i] = c.kind === 'single' ? 3 : (alt >= seam-c.blend/2 ? 1 : 0) | (alt <= seam+c.blend/2 ? 2 : 0)
    }
    const horizontal = Math.cos(alt * rad)
    rays[3 * i] = horizontal * Math.sin(az * rad)
    rays[3 * i + 1] = Math.sin(alt * rad)
    rays[3 * i + 2] = horizontal * Math.cos(az * rad)
  }
  const { top, step } = projectionBounds(p)
  const dx = panoramaStepDeg(p.h, p.overlapPercent)
  const shots = custom ? shotList(custom.grids) : null
  // Shrink each sensor by a cell radius. Inverse cylindrical, perspective
  // and stereographic maps contract lengths. Panini needs extra margin.
  const margin = (mode === 4 ? 1.5 : Math.SQRT1_2) / scale

  const candidates = new Map<number, number[]>()
  let left = width, right = 0, start = height, end = 0
  for (let id = 0; id < (shots?.length ?? p.rows * p.columns); id++) {
    if (omitted.includes(id)) continue
    const col = id % p.columns
    const rowSize=p.sizes?.[Math.floor(id/p.columns)]??p.columns
    if(!shots && col>=rowSize)continue
    const shot = shots?.[id]
    const pitch = shot?.alt ?? top - Math.floor(id / p.columns) * step
    const yaw = shot?.az ?? p.yaw + rowOffset(col,rowSize,p.columns,dx)
    const mask = shot?.grid.layer === 'ground' ? 2 : shot?.grid.layer === 'sky' ? 1 : 3
    const th = Math.tan((shot?.grid.h ?? p.h)*rad/2), tv = Math.tan((shot?.grid.v ?? p.v)*rad/2)
    const mx = margin * Math.hypot(1, th), my = margin * Math.hypot(1, tv)
    const sx = Math.sin(yaw * rad), cx = Math.cos(yaw * rad)
    const sy = Math.sin(pitch * rad), cy = Math.cos(pitch * rad)
    const pixels = !custom && !p.sizes && !omitted.length && col > 0 && col < p.columns - 1 && Math.abs(pitch) >= 45 ? [] as number[] : null
    if (pixels) candidates.set(id, pixels)
    for (let i = 0; i < size; i++) {
      if (allowed && !(allowed[i]! & mask)) continue
      const x = rays[3 * i]!, y = rays[3 * i + 1]!, z = rays[3 * i + 2]!
      const north = x * sx + z * cx
      const depth = north * cy + y * sy
      const h = depth * th - Math.abs(x * cx - z * sx)
      if (h < 0) continue
      const v = depth * tv - Math.abs(y * cy - north * sy)
      if (v < 0) continue
      if (!counts[i]) {
        const u = i % width, line = Math.floor(i / width)
        left = Math.min(left, u)
        right = Math.max(right, u + 1)
        start = Math.min(start, line)
        end = Math.max(end, line + 1)
      }
      counts[i]!++
      if (h >= mx && v >= my) {
        safe[i]!++
        pixels?.push(i)
      }
    }
  }
  const crop = largestCoveredRect(safe, width)
  const covered = candidates.size ? safe.slice() : safe
  const bounds = { x: left, y: start, width: Math.max(0, right - left), height: Math.max(0, end - start) }
  const removals: number[] = []
  // Keep the two end shots, the entire safe crop, and double coverage
  // wherever it existed inside that crop. Never bridge a large angular gap.
  // Thin alternate columns first so the retained shots stay spread out.
  const th = Math.tan(p.h*rad/2), tv = Math.tan(p.v*rad/2)
  const order = (id: number) => {
    const col = id % p.columns
    return col & -col
  }
  const sorted = [...candidates].sort(([a], [b]) => order(a) - order(b))
  if (crop.width) for (const [id, pixels] of sorted) {
    let previous = id - 1
    while (removals.includes(previous)) previous--
    let next = id + 1
    while (removals.includes(next)) next++
    const gap = (next - previous) * dx
    const tilt = top - Math.floor(id / p.columns) * step
    const distance = 2 * Math.asin(Math.cos(tilt * rad) * Math.sin(gap * rad / 2)) / rad
    if (gap > 180 || distance > dx || !pixels.length) continue
    if (sensorOverlap(gap, tilt, th, tv) * 100 < p.overlapPercent) continue
    if (pixels.some(i => {
      const x = i % width, y = Math.floor(i / width)
      return x >= crop.x && x < crop.x + crop.width && y >= crop.y && y < crop.y + crop.height && safe[i]! <= 2
    })) continue
    for (const i of pixels) safe[i]!--
    removals.push(id)
  }
  return { view, width, height, clipped, bounds, counts, covered, crop, removals: removals.sort((a, b) => a - b) }
}
