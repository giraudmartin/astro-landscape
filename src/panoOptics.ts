export type Vec3 = { x: number; y: number; z: number }

export function lookDirection(yawDeg: number, pitchDeg: number): Vec3 {
  const yaw = (yawDeg * Math.PI) / 180
  const pitch = (pitchDeg * Math.PI) / 180
  const cp = Math.cos(pitch)
  return {
    x: Math.sin(yaw) * cp,
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * cp,
  }
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  }
}

export function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z
}

export function normalize(v: Vec3): Vec3 | null {
  const len = Math.hypot(v.x, v.y, v.z)
  if (len < 1e-8) return null
  return { x: v.x / len, y: v.y / len, z: v.z / len }
}

/** Camera basis matching ImmersiveView / Three.js lookAt with world up. */
export function cameraBasis(
  yawDeg: number,
  pitchDeg: number,
): { forward: Vec3; right: Vec3; up: Vec3 } {
  const forward = lookDirection(yawDeg, pitchDeg)
  const zAxis: Vec3 = { x: -forward.x, y: -forward.y, z: -forward.z }
  let right = normalize(cross({ x: 0, y: 1, z: 0 }, zAxis))
  if (!right) {
    const yaw = (yawDeg * Math.PI) / 180
    right = { x: Math.cos(yaw), y: 0, z: Math.sin(yaw) }
  }
  return { forward, right, up: cross(zAxis, right) }
}

export type TanPt = { x: number; y: number }

export function scaleAdd(a: Vec3, sa: number, b: Vec3, sb: number): Vec3 {
  return {
    x: a.x * sa + b.x * sb,
    y: a.y * sa + b.y * sb,
    z: a.z * sa + b.z * sb,
  }
}

/** Clip polygon by half-plane a + bx·x + by·y ≤ 0 (tan-space). */
function clipTanPolyByHalfPlane(
  poly: TanPt[],
  a: number,
  bx: number,
  by: number,
): TanPt[] {
  if (poly.length === 0) return []
  const dist = (p: TanPt) => a + bx * p.x + by * p.y
  const out: TanPt[] = []
  for (let i = 0; i < poly.length; i += 1) {
    const s = poly[i]!
    const e = poly[(i + 1) % poly.length]!
    const ds = dist(s)
    const de = dist(e)
    const sIn = ds <= 1e-9
    const eIn = de <= 1e-9
    if (sIn && eIn) {
      out.push(e)
    } else if (sIn && !eIn) {
      const denom = ds - de
      if (Math.abs(denom) < 1e-12) continue
      const t = Math.min(1, Math.max(0, ds / denom))
      out.push({ x: s.x + (e.x - s.x) * t, y: s.y + (e.y - s.y) * t })
    } else if (!sIn && eIn) {
      const denom = ds - de
      if (Math.abs(denom) < 1e-12) {
        out.push(e)
        continue
      }
      const t = Math.min(1, Math.max(0, ds / denom))
      out.push({ x: s.x + (e.x - s.x) * t, y: s.y + (e.y - s.y) * t })
      out.push(e)
    }
  }
  return out
}

/**
 * Exact optical overlap in shot A's image plane: sensor rectangle ∩ shot B's
 * frustum. B's frustum sides are planes through the origin → straight half-planes
 * in A's tan-space (no stair-step grid).
 */
export function opticalOverlapTanPoly(
  shotA: { forward: Vec3; right: Vec3; up: Vec3 },
  shotB: { forward: Vec3; right: Vec3; up: Vec3 },
  tanHalfH: number,
  tanHalfV: number,
): TanPt[] {
  // CCW sensor rectangle in A.
  const poly: TanPt[] = [
    { x: -tanHalfH, y: tanHalfV },
    { x: tanHalfH, y: tanHalfV },
    { x: tanHalfH, y: -tanHalfV },
    { x: -tanHalfH, y: -tanHalfV },
  ]
  return clipToShot(poly, shotA, shotB, tanHalfH, tanHalfV)
}

export function clipToShot(poly: TanPt[], shotA: ReturnType<typeof cameraBasis>,
  shotB: ReturnType<typeof cameraBasis>, tanHalfH: number, tanHalfV: number): TanPt[] {
  // Inside B: |x_B|≤tH, |y_B|≤tV, z_B≥0 — homogeneous → linear in A's (x,y).
  const normals: Vec3[] = [
    scaleAdd(shotB.right, 1, shotB.forward, -tanHalfH),
    scaleAdd(shotB.right, -1, shotB.forward, -tanHalfH),
    scaleAdd(shotB.up, 1, shotB.forward, -tanHalfV),
    scaleAdd(shotB.up, -1, shotB.forward, -tanHalfV),
    { x: -shotB.forward.x, y: -shotB.forward.y, z: -shotB.forward.z },
  ]
  for (const n of normals) {
    const a0 = dot(shotA.forward, n)
    const bx = dot(shotA.right, n)
    const by = dot(shotA.up, n)
    poly = clipTanPolyByHalfPlane(poly, a0, bx, by)
    if (poly.length < 3) return []
  }
  return poly
}

