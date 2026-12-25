/**
 * Artifact source (per projection): nonlinear vertex warp + coarse mesh.
 * Same world edge → large eye angle underfoot; stereo/equirect then chord it
 * into pillars / bands. Not a DEM-tile bug — loading just shows a coarser mesh.
 */
import { describe, expect, it } from 'vitest'
import {
  EDGE_PHASES_DEG,
  FAR_TERRAIN_RADIUS_M,
  SEA_AZIMUTH_SEGMENTS,
  seaPolarRadii,
  terrainEdgeNeedsSplit,
} from './localTerrainMesh'
import { TRIPOD_HEIGHT_M } from './presets'

function normalize(x: number, y: number, z: number) {
  const L = Math.hypot(x, y, z)
  return [x / L, y / L, z / L] as const
}

/** Locked Stellarium stereo: st = n.xy / (0.5*(1-n.z)). */
function stereoSt(nx: number, ny: number, nz: number) {
  const h = 0.5 * (1 - nz)
  if (h < 1e-3) return null
  return [nx / h, ny / h] as const
}

function lookRot(yawDeg: number, pitchDeg: number) {
  const yaw = (yawDeg * Math.PI) / 180
  const pitch = (pitchDeg * Math.PI) / 180
  const fx = Math.sin(yaw) * Math.cos(pitch)
  const fy = Math.sin(pitch)
  const fz = -Math.cos(yaw) * Math.cos(pitch)
  const forward = normalize(fx, fy, fz)
  let rx = -forward[2]
  let rz = forward[0]
  const rL = Math.hypot(rx, rz)
  rx /= rL
  rz /= rL
  const ux = 0 * forward[2] - rz * forward[1]
  const uy = rz * forward[0] - rx * forward[2]
  const uz = rx * forward[1] - 0 * forward[0]
  return {
    right: [rx, 0, rz] as const,
    up: [ux, uy, uz] as const,
    forward,
  }
}

function toView(
  wx: number,
  wy: number,
  wz: number,
  eye: readonly [number, number, number],
  basis: ReturnType<typeof lookRot>,
) {
  const dx = wx - eye[0]
  const dy = wy - eye[1]
  const dz = wz - eye[2]
  return [
    dx * basis.right[0] + dy * basis.right[1] + dz * basis.right[2],
    dx * basis.up[0] + dy * basis.up[1] + dz * basis.up[2],
    -(dx * basis.forward[0] + dy * basis.forward[1] + dz * basis.forward[2]),
  ] as const
}

function edgeMetrics(
  pitchDeg: number,
  a: readonly [number, number, number],
  b: readonly [number, number, number],
) {
  const eye = [0, 1.7, 0] as const
  const basis = lookRot(270, pitchDeg)
  const va = toView(a[0], a[1], a[2], eye, basis)
  const vb = toView(b[0], b[1], b[2], eye, basis)
  const na = normalize(va[0], va[1], va[2])
  const nb = normalize(vb[0], vb[1], vb[2])
  const eyeAngleDeg =
    (Math.acos(
      Math.min(1, Math.max(-1, na[0] * nb[0] + na[1] * nb[1] + na[2] * nb[2])),
    ) *
      180) /
    Math.PI
  const sa = stereoSt(na[0], na[1], na[2])
  const sb = stereoSt(nb[0], nb[1], nb[2])
  if (!sa || !sb) return { eyeAngleDeg, stLen: Infinity }
  return {
    eyeAngleDeg,
    stLen: Math.hypot(sa[0] - sb[0], sa[1] - sb[1]),
  }
}