/** Fraction of one sensor covered by the next frame at the same tilt.
 * Reflection about their bisector makes the reverse fraction identical. */
export function sensorOverlap(gap: number, tilt: number, th: number, tv: number): number {
  const polygon = opticalOverlapTanPoly(cameraBasis(0, tilt), cameraBasis(gap, tilt), th, tv)
  let twiceArea = 0
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]!, b = polygon[(i + 1) % polygon.length]!
    twiceArea += a.x * b.y - a.y * b.x
  }
  return Math.abs(twiceArea) / (8 * th * tv)
}

export type Pt2 = { x: number; y: number }

export function isFinitePt(p: Pt2): boolean {
  return Number.isFinite(p.x) && Number.isFinite(p.y)
}

/** Axis-aligned rect clip (sequential half-spaces) — safe for convex polys. */
export function clipPolygonToRect(
  subject: Pt2[],
  left: number,
  top: number,
  right: number,
  bottom: number,
): Pt2[] {
  const planes: Array<(p: Pt2) => number> = [
    (p) => p.x - left,
    (p) => right - p.x,
    (p) => p.y - top,
    (p) => bottom - p.y,
  ]
  let poly = subject.filter(isFinitePt)
  for (const dist of planes) {
    if (poly.length === 0) return []
    const out: Pt2[] = []
    for (let i = 0; i < poly.length; i += 1) {
      const a = poly[i]!
      const b = poly[(i + 1) % poly.length]!
      const da = dist(a)
      const db = dist(b)
      const aIn = da >= -1e-9
      const bIn = db >= -1e-9
      if (aIn && bIn) {
        out.push(b)
      } else if (aIn && !bIn) {
        const denom = da - db
        if (Math.abs(denom) < 1e-12) continue
        const t = Math.min(1, Math.max(0, da / denom))
        out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
      } else if (!aIn && bIn) {
        const denom = da - db
        if (Math.abs(denom) < 1e-12) {
          out.push(b)
          continue
        }
        const t = Math.min(1, Math.max(0, da / denom))
        out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
        out.push(b)
      }
    }
    poly = out.filter(isFinitePt)
  }
  return poly.length >= 3 ? poly : []
}

/** Unnormalized ray through the shot image plane (z=1 in camera tan-space). */
export function lockLocalVec(
  lock: { forward: Vec3; right: Vec3; up: Vec3 },
  xCam: number,
  yCam: number,
): Vec3 {
  return {
    x: lock.forward.x + xCam * lock.right.x + yCam * lock.up.x,
    y: lock.forward.y + xCam * lock.right.y + yCam * lock.up.y,
    z: lock.forward.z + xCam * lock.right.z + yCam * lock.up.z,
  }
}

export function lockLocalDir(
  lock: { forward: Vec3; right: Vec3; up: Vec3 },
  xCam: number,
  yCam: number,
): Vec3 | null {
  return normalize(lockLocalVec(lock, xCam, yCam))
}

export type LockedPanoTile = {
  layer?: 'sky'|'ground'|'classic'
  index: number
  col: number
  row: number
  /** Shot aim (deg) — used to build angular overlap bands. */
  yaw: number
  pitch: number
  /**
   * Densified on-stage cells (mask + coverage). A single outline polygon
   * self-intersects / false-wraps under stereographic pan and drops the
   * left side — mesh cells keep every projectable patch.
   */
  cells: Pt2[][]
  /** Outer boundary stroke pieces (broken at singularity jumps). */
  strokes: Pt2[][]
  center: Pt2 | null
  badge: Pt2 | null
}

export type LockedPanoOverlap = {
  key: string
  cells: Pt2[][]
}

/** Tessellate optical frustum edges on the planar image rectangle (z=1). */
export function opticalFrustumEdgeDirs(
  shotYawDeg: number,
  shotPitchDeg: number,
  tanHalfH: number,
  tanHalfV: number,
  samples: number,
): Vec3[] {
  const shot = cameraBasis(shotYawDeg, shotPitchDeg)
  const corners: [number, number][] = [
    [-tanHalfH, tanHalfV],
    [tanHalfH, tanHalfV],
    [tanHalfH, -tanHalfV],
    [-tanHalfH, -tanHalfV],
  ]
  const dirs: Vec3[] = []
  for (let e = 0; e < 4; e += 1) {
    const a = corners[e]!
    const b = corners[(e + 1) % 4]!
    const n = e === 3 ? samples : samples + 1
    for (let i = 0; i < n; i += 1) {
      const t = i / samples
      dirs.push(
        lockLocalVec(
          shot,
          a[0] + (b[0] - a[0]) * t,
          a[1] + (b[1] - a[1]) * t,
        ),
      )
    }
  }
  return dirs
}