describe('stereographic chord vs pitch (artifact source)', () => {
  // ~29 m near-grid cell underfoot (416 over 6 km ≈ 28.8 m)
  const nearA = [0, 0, -5] as const
  const nearB = [14, 0, -5] as const

  it('near ground edges subtend huge eye angle (mesh too coarse for warp)', () => {
    const down = edgeMetrics(-8, nearA, nearB)
    expect(down.eyeAngleDeg).toBeGreaterThan(30)
    expect(down.stLen).toBeGreaterThan(1)
  })

  it('stereo |Δst| stays large — straight triangle edges become screen chords', () => {
    const flat = edgeMetrics(0, nearA, nearB)
    const down = edgeMetrics(-8, nearA, nearB)
    expect(flat.stLen).toBeGreaterThan(1)
    expect(down.stLen).toBeGreaterThan(1)
  })
})

describe('terrain densify marks chord-prone edges wide', () => {
  const finePhase = EDGE_PHASES_DEG[EDGE_PHASES_DEG.length - 1]!

  it('keeps a 0.2° fine phase for static refine', () => {
    expect(finePhase).toBeLessThanOrEqual(0.2)
    expect(EDGE_PHASES_DEG).toContain(0.2)
  })

  it('near ground cell is wide at the fine phase', () => {
    // Same ~14 m underfoot edge as the chord repro, eye-relative to tripod.
    const ax = 0
    const ay = 0 - TRIPOD_HEIGHT_M
    const az = -5
    const bx = 14
    const by = 0 - TRIPOD_HEIGHT_M
    const bz = -5
    expect(terrainEdgeNeedsSplit(ax, ay, az, bx, by, bz, finePhase, 0)).toBe(
      true,
    )
  })

  it('short-XZ cliff edge still splits (3D floor, not horiz-only gate)', () => {
    // Old horiz < 1.4 early-out skipped this silhouette tread.
    const ax = 8
    const ay = 18 - TRIPOD_HEIGHT_M
    const az = -6
    const bx = 8.4
    const by = 2 - TRIPOD_HEIGHT_M
    const bz = -6
    const horiz = Math.hypot(bx - ax, bz - az)
    expect(horiz).toBeLessThan(1.4)
    expect(
      terrainEdgeNeedsSplit(ax, ay, az, bx, by, bz, finePhase, Math.abs(18 - 2)),
    ).toBe(true)
  })

  it('splits a sub-70 cm edge under the tripod even during preview', () => {
    expect(terrainEdgeNeedsSplit(-0.3, -1.7, 0, 0.3, -1.7, 0, 5, 0)).toBe(true)
    expect(terrainEdgeNeedsSplit(-0.3, -1.7, 12, 0.3, -1.7, 12, finePhase, 0)).toBe(false)
  })

  it('leaves a short, angularly narrow edge alone', () => {
    const ax = 3
    const ay = 1 - TRIPOD_HEIGHT_M
    const az = -4
    const bx = 3.2
    const by = 1.2 - TRIPOD_HEIGHT_M
    const bz = -4.1
    expect(
      terrainEdgeNeedsSplit(ax, ay, az, bx, by, bz, finePhase, 0.2),
    ).toBe(false)
  })

})

describe('sea underlay never chords across the horizon', () => {
  // Unrefined mesh: every edge must already be narrow from the tripod.
  const MAX_EDGE_DEG = 1.5

  it('azimuth step stays narrow', () => {
    expect(360 / SEA_AZIMUTH_SEGMENTS).toBeLessThan(MAX_EDGE_DEG)
  })

  it('radial step stays narrow at every eye height', () => {
    const radii = seaPolarRadii(FAR_TERRAIN_RADIUS_M)
    expect(radii[radii.length - 1]).toBeCloseTo(FAR_TERRAIN_RADIUS_M, 0)
    for (const drop of [3, 30, 300, 3000]) {
      let worst = 0
      for (let k = 1; k < radii.length; k++) {
        const a = Math.atan2(drop, radii[k - 1]!)
        const b = Math.atan2(drop, radii[k]!)
        worst = Math.max(worst, ((a - b) * 180) / Math.PI)
      }
      expect(worst).toBeLessThan(MAX_EDGE_DEG)
    }
  })
})
